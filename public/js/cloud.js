import * as db from "./db.js";

const SESSION_STORAGE_KEY = "vocab-trail-cloud-session-v1";
const SYNC_DELAY_MS = 1400;
const POLL_INTERVAL_MS = 30_000;
const PAGE_SIZE = 500;
const UPSERT_SIZE = 100;
const AI_TIMEOUT_MS = 35_000;
const DEVICE_STORAGE_KEY = "vocab-trail-device-id-v1";

function safeJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function recordId(collection, key) {
  return `${collection}\u001f${key}`;
}

function errorMessage(payload, fallback) {
  return (
    payload?.msg ||
    payload?.message ||
    payload?.error_description ||
    payload?.error ||
    fallback
  );
}

function unsafeBrowserKey(key) {
  const value = String(key || "").trim();
  if (!value) return "";
  if (/^sb_secret_/i.test(value)) {
    return "检测到 Supabase secret key。请改用 publishable/anon key。";
  }
  if (value.startsWith("eyJ")) {
    const payloadPart = value.split(".")[1];
    if (payloadPart) {
      try {
        const normalized = payloadPart.replaceAll("-", "+").replaceAll("_", "/");
        const payload = JSON.parse(atob(normalized));
        if (payload.role === "service_role") {
          return "检测到 service_role key，禁止在浏览器中使用。";
        }
      } catch {
        // Invalid legacy JWT will be rejected by Supabase itself.
      }
    }
  }
  return "";
}

function deviceId() {
  try {
    const stored = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (stored) return stored;
    const next =
      globalThis.crypto?.randomUUID?.() ||
      `device-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_STORAGE_KEY, next);
    return next;
  } catch {
    return "storage-unavailable";
  }
}

function networkError(message, code, cause = null) {
  const error = new Error(message);
  error.code = code;
  error.status = 0;
  error.retryable = true;
  if (cause) error.cause = cause;
  return error;
}

function aiResponseError(data, status) {
  const code = data?.error?.code || "AI_REQUEST_FAILED";
  const messages = {
    INVALID_SESSION: "登录已失效。请重新登录，或使用免登录 AI 额度。",
    AUTH_REQUIRED: "登录后才能继续使用 AI。",
    AI_NOT_ALLOWED: "当前账号没有 AI 使用权限。",
    AI_DAILY_LIMIT: "今天的 AI 使用额度已用完。",
    GUEST_DAILY_LIMIT: "本设备今天的免登录 AI 额度已用完，请登录后继续。",
    AI_INSUFFICIENT_BALANCE: "AI 服务余额不足，暂时无法识别。",
    AI_RATE_LIMITED: "AI 服务当前限流，请稍后重试。",
    AI_TIMEOUT: "AI 识别超时，请稍后重试。",
    AI_NOT_CONFIGURED: "AI 服务尚未完成服务端配置。",
    AI_AUTH_FAILED: "AI 服务密钥无效或已被撤销，请管理员更新 AI_API_KEY。",
    AI_MODEL_UNAVAILABLE: "服务端配置的模型名称不可用，请管理员检查 AI_MODEL。",
    AI_PROVIDER_UNREACHABLE: "AI 模型服务不可达，请检查服务地址和网络。",
    AI_PROVIDER_TIMEOUT: "AI 模型服务检查超时，请稍后重试。",
    AI_INVALID_JSON: "AI 返回内容无法识别，已自动重试。",
    INVALID_INPUT: "词条格式不符合识别要求。",
    METHOD_NOT_ALLOWED: "AI 服务版本过旧，健康检查接口尚未部署。",
  };
  const error = new Error(
    messages[code] ||
      errorMessage(data?.error || data, `AI 请求失败（HTTP ${status}）。`)
  );
  error.code = code;
  error.status = status;
  error.requestId = data?.requestId || "";
  error.retryable = ![400, 401, 402, 403, 429].includes(status);
  return error;
}

export class CloudService {
  constructor(config = globalThis.VOCAB_CLOUD_CONFIG || {}) {
    this.config = {
      supabaseUrl: String(config.supabaseUrl || "").replace(/\/+$/, ""),
      supabaseAnonKey: String(config.supabaseAnonKey || ""),
    };
    this.configError = unsafeBrowserKey(this.config.supabaseAnonKey);
    this.session = this.loadSession();
    this.user = this.session?.user || null;
    this.status = "guest";
    this.error = "";
    this.lastSyncAt = 0;
    this.listeners = new Set();
    this.syncPromise = null;
    this.syncQueued = false;
    this.syncTimer = null;
    this.pollTimer = null;
    this.applyingRemote = false;
    this.initialized = false;
    this.autoSyncEnabled = true;
    this.conflicts = [];
    this.syncProgress = null;
  }

  get configured() {
    return Boolean(
      !this.configError &&
      /^https?:\/\/[^/]+/i.test(this.config.supabaseUrl) &&
        this.config.supabaseAnonKey
    );
  }

  get signedIn() {
    return Boolean(this.user && this.session?.access_token);
  }

  getState() {
    return {
      configured: this.configured,
      configError: this.configError,
      signedIn: this.signedIn,
      user: this.user
        ? {
            id: this.user.id,
            email: this.user.email,
          }
        : null,
      status: this.status,
      error: this.error,
      lastSyncAt: this.lastSyncAt,
      syncing: Boolean(this.syncPromise),
      autoSyncEnabled: this.autoSyncEnabled,
      conflicts: this.conflicts.map((conflict) => ({
        id: conflict.id,
        collection: conflict.collection,
        recordKey: conflict.record_key,
      })),
      syncProgress: this.syncProgress,
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  emit() {
    const next = this.getState();
    for (const listener of this.listeners) listener(next);
  }

  setStatus(status, error = "") {
    this.status = status;
    this.error = error;
    this.emit();
  }

  setAutoSyncEnabled(enabled) {
    this.autoSyncEnabled = enabled !== false;
    if (!this.autoSyncEnabled) {
      clearTimeout(this.syncTimer);
      if (this.signedIn) this.setStatus("local");
    }
    this.emit();
  }

  loadSession() {
    try {
      return safeJson(globalThis.localStorage?.getItem(SESSION_STORAGE_KEY));
    } catch {
      return null;
    }
  }

  saveSession(session) {
    this.session = session;
    this.user = session?.user || null;
    try {
      if (session) {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      throw new Error("浏览器禁止保存登录状态，请检查隐私设置。");
    }
  }

  authHeaders(accessToken = null) {
    const headers = {
      apikey: this.config.supabaseAnonKey,
      "Content-Type": "application/json",
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return headers;
  }

  async request(url, options = {}, timeoutMs = 20_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } catch (error) {
      if (error.name === "AbortError") {
        throw networkError("连接服务超时，请稍后重试。", "NETWORK_TIMEOUT", error);
      }
      if (globalThis.navigator?.onLine === false) {
        throw networkError("当前没有网络连接。", "OFFLINE", error);
      }
      throw networkError("服务不可达，请检查网络或稍后重试。", "SERVICE_UNREACHABLE", error);
    } finally {
      clearTimeout(timer);
    }
  }

  async signIn(email, password) {
    if (!this.configured) {
      throw new Error("云同步尚未配置，请先填写 Supabase 项目地址和公开密钥。");
    }
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail || !String(password || "")) {
      throw new Error("请输入邮箱和密码。");
    }
    this.setStatus("syncing");
    const response = await this.request(
      `${this.config.supabaseUrl}/auth/v1/token?grant_type=password`,
      {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify({
          email: normalizedEmail,
          password,
        }),
      }
    );
    const data = safeJson(await response.text());
    if (!response.ok || !data?.access_token || !data?.user?.id) {
      throw new Error(
        errorMessage(
          data,
          response.status === 400
            ? "邮箱或密码错误，或账号尚未被管理员创建。"
            : "登录失败，请稍后重试。"
        )
      );
    }

    const previousOwner = await db.getSetting("cloudOwnerId", null);
    if (previousOwner && previousOwner !== data.user.id) {
      await db.deleteAllUserData();
    }

    this.saveSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      token_type: data.token_type || "bearer",
      expires_at: Date.now() + Math.max(30, Number(data.expires_in || 3600)) * 1000,
      user: data.user,
    });
    await db.setSetting("cloudOwnerId", data.user.id, { silent: true });
    this.setStatus("syncing");
    try {
      await this.syncNow({ reason: "login" });
    } catch (error) {
      this.setStatus("error", error.message);
      throw error;
    }
    return this.getState();
  }

  async refreshSession() {
    if (!this.session?.refresh_token) throw new Error("登录已过期，请重新登录。");
    const response = await this.request(
      `${this.config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify({ refresh_token: this.session.refresh_token }),
      }
    );
    const data = safeJson(await response.text());
    if (!response.ok || !data?.access_token) {
      this.saveSession(null);
      throw new Error("登录已过期，请重新登录。");
    }
    this.saveSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token || this.session.refresh_token,
      token_type: data.token_type || "bearer",
      expires_at: Date.now() + Math.max(30, Number(data.expires_in || 3600)) * 1000,
      user: data.user || this.session.user,
    });
    return this.session.access_token;
  }

  async accessToken() {
    if (!this.session) throw new Error("请先登录。");
    if (Number(this.session.expires_at || 0) > Date.now() + 60_000) {
      return this.session.access_token;
    }
    return this.refreshSession();
  }

  async authRest(path, options = {}, retry = true) {
    const token = await this.accessToken();
    const { timeoutMs = 20_000, ...requestOptions } = options;
    const response = await this.request(`${this.config.supabaseUrl}${path}`, {
      ...requestOptions,
      headers: {
        ...this.authHeaders(token),
        ...(requestOptions.headers || {}),
      },
    }, timeoutMs);
    if (response.status === 401 && retry) {
      await this.refreshSession();
      return this.authRest(path, options, false);
    }
    return response;
  }

  async verifySession() {
    if (!this.session) return false;
    const token = await this.accessToken();
    const response = await this.request(`${this.config.supabaseUrl}/auth/v1/user`, {
      headers: this.authHeaders(token),
    });
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok) {
      throw new Error(`无法验证登录状态（HTTP ${response.status}）。`);
    }
    const user = safeJson(await response.text());
    if (!user?.id) return false;
    this.saveSession({ ...this.session, user });
    return true;
  }

  async signOut() {
    if (!this.user) return;
    if (!navigator.onLine) {
      throw new Error("当前离线，无法确认数据已同步。请联网同步后再退出。");
    }
    await this.syncNow({ reason: "logout", force: true });
    try {
      const token = await this.accessToken();
      await this.request(`${this.config.supabaseUrl}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: this.authHeaders(token),
      });
    } catch {
      // Local logout and cache removal still proceed after a successful sync.
    }
    this.saveSession(null);
    this.conflicts = [];
    await db.deleteAllUserData();
    this.lastSyncAt = 0;
    this.setStatus("guest");
  }

  async changePassword(password) {
    if (!this.signedIn) throw new Error("请先登录。");
    if (String(password || "").length < 8) {
      throw new Error("新密码至少需要 8 个字符。");
    }
    const token = await this.accessToken();
    const response = await this.request(`${this.config.supabaseUrl}/auth/v1/user`, {
      method: "PUT",
      headers: this.authHeaders(token),
      body: JSON.stringify({ password }),
    });
    if (!response.ok) {
      const data = safeJson(await response.text());
      throw new Error(errorMessage(data, "修改密码失败。"));
    }
  }

  async recognizeWords(words) {
    if (!this.signedIn) {
      const error = new Error("请先登录指定账号，再使用 AI 辅助释义。");
      error.code = "AUTH_REQUIRED";
      error.status = 401;
      error.retryable = false;
      throw error;
    }
    const requestOptions = {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vocab-Client": "vocab-trail-web",
        "X-Vocab-Device": deviceId(),
      },
      body: JSON.stringify({ items: words }),
      timeoutMs: AI_TIMEOUT_MS,
    };
    let response;
    try {
      response = await this.authRest("/functions/v1/recognize", requestOptions);
    } catch (error) {
      if (error.code === "SERVICE_UNREACHABLE") {
        throw networkError(
          "AI 接口不可达，可能是网络、DNS 或浏览器 CORS 阻止，请稍后重试。",
          "AI_CORS_OR_NETWORK",
          error
        );
      }
      if (error.code === "NETWORK_TIMEOUT") {
        throw networkError("AI 接口请求超时，请稍后重试。", "AI_TIMEOUT", error);
      }
      throw error;
    }
    const data = safeJson(await response.text());
    if (!response.ok) {
      throw aiResponseError(data, response.status);
    }
    if (!Array.isArray(data?.items)) {
      throw new Error("AI 服务返回的数据格式错误。");
    }
    return data;
  }

  async healthCheck() {
    if (!this.configured) {
      throw networkError("AI 服务地址尚未配置。", "AI_NOT_CONFIGURED");
    }
    const healthOptions = {
      headers: {
        Accept: "application/json",
        "X-Vocab-Client": "vocab-trail-web",
      },
      cache: "no-store",
      timeoutMs: 10_000,
    };
    const response = this.signedIn
      ? await this.authRest("/functions/v1/recognize?probe=1", healthOptions)
      : await this.request(
          `${this.config.supabaseUrl}/functions/v1/recognize`,
          {
            ...healthOptions,
            headers: {
              ...this.authHeaders(),
              ...healthOptions.headers,
            },
          },
          10_000
        );
    const data = safeJson(await response.text());
    if (!response.ok || data?.status !== "ok") {
      throw aiResponseError(data, response.status);
    }
    return data;
  }

  async initialize() {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.configured) {
      this.setStatus("unconfigured", this.configError);
      return;
    }

    globalThis.addEventListener?.("vocab-data-changed", () => {
      if (!this.applyingRemote && this.signedIn) this.scheduleSync();
    });
    globalThis.addEventListener?.("online", () => {
      if (this.signedIn && this.autoSyncEnabled) {
        this.syncNow({ reason: "online" }).catch(() => {});
      }
    });
    globalThis.addEventListener?.("offline", () => {
      if (this.signedIn) this.setStatus("offline");
    });
    document.addEventListener?.("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        this.signedIn &&
        this.autoSyncEnabled &&
        Date.now() - this.lastSyncAt > POLL_INTERVAL_MS
      ) {
        this.syncNow({ reason: "visible" }).catch(() => {});
      }
    });
    this.pollTimer = setInterval(() => {
      if (
        this.signedIn &&
        this.autoSyncEnabled &&
        navigator.onLine &&
        document.visibilityState === "visible"
      ) {
        this.syncNow({ reason: "poll" }).catch(() => {});
      }
    }, POLL_INTERVAL_MS);

    if (!this.session) {
      this.setStatus("guest");
      return;
    }

    try {
      const valid = await this.verifySession();
      if (!valid) {
        this.saveSession(null);
        if (await db.getSetting("cloudOwnerId", null)) {
          await db.deleteAllUserData();
        }
        this.setStatus("guest");
        return;
      }
      const owner = await db.getSetting("cloudOwnerId", null);
      if (owner && owner !== this.user.id) {
        this.saveSession(null);
        await db.deleteAllUserData();
        this.setStatus("guest");
        return;
      }
      await db.setSetting("cloudOwnerId", this.user.id, { silent: true });
      this.lastSyncAt = Number(await db.getSetting("lastCloudSyncAt", 0)) || 0;
      if (this.autoSyncEnabled) {
        await this.syncNow({ reason: "startup" });
      } else {
        this.setStatus("local");
      }
    } catch (error) {
      this.setStatus(navigator.onLine ? "error" : "offline", error.message);
    }
  }

  scheduleSync() {
    if (!this.signedIn) return;
    if (!this.autoSyncEnabled) {
      this.setStatus("local");
      return;
    }
    clearTimeout(this.syncTimer);
    this.setStatus("local");
    this.syncTimer = setTimeout(() => {
      this.syncNow({ reason: "local-change" }).catch(() => {});
    }, SYNC_DELAY_MS);
  }

  async syncNow({ reason = "manual", force = false } = {}) {
    if (!this.configured) throw new Error("云同步尚未配置。");
    if (!this.signedIn) throw new Error("请先登录。");
    if (!navigator.onLine) {
      this.setStatus("offline");
      throw new Error("当前离线，修改会保留在本机，联网后自动同步。");
    }
    if (this.syncPromise && !force) {
      this.syncQueued = true;
      return this.syncPromise;
    }
    if (this.syncPromise) await this.syncPromise.catch(() => {});

    this.syncPromise = this.performSync(reason);
    try {
      return await this.syncPromise;
    } finally {
      this.syncPromise = null;
      if (this.syncQueued && this.autoSyncEnabled) {
        this.syncQueued = false;
        setTimeout(() => {
          this.syncNow({ reason: "queued", force: true }).catch(() => {});
        }, 80);
      }
    }
  }

  async buildLocalMaps() {
    await db.ensureSessionSyncIds();
    const memoryBookIds = ["local", "ielts", "dse", "cet4", "cet6", "trending"];
    const [words, sessions, settings, groupSettings, tombstones, ...trackedSettingRecords] = await Promise.all([
      db.getAllWords(),
      db.getAllSessions(1000),
      db.getSettingRecord("userSettings"),
      db.getSettingRecord("libraryGroups"),
      db.getAllTombstones(),
      ...memoryBookIds.map((id) =>
        db.getSettingRecord(`learningProgress:${id}`)
      ),
      ...memoryBookIds.map((id) =>
        db.getSettingRecord(`wordMarks:${id}`)
      ),
    ]);
    const progressRecords = trackedSettingRecords.slice(0, memoryBookIds.length);
    const markRecords = trackedSettingRecords.slice(memoryBookIds.length);
    const records = new Map();
    const localTombstones = new Map();

    for (const word of words) {
      const key = String(word.key);
      records.set(recordId("words", key), {
        collection: "words",
        record_key: key,
        payload: word,
        updated_at: Number(word.updatedAt || word.createdAt || Date.now()),
        deleted_at: null,
      });
    }
    for (const session of sessions) {
      const key = String(session.syncId);
      const { id: _localId, ...sessionPayload } = session;
      records.set(recordId("sessions", key), {
        collection: "sessions",
        record_key: key,
        payload: { ...sessionPayload, syncId: key },
        updated_at: Number(session.completedAt || Date.now()),
        deleted_at: null,
      });
    }
    if (settings?.value) {
      records.set(recordId("settings", "userSettings"), {
        collection: "settings",
        record_key: "userSettings",
        payload: settings.value,
        updated_at: Number(settings.updatedAt || Date.now()),
        deleted_at: null,
      });
    }
    if (groupSettings?.value) {
      records.set(recordId("settings", "libraryGroups"), {
        collection: "settings",
        record_key: "libraryGroups",
        payload: groupSettings.value,
        updated_at: Number(groupSettings.updatedAt || Date.now()),
        deleted_at: null,
      });
    }
    for (const progress of progressRecords) {
      if (!progress?.key || !progress.value) continue;
      records.set(recordId("settings", progress.key), {
        collection: "settings",
        record_key: progress.key,
        payload: progress.value,
        updated_at: Number(progress.updatedAt || Date.now()),
        deleted_at: null,
      });
    }
    for (const marks of markRecords) {
      if (!marks?.key || !marks.value) continue;
      records.set(recordId("settings", marks.key), {
        collection: "settings",
        record_key: marks.key,
        payload: marks.value,
        updated_at: Number(marks.updatedAt || Date.now()),
        deleted_at: null,
      });
    }
    for (const tombstone of tombstones) {
      localTombstones.set(recordId(tombstone.collection, tombstone.recordKey), {
        collection: tombstone.collection,
        record_key: String(tombstone.recordKey),
        payload: null,
        updated_at: Number(tombstone.deletedAt || Date.now()),
        deleted_at: Number(tombstone.deletedAt || Date.now()),
      });
    }
    return { records, localTombstones };
  }

  async fetchRemoteRecords() {
    const rows = [];
    let offset = 0;
    while (true) {
      const response = await this.authRest(
        `/rest/v1/vocab_records?select=collection,record_key,payload,updated_at,deleted_at&order=collection.asc,record_key.asc&limit=${PAGE_SIZE}&offset=${offset}`
      );
      if (!response.ok) {
        const data = safeJson(await response.text());
        throw new Error(errorMessage(data, `读取云端数据失败（HTTP ${response.status}）。`));
      }
      const page = await response.json();
      if (!Array.isArray(page)) throw new Error("云端返回的数据格式错误。");
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
      offset += page.length;
    }
    return rows;
  }

  async applyRemoteRecord(remote) {
    if (remote.collection === "words") {
      if (remote.deleted_at) {
        await db.deleteWord(remote.record_key, {
          tombstone: false,
          silent: true,
        });
      } else if (remote.payload) {
        await db.putWord(
          {
            ...remote.payload,
            key: remote.record_key,
            updatedAt: Number(remote.updated_at),
          },
          { silent: true }
        );
      }
      return;
    }
    if (remote.collection === "sessions") {
      if (remote.deleted_at) {
        await db.deleteSessionBySyncId(remote.record_key, { silent: true });
      } else if (remote.payload) {
        const sessions = await db.getAllSessions(1000);
        if (!sessions.some((session) => session.syncId === remote.record_key)) {
          const { id: _localId, ...sessionPayload } = remote.payload;
          await db.addSession(
            {
              ...sessionPayload,
              syncId: remote.record_key,
              completedAt: Number(remote.updated_at),
            },
            20,
            { silent: true }
          );
        }
      }
      return;
    }
    if (
      remote.collection === "settings" &&
      (remote.record_key === "userSettings" ||
        remote.record_key === "libraryGroups" ||
        String(remote.record_key).startsWith("learningProgress:") ||
        String(remote.record_key).startsWith("wordMarks:"))
    ) {
      await db.setSetting(
        remote.record_key,
        remote.deleted_at ? null : remote.payload,
        {
          updatedAt: Number(remote.updated_at),
          silent: true,
        }
      );
    }
  }

  async uploadRecords(records) {
    this.syncProgress = { completed: 0, total: records.length };
    this.emit();
    for (let index = 0; index < records.length; index += UPSERT_SIZE) {
      const chunk = records.slice(index, index + UPSERT_SIZE);
      const response = await this.authRest(
        "/rest/v1/vocab_records?on_conflict=user_id,collection,record_key",
        {
          method: "POST",
          headers: {
            Prefer: "resolution=merge-duplicates,return=minimal",
          },
          body: JSON.stringify(
            chunk.map((record) => ({
              user_id: this.user.id,
              collection: record.collection,
              record_key: record.record_key,
              payload: record.payload,
              updated_at: record.updated_at,
              deleted_at: record.deleted_at,
            }))
          ),
        }
      );
      if (!response.ok) {
        const data = safeJson(await response.text());
        throw new Error(errorMessage(data, `上传云端数据失败（HTTP ${response.status}）。`));
      }
      this.syncProgress = {
        completed: Math.min(records.length, index + chunk.length),
        total: records.length,
      };
      this.emit();
    }
    this.syncProgress = null;
    this.emit();
  }

  async performSync(reason) {
    this.setStatus("syncing");
    try {
      const owner = await db.getSetting("cloudOwnerId", null);
      if (owner && owner !== this.user.id) {
        throw new Error("本机缓存属于其他账户，请先重新登录。");
      }
      await db.setSetting("cloudOwnerId", this.user.id, { silent: true });
      const [{ records, localTombstones }, remoteRows] = await Promise.all([
        this.buildLocalMaps(),
        this.fetchRemoteRecords(),
      ]);
      const remoteMap = new Map(
        remoteRows.map((row) => [recordId(row.collection, row.record_key), row])
      );
      const recordsToUpload = [];
      const conflicts = [];
      const obsoleteTombstoneIds = [];
      let appliedRemote = false;
      const allIds = new Set([
        ...records.keys(),
        ...localTombstones.keys(),
        ...remoteMap.keys(),
      ]);

      for (const id of allIds) {
        const localRecord = records.get(id);
        const localTombstone = localTombstones.get(id);
        const remote = remoteMap.get(id);
        const localActiveTime = Number(localRecord?.updated_at || 0);
        const localDeletedTime = Number(localTombstone?.updated_at || 0);
        const localWinner =
          localDeletedTime > localActiveTime
            ? localTombstone
            : localRecord || localTombstone || null;
        const localTime = Number(localWinner?.updated_at || 0);
        const remoteTime = Number(
          remote?.deleted_at || remote?.updated_at || 0
        );
        const payloadChanged =
          localRecord &&
          remote &&
          !remote.deleted_at &&
          JSON.stringify(localRecord.payload) !== JSON.stringify(remote.payload);
        if (
          this.lastSyncAt > 0 &&
          payloadChanged &&
          localTime > this.lastSyncAt &&
          remoteTime > this.lastSyncAt
        ) {
          conflicts.push({
            id,
            collection: String(localRecord.collection),
            record_key: String(localRecord.record_key),
            local: localRecord,
            remote,
          });
          continue;
        }

        if (remote && remoteTime > localTime) {
          this.applyingRemote = true;
          try {
            await this.applyRemoteRecord(remote);
            appliedRemote = true;
          } finally {
            this.applyingRemote = false;
          }
          if (
            localTombstone &&
            localTombstone.updated_at > Number(remote.deleted_at || 0)
          ) {
            recordsToUpload.push(localTombstone);
          } else if (localTombstone) {
            obsoleteTombstoneIds.push(localTombstone.collection + ":" + localTombstone.record_key);
          }
          continue;
        }

        if (localWinner && localTime > remoteTime) {
          recordsToUpload.push(localWinner);
          if (localRecord && localTombstone && localActiveTime >= localDeletedTime) {
            obsoleteTombstoneIds.push(
              localTombstone.collection + ":" + localTombstone.record_key
            );
          }
          continue;
        }

        if (!remote && localWinner) recordsToUpload.push(localWinner);
      }

      if (recordsToUpload.length) await this.uploadRecords(recordsToUpload);
      for (const id of new Set(obsoleteTombstoneIds)) {
        await db.deleteTombstone(id);
      }
      this.lastSyncAt = Date.now();
      await db.setSetting("lastCloudSyncAt", this.lastSyncAt, { silent: true });
      this.conflicts = conflicts;
      this.setStatus(conflicts.length ? "conflict" : "synced");
      if (appliedRemote) {
        globalThis.dispatchEvent?.(
          new CustomEvent("vocab-cloud-applied", {
            detail: { reason },
          })
        );
      }
      return {
        uploaded: recordsToUpload.length,
        downloaded: appliedRemote ? 1 : 0,
      };
    } catch (error) {
      this.syncProgress = null;
      this.setStatus(navigator.onLine ? "error" : "offline", error.message);
      throw error;
    }
  }

  mergeConflictPayload(localPayload, remotePayload) {
    if (Array.isArray(localPayload) && Array.isArray(remotePayload)) {
      return [...new Map(
        [...remotePayload, ...localPayload].map((item, index) => [
          item?.id || item?.key || `${index}:${JSON.stringify(item)}`,
          item,
        ])
      ).values()];
    }
    if (
      localPayload &&
      remotePayload &&
      typeof localPayload === "object" &&
      typeof remotePayload === "object"
    ) {
      if (localPayload.key && localPayload.word && remotePayload.word) {
        const meanings = [
          ...new Set([
            ...(Array.isArray(remotePayload.meanings) ? remotePayload.meanings : []),
            ...(Array.isArray(localPayload.meanings) ? localPayload.meanings : []),
          ]),
        ];
        const groupIds = [
          ...new Set([
            ...(Array.isArray(remotePayload.groupIds) ? remotePayload.groupIds : []),
            ...(Array.isArray(localPayload.groupIds) ? localPayload.groupIds : []),
          ]),
        ];
        return {
          ...remotePayload,
          ...localPayload,
          meanings,
          groupIds,
          correctCount: Math.max(
            Number(remotePayload.correctCount || 0),
            Number(localPayload.correctCount || 0)
          ),
          wrongCount: Math.max(
            Number(remotePayload.wrongCount || 0),
            Number(localPayload.wrongCount || 0)
          ),
        };
      }
      return { ...remotePayload, ...localPayload };
    }
    return localPayload;
  }

  async resolveConflict(id, choice) {
    const conflict = this.conflicts.find((item) => item.id === id);
    if (!conflict) throw new Error("冲突已经不存在。");
    if (choice === "cloud") {
      this.applyingRemote = true;
      try {
        await this.applyRemoteRecord(conflict.remote);
      } finally {
        this.applyingRemote = false;
      }
    } else if (choice === "local") {
      await this.uploadRecords([conflict.local]);
    } else if (choice === "merge") {
      const payload = this.mergeConflictPayload(
        conflict.local.payload,
        conflict.remote.payload
      );
      if (conflict.collection === "words") {
        await db.putWord(
          { ...payload, key: conflict.record_key, updatedAt: Date.now() },
          { silent: true }
        );
      } else if (conflict.collection === "settings") {
        await db.setSetting(conflict.record_key, payload, { silent: true });
      }
      await this.uploadRecords([
        {
          ...conflict.local,
          payload,
          updated_at: Date.now(),
        },
      ]);
    } else {
      throw new Error("未知的冲突处理方式。");
    }
    this.conflicts = this.conflicts.filter((item) => item.id !== id);
    this.setStatus(this.conflicts.length ? "conflict" : "synced");
  }

  async deleteAllCloudData() {
    if (!this.signedIn) return;
    const response = await this.authRest(
      `/rest/v1/vocab_records?user_id=eq.${encodeURIComponent(this.user.id)}`,
      { method: "DELETE" }
    );
    if (!response.ok) {
      const data = safeJson(await response.text());
      throw new Error(errorMessage(data, "删除云端数据失败。"));
    }
    await db.clearTombstones();
    this.lastSyncAt = Date.now();
    this.setStatus("synced");
  }
}
