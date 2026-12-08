import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function goToView(page, view) {
  if (view === "home" && (await page.locator("#view-home").isVisible())) return;
  const myEntries = {
    library: "#myLibraryButton",
    stats: "#myStatsButton",
    data: "#myDataButton",
  };
  if (myEntries[view]) {
    if (!(await page.locator("#view-my").isVisible())) {
      await page.locator('.main-nav [data-view="my"]').click();
    }
    await page.locator(myEntries[view]).click();
    return;
  }
  await page.locator(`.main-nav [data-view="${view}"]`).click();
}

async function openAccount(page) {
  const topButton = page.locator("#accountButton");
  if (await topButton.isVisible().catch(() => false)) {
    await topButton.click();
  } else {
    await page.locator("#profileNavButton").click();
    await page.locator("#accountButton").click();
  }
}
const defaultPlaywright =
  "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const playwrightRoot = process.env.PLAYWRIGHT_MODULE || defaultPlaywright;
const browserExecutable =
  process.env.BROWSER_EXECUTABLE ||
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  try {
    ({ chromium } = await import(pathToFileURL(path.join(playwrightRoot, "index.mjs")).href));
  } catch {
    throw new Error(
      "找不到 Playwright。请安装 playwright，或通过 PLAYWRIGHT_MODULE 指向其包目录。"
    );
  }
}

const WORDS = {
  apple: { meanings: ["苹果", "苹果公司"], partOfSpeech: "n." },
  environment: { meanings: ["环境"], partOfSpeech: "n." },
  "take off": { meanings: ["起飞", "脱下"], partOfSpeech: "phr." },
  "look forward to": { meanings: ["期待", "盼望"], partOfSpeech: "phr." },
  "well-known": { meanings: ["著名的"], partOfSpeech: "adj." },
  "don't": { meanings: ["不要"], partOfSpeech: "v." },
  learning: { meanings: ["学习"], partOfSpeech: "n." },
  beautiful: { meanings: ["美丽的"], partOfSpeech: "adj." },
  computer: { meanings: ["计算机"], partOfSpeech: "n." },
  journey: { meanings: ["旅程"], partOfSpeech: "n." },
};

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, child) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("App server exited early");
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The child may still be starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error("Timed out waiting for app server");
}

function listenBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function waitForCondition(check, message, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

let aiCalls = 0;
const aiCallsByWord = new Map();
const aiServer = http.createServer(async (req, res) => {
  try {
    const raw = await listenBody(req);
    const body = JSON.parse(raw);
    assert.equal(req.headers.authorization, "Bearer browser-test-secret-key");
    const userContent = body.messages.at(-1).content;
    const words = JSON.parse(userContent.split("\n").at(-1)).words;
    aiCalls += 1;
    for (const word of words) {
      const key = word.toLowerCase();
      aiCallsByWord.set(key, (aiCallsByWord.get(key) || 0) + 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    const items = words.map((word) => {
      const entry = WORDS[word.toLowerCase()];
      return {
        word,
        meanings: entry?.meanings || [],
        partOfSpeech: entry?.partOfSpeech || "",
        recognized: Boolean(entry),
      };
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({ items }),
            },
          },
        ],
      })
    );
  } catch (error) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: error.message } }));
  }
});
const aiPort = await listen(aiServer);

const cloudUsers = new Map([
  [
    "owner@example.com",
    {
      id: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      password: "owner-password-123",
    },
  ],
  [
    "friend@example.com",
    {
      id: "22222222-2222-4222-8222-222222222222",
      email: "friend@example.com",
      password: "friend-password-123",
    },
  ],
]);
const cloudTokens = new Map();
const cloudRefreshTokens = new Map();
const cloudRecords = new Map();
let cloudTokenSequence = 0;

function cloudCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "apikey, authorization, content-type, prefer"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
}

function cloudUserFromRequest(req) {
  const authorization = String(req.headers.authorization || "");
  const token = authorization.replace(/^Bearer\s+/i, "");
  return cloudUsers.get([...cloudTokens.entries()].find(([, value]) => value === token)?.[0]);
}

function issueCloudTokens(user) {
  cloudTokenSequence += 1;
  const accessToken = `access-${cloudTokenSequence}-${user.id}`;
  const refreshToken = `refresh-${cloudTokenSequence}-${user.id}`;
  cloudTokens.set(user.email, accessToken);
  cloudRefreshTokens.set(refreshToken, user);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: 3600,
    user: {
      id: user.id,
      email: user.email,
    },
  };
}

const cloudServer = http.createServer(async (req, res) => {
  cloudCors(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "POST" && url.pathname === "/auth/v1/token") {
      const body = JSON.parse((await listenBody(req)) || "{}");
      if (url.searchParams.get("grant_type") === "refresh_token") {
        const user = cloudRefreshTokens.get(body.refresh_token);
        if (!user) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ msg: "Invalid refresh token" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(issueCloudTokens(user)));
        return;
      }
      const user = cloudUsers.get(String(body.email || "").toLowerCase());
      if (!user || user.password !== body.password) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ msg: "Invalid login credentials" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(issueCloudTokens(user)));
      return;
    }

    if (url.pathname === "/auth/v1/user") {
      const user = cloudUserFromRequest(req);
      if (!user) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ msg: "JWT expired" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: user.id, email: user.email }));
      return;
    }

    if (url.pathname === "/auth/v1/logout") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/functions/v1/recognize") {
      const user = cloudUserFromRequest(req);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        status: "ok",
        aiConfigured: true,
        authRequired: true,
        guestAiEnabled: false,
        authenticated: Boolean(user),
        authorized: Boolean(user),
        aiAvailable: Boolean(user),
        quota: user ? { used: 0, remaining: 30, limit: 30 } : null,
        batchSize: 8,
        guestBatchSize: 0,
        maxInputChars: 80,
      }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/functions/v1/recognize") {
      const user = cloudUserFromRequest(req);
      const body = JSON.parse((await listenBody(req)) || "{}");
      const words = Array.isArray(body.items) ? body.items : [];
      aiCalls += 1;
      for (const word of words) {
        const key = String(word).toLowerCase();
        aiCallsByWord.set(key, (aiCallsByWord.get(key) || 0) + 1);
      }
      const items = words.map((word) => {
        const entry = WORDS[String(word).toLowerCase()];
        return {
          word,
          meanings: entry?.meanings || [],
          partOfSpeech: entry?.partOfSpeech || "",
          recognized: Boolean(entry),
        };
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ items, quota: { used: 1, limit: 30 }, guest: !user }));
      return;
    }

    if (url.pathname.startsWith("/rest/v1/vocab_records")) {
      const user = cloudUserFromRequest(req);
      if (!user) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Unauthorized" }));
        return;
      }
      if (req.method === "GET") {
        const offset = Number(url.searchParams.get("offset") || 0);
        const limit = Number(url.searchParams.get("limit") || 500);
        const rows = [...cloudRecords.entries()]
          .filter(([key]) => key.startsWith(`${user.id}\u001f`))
          .map(([, value]) => value)
          .sort((a, b) =>
            `${a.collection}:${a.record_key}`.localeCompare(
              `${b.collection}:${b.record_key}`
            )
          )
          .slice(offset, offset + limit);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(rows));
        return;
      }
      if (req.method === "POST") {
        const rows = JSON.parse((await listenBody(req)) || "[]");
        for (const row of rows) {
          const key = `${row.user_id}\u001f${row.collection}\u001f${row.record_key}`;
          cloudRecords.set(key, row);
        }
        res.writeHead(201);
        res.end();
        return;
      }
      if (req.method === "DELETE") {
        for (const key of [...cloudRecords.keys()]) {
          if (key.startsWith(`${user.id}\u001f`)) cloudRecords.delete(key);
        }
        res.writeHead(204);
        res.end();
        return;
      }
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Not found" }));
  } catch (error) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: error.message }));
  }
});
const cloudPort = await listen(cloudServer);
const cloudUrl = `http://127.0.0.1:${cloudPort}`;

const appPort = await freePort();
const appServer = spawn(process.execPath, ["server.js"], {
  cwd: rootDir,
  env: {
    ...process.env,
    PORT: String(appPort),
    AI_BASE_URL: `http://127.0.0.1:${aiPort}/v1`,
    AI_API_KEY: "browser-test-secret-key",
    AI_MODEL: "browser-test-model",
    AI_TIMEOUT_MS: "10000",
    VOCAB_ALLOW_LOCAL_CLOUD: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

const baseUrl = `http://127.0.0.1:${appPort}`;
const consoleErrors = [];
let browser;
try {
  await waitForHttp(`${baseUrl}/api/health`, appServer);
  browser = await chromium.launch({
    executablePath: browserExecutable,
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  await context.addInitScript(({ injectedCloudUrl }) => {
    window.VOCAB_CLOUD_CONFIG = {
      supabaseUrl: injectedCloudUrl,
      supabaseAnonKey: "browser-test-anon-key",
    };
    window.__spoken = [];
    window.__speechCancelCount = 0;
    class MockUtterance {
      constructor(text) {
        this.text = text;
        this.lang = "";
        this.rate = 1;
        this.pitch = 1;
        this.volume = 1;
        this.voice = null;
      }
    }
    const mockVoice = {
      name: "Browser Test English",
      lang: "en-US",
      voiceURI: "browser-test-en-us",
      default: true,
      localService: true,
    };
    const synth = {
      getVoices: () => [mockVoice],
      addEventListener: () => {},
      removeEventListener: () => {},
      speak: (utterance) => {
        window.__spoken.push({ text: utterance.text, rate: utterance.rate, lang: utterance.lang });
      },
      cancel: () => {
        window.__speechCancelCount += 1;
      },
      pause: () => {},
      resume: () => {},
    };
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: MockUtterance,
    });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: synth,
    });
  }, { injectedCloudUrl: cloudUrl });
  await context.route("**/cloud-config.js", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      body: `globalThis.VOCAB_CLOUD_CONFIG = ${JSON.stringify({
        supabaseUrl: cloudUrl,
        supabaseAnonKey: "browser-test-anon-key",
      })};`,
    });
  });

  const page = await context.newPage();
  let fullWordbookRequests = 0;
  const requestedWordbookShards = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/\/data\/wordbooks\/(ielts|dse|cet4|cet6)\.json/.test(url)) {
      fullWordbookRequests += 1;
    }
    const shardMatch = url.match(/\/data\/wordbooks\/shards\/([^/]+)\/(\d+)\.json/);
    if (shardMatch) requestedWordbookShards.push(`${shardMatch[1]}:${shardMatch[2]}`);
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    ) {
      consoleErrors.push(`console: ${message.text()}`);
    }
  });

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await page.waitForFunction(
    () => document.querySelector("#serviceStateText")?.textContent === "本地"
  );
  assert.equal(await page.locator("#view-home").isVisible(), true);
  assert.equal(await page.locator("#view-library").isVisible(), false);
  assert.match(await page.locator("#homeLearnCard").textContent(), /学习/);
  assert.deepEqual(
    (await page.locator(".main-nav .nav-button").allTextContents()).map((text) =>
      text.replace(/[^\u4e00-\u9fff]/g, "")
    ),
    ["首页", "记背", "学习", "词书", "我的"]
  );
  assert.equal(await page.locator("#checkInButton").isVisible(), true);
  assert.equal(await page.locator("#homeLearnCard").isVisible(), true);
  assert.equal(await page.locator("#homeReviewCard").isVisible(), true);
  await goToView(page, "library");
  assert.equal(await page.locator("#libraryCount").textContent(), "0");

  const aiCallsBeforeLocalImport = aiCalls;
  await page.locator("#singleWord").fill("orange 苹果");
  await page.locator("#addSingleButton").click();
  await page.waitForFunction(
    () => document.querySelector("#recognitionTitle")?.textContent === "释义错误"
  );
  assert.equal(await page.locator("#libraryCount").textContent(), "0");
  assert.match(await page.locator("#failureList").textContent(), /橙子/);
  assert.equal(await page.locator("#singleWord").inputValue(), "orange 苹果");
  assert.equal(aiCalls, aiCallsBeforeLocalImport);

  // A correct bilingual pair is saved locally without any AI network request.
  await page.locator("#singleWord").fill("Apple 苹果");
  await page.locator("#addSingleButton").click();
  await page.waitForFunction(() => document.querySelector("#recognitionTitle")?.textContent === "保存完成");
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.equal(await page.locator(".word-primary").first().textContent(), "Apple");
  assert.match(await page.locator(".meaning-text").first().textContent(), /苹果/);
  assert.match(await page.locator(".source-badge").first().textContent(), /本地录入/);
  assert.match(await page.locator("#recognitionMessage").textContent(), /已保存 1 个/);
  assert.equal(aiCalls, aiCallsBeforeLocalImport);
  assert.equal(aiCallsByWord.get("apple") || 0, 0);

  assert.equal(await page.locator("#aiToggle").isDisabled(), true);
  assert.equal(await page.locator("#recognizeButton").isDisabled(), true);
  assert.match(await page.locator("#aiAccessHint").textContent(), /登录后可用/);

  if (process.env.CAPTURE_MEMORY) {
    await page.screenshot({
      path: "test-results/dark-library-desktop.png",
      fullPage: true,
    });
  }

  // Guest mode can use local memory cards without an account or AI.
  await goToView(page, "memorize");
  await page.waitForFunction(() =>
    document.querySelector("#memorizeStatus")?.textContent.includes("我的本地词库 · 1")
  );
  if (!(await page.locator("#memoryCard").isVisible())) {
    await page.locator("#startMemorizeButton").click();
  }
  await page.locator("#memoryCard").waitFor({ state: "visible" });
  await page.locator("#revealMeaningButton").click();
  await page.locator("#memoryDetails").waitFor({ state: "visible" });
  assert.match(await page.locator("#memoryMeanings").textContent(), /苹果/);
  await page.locator("#memoryFamiliarButton").click();
  await page.locator("#memoryEmpty").waitFor({ state: "visible" });
  await goToView(page, "library");
  await page
    .locator('#wordTableBody [data-mark-action="familiar"][data-mark-key="apple"]')
    .click();
  await page.waitForFunction(
    () =>
      !document
        .querySelector('#wordTableBody [data-mark-action="familiar"][data-mark-key="apple"]')
        ?.classList.contains("is-active")
  );

  // A designated account is required by Supabase and receives the local guest data.
  await openAccount(page);
  await page.locator("#loginEmail").fill("owner@example.com");
  await page.locator("#loginPassword").fill("owner-password-123");
  await page.locator("#loginButton").click();
  await page.waitForFunction(
    () =>
      document.querySelector("#accountEmail")?.textContent === "owner@example.com" ||
      document.querySelector("#loginError")?.hidden === false
  );
  assert.equal(
    await page.locator("#accountEmail").textContent(),
    "owner@example.com",
    await page.locator("#loginError").textContent()
  );
  await page.waitForFunction(
    () => document.querySelector("#serviceStateText")?.textContent === "已同步"
  );
  assert.ok(
    [...cloudRecords.values()].some(
      (record) => record.collection === "words" && record.record_key === "apple"
    )
  );
  await page.locator('[data-close-dialog="accountDialog"]').click();
  await goToView(page, "home");
  await page.locator("#checkInButton").click();
  await page.waitForFunction(() => document.querySelector("#checkInButton")?.disabled === true);
  assert.match(await page.locator("#checkinStreak").textContent(), /连续 1 天/);
  await goToView(page, "library");
  await page.locator(".switch-control").click();
  await page.waitForFunction(() => document.querySelector("#aiToggle")?.checked === true);
  await page.waitForFunction(() =>
    document.querySelector("#aiAccessHint")?.textContent.includes("已开启")
  );
  assert.match(await page.locator("#aiAccessHint").textContent(), /已开启/);
  await page.waitForFunction(() => !document.querySelector("#recognizeButton")?.disabled);

  // Only explicitly clicking the AI button processes English-only lines.
  await page.locator("#bulkWords").fill(
    [
      "apple",
      "environment",
      "take off",
      "look forward to",
      "well-known",
      "don't",
      "learning",
      "beautiful",
      "computer",
      "journey",
      "  APPLE  ",
      "",
    ].join("\n")
  );
  await page.locator("#recognizeButton").click();
  await page.waitForFunction(() => document.querySelector("#recognitionTitle")?.textContent === "识别完成");
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 10);
  assert.equal(aiCallsByWord.get("apple") || 0, 0);
  assert.equal(await page.locator("#libraryCount").textContent(), "10");
  const stableThemeId = await page.evaluate(() => document.body.dataset.theme);

  // IndexedDB survives a full page reload.
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 10);
  assert.match(await page.locator("#wordTableBody").textContent(), /look forward to/);
  await page.waitForFunction(() => document.querySelector("#checkInButton")?.disabled === true);
  assert.equal(await page.evaluate(() => document.body.dataset.theme), stableThemeId);
  await goToView(page, "home");
  assert.equal(await page.locator("#view-home").isVisible(), true);
  assert.match(await page.locator("#homeGroupLabel").textContent(), /全部分组/);
  await page.locator("#homeLearnCard").click();
  await page.locator("#view-study").waitFor({ state: "visible" });
  if (process.env.CAPTURE_MEMORY) {
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(rootDir, "test-results", "classify-desktop.png"),
      fullPage: true,
    });
  }
  await page.goBack();
  assert.equal(await page.locator("#view-home").isVisible(), true);
  await page.locator("#homeLearnCard").click();
  await page.locator("#view-study").waitFor({ state: "visible" });
  await page.locator("#classifyBackHomeButton").click();
  assert.equal(await page.locator("#view-home").isVisible(), true);
  await goToView(page, "library");

  // Themes stay stable during the day, can be previewed manually, and restore cleanly.
  await page.locator("#themeButton").click();
  assert.equal(await page.locator(".theme-preview-card").count(), 30);
  assert.equal(await page.locator("#themeAttribution a").count(), 2);
  const dailyThemeId = await page.evaluate(() => document.body.dataset.theme);
  const alternateTheme = page.locator(".theme-preview-card:not(.is-active)").first();
  const alternateThemeId = await alternateTheme.getAttribute("data-theme-id");
  await page.evaluate(() => window.scrollTo(0, 120));
  const scrollBeforeTheme = await page.evaluate(() => window.scrollY);
  await alternateTheme.click();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), alternateThemeId);
  assert.ok(
    Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeTheme) <= 2
  );
  await page.locator('[data-close-dialog="themeDialog"]').click();
  await page.reload({ waitUntil: "networkidle" });
  assert.equal(await page.evaluate(() => document.body.dataset.theme), alternateThemeId);
  await page.locator("#themeButton").click();
  await page.evaluate(() => {
    document.querySelector("#themeBackdropImage").src = "/missing-theme.webp";
    document.querySelector(".hero-art").src = "/missing-theme.webp";
  });
  await page.waitForFunction(
    () => document.querySelector("#themeBackdropImage")?.hidden === true
  );
  await page.waitForFunction(() =>
    document.querySelector(".hero-art")?.src.includes("journey-landscape.svg")
  );
  await page.locator("#restoreThemeButton").click();
  await page.waitForFunction(
    () => document.querySelector("#themeBackdropImage")?.hidden === false
  );
  assert.equal(await page.evaluate(() => document.body.dataset.theme), dailyThemeId);
  await page.locator('[data-close-dialog="themeDialog"]').click();

  // Groups can be created, assigned in bulk, filtered and used as a quiz scope.
  await page.locator("#manageGroupsButton").click();
  for (const name of ["四级词汇", "复习清单"]) {
    await page.locator("#newGroupName").fill(name);
    await page.locator("#createGroupForm button[type=submit]").click();
    await page.waitForFunction(
      (groupName) => document.querySelector("#groupManageList")?.textContent.includes(groupName),
      name
    );
  }
  await page.locator('[data-close-dialog="groupsDialog"]').click();

  const groupChoice = (container, name) =>
    page
      .locator(`${container} .group-choice`)
      .filter({ hasText: name })
      .locator('input[type="checkbox"]');
  await groupChoice("#addGroupPicker", "四级词汇").check();
  await page.locator("#singleWord").fill("groupword 分类测试");
  await page.locator("#addSingleButton").click();
  await page.waitForFunction(() => document.querySelector("#recognitionTitle")?.textContent === "保存完成");
  const tempGroupRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^groupword$/i }) });
  await tempGroupRow.waitFor();
  assert.match(await tempGroupRow.textContent(), /四级词汇/);
  await tempGroupRow.locator('[data-action="edit"]').click();
  await page.locator("#editWordEnglish").fill("groupwordtwo");
  assert.equal(
    await groupChoice("#editGroupPicker", "四级词汇").isChecked(),
    true
  );
  await page.locator("#saveWordEditButton").click();
  await page.waitForFunction(() => !document.querySelector("#editWordDialog")?.open);
  const renamedGroupRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^groupwordtwo$/i }) });
  await renamedGroupRow.waitFor();
  assert.match(await renamedGroupRow.textContent(), /四级词汇/);
  page.once("dialog", (dialog) => dialog.accept());
  await renamedGroupRow.locator('[data-action="delete"]').click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");

  await page.locator('[data-select-word="apple"]').check();
  await page.locator('[data-select-word="environment"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "四级词汇" });
  await page.locator("#bulkAddGroupButton").click();
  await page.waitForFunction(() => document.querySelector("#bulkGroupBar")?.hidden === true);
  await page.locator("#libraryGroupFilter").selectOption({ label: "四级词汇 (2)" });
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 2);
  assert.match(await page.locator("#wordTableBody").textContent(), /apple/i);
  assert.match(await page.locator("#wordTableBody").textContent(), /environment/i);

  await page.locator("#libraryGroupFilter").selectOption("all");
  await page.locator('[data-select-word="apple"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "复习清单" });
  await page.locator("#bulkAddGroupButton").click();
  await page.locator("#libraryGroupFilter").selectOption({ label: "复习清单 (1)" });
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.match(await page.locator("#wordTableBody").textContent(), /apple/i);
  await page.locator("#libraryGroupFilter").selectOption("all");

  await page.locator('[data-select-word="apple"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "四级词汇" });
  await page.locator("#bulkRemoveGroupButton").click();
  await page.waitForFunction(() => document.querySelector("#bulkGroupBar")?.hidden === true);
  await page.locator("#libraryGroupFilter").selectOption({ label: "四级词汇 (1)" });
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.match(await page.locator("#wordTableBody").textContent(), /environment/i);
  await page.locator("#libraryGroupFilter").selectOption("all");
  await page.locator('[data-select-word="apple"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "四级词汇" });
  await page.locator("#bulkAddGroupButton").click();
  await page.waitForFunction(() => document.querySelector("#bulkGroupBar")?.hidden === true);
  await page.locator('[data-select-word="apple"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "四级词汇" });
  await page.locator("#bulkMoveGroupButton").click();
  await page.waitForFunction(() => document.querySelector("#bulkGroupBar")?.hidden === true);
  await page.locator('[data-select-word="apple"]').check();
  await page.locator("#bulkGroupSelect").selectOption({ label: "复习清单" });
  await page.locator("#bulkAddGroupButton").click();
  await page.waitForFunction(() => document.querySelector("#bulkGroupBar")?.hidden === true);
  await page.locator("#libraryGroupFilter").selectOption("all");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");
  await page.locator("#libraryGroupFilter").selectOption({ label: "四级词汇 (2)" });
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 2);
  await page.locator("#libraryGroupFilter").selectOption("all");

  await goToView(page, "study");
  await page.locator("#quizWordbook").selectOption("local");
  await groupChoice("#quizGroupPicker", "全部").uncheck();
  await groupChoice("#quizGroupPicker", "四级词汇").check();
  await groupChoice("#quizGroupPicker", "复习清单").check();
  await page.waitForFunction(() =>
    document.querySelector("#quizPoolCount")?.textContent.includes("2")
  );
  await page.reload({ waitUntil: "networkidle" });
  await goToView(page, "study");
  await page.waitForFunction(() =>
    document.querySelector("#quizPoolCount")?.textContent.includes("2")
  );
  assert.equal(
    await groupChoice("#quizGroupPicker", "四级词汇").isChecked(),
    true
  );
  assert.equal(
    await groupChoice("#quizGroupPicker", "复习清单").isChecked(),
    true
  );
  await page.locator("#quizMode").selectOption("en-zh");
  await page.locator("#quizCount").selectOption("20");
  await page.locator("#startQuizButton").click();
  const scopedWords = new Set();
  for (let index = 0; index < 2; index += 1) {
    const scopedWord = (await page.locator("#questionPrompt").innerText()).split("\n").at(-1).trim().toLowerCase();
    assert.equal(scopedWords.has(scopedWord), false);
    scopedWords.add(scopedWord);
    await page.locator("#answerInput").fill(WORDS[scopedWord].meanings[0]);
    await page.locator("#submitAnswerButton").click();
    await page.locator("#answerFeedback").waitFor({ state: "visible" });
    await page.locator("#nextQuestionButton").click();
    if (index < 1) {
      await page.waitForFunction(() => document.querySelector("#answerFeedback")?.hidden === true);
    }
  }
  await page.locator("#roundResult").waitFor({ state: "visible" });
  assert.match(await page.locator("#resultScope").textContent(), /四级词汇/);
  assert.match(await page.locator("#resultScope").textContent(), /复习清单/);
  await page.locator("#resultHomeButton").click();
  assert.equal(await page.locator("#view-home").isVisible(), true);
  assert.match(await page.locator("#homeGroupLabel").textContent(), /四级词汇/);
  assert.match(await page.locator("#homeLearnCard").textContent(), /学习/);

  await goToView(page, "library");
  await page.locator("#manageGroupsButton").click();
  await page.locator("#newGroupName").fill("空组");
  await page.locator("#createGroupForm button[type=submit]").click();
  await page.locator('[data-close-dialog="groupsDialog"]').click();
  await goToView(page, "study");
  await groupChoice("#quizGroupPicker", "全部").uncheck();
  await groupChoice("#quizGroupPicker", "四级词汇").uncheck();
  await groupChoice("#quizGroupPicker", "复习清单").uncheck();
  await groupChoice("#quizGroupPicker", "空组").check();
  await page.waitForFunction(() =>
    document.querySelector("#quizPoolCount")?.textContent.includes("0")
  );
  assert.equal(await page.locator("#startQuizButton").isDisabled(), true);
  await groupChoice("#quizGroupPicker", "全部").check();
  await page.waitForFunction(() =>
    !document.querySelector("#quizPoolCount")?.textContent.includes("：0")
  );
  await goToView(page, "library");

  await page.locator("#manageGroupsButton").click();
  const groupDialogHandler = async (dialog) => {
    if (dialog.type() === "prompt") await dialog.accept("复习清单");
    else await dialog.accept();
  };
  page.on("dialog", groupDialogHandler);
  const fourGroupRow = page
    .locator("#groupManageList .group-manage-row")
    .filter({ hasText: "四级词汇" });
  await fourGroupRow.locator("[data-delete-group]").click();
  await page.waitForFunction(
    () => !document.querySelector("#groupManageList")?.textContent.includes("四级词汇")
  );
  page.off("dialog", groupDialogHandler);
  const reviewGroupRow = page
    .locator("#groupManageList .group-manage-row")
    .filter({ hasText: "复习清单" });
  const renameHandler = async (dialog) => dialog.accept("复习组");
  page.once("dialog", renameHandler);
  await reviewGroupRow.locator("[data-rename-group]").click();
  await page.waitForFunction(
    () => document.querySelector("#groupManageList")?.textContent.includes("复习组")
  );
  await page.locator('[data-close-dialog="groupsDialog"]').click();
  assert.equal(await page.locator("#libraryCount").textContent(), "10");
  await page.locator("#libraryGroupFilter").selectOption({ label: "复习组 (2)" });
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 2);
  await page.locator("#libraryGroupFilter").selectOption("all");

  // Automatic sync can be disabled, and a real two-sided edit is resolved without a modal.
  await page.locator("#singleWord").fill("conflictword 初始义");
  await page.locator("#addSingleButton").click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "11");
  const ownerId = cloudUsers.get("owner@example.com").id;
  const conflictRecordKey = `${ownerId}\u001fwords\u001fconflictword`;
  await waitForCondition(
    () => cloudRecords.has(conflictRecordKey) && !cloudRecords.get(conflictRecordKey).deleted_at,
    "Conflict test word was not synced"
  );
  await openAccount(page);
  await page.locator("#autoSyncToggle").uncheck();
  await page.locator('[data-close-dialog="accountDialog"]').click();
  await goToView(page, "library");
  const conflictRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^conflictword$/i }) });
  await conflictRow.locator('[data-action="edit"]').click();
  await page.locator("#editMeanings").fill("本机义");
  await page.locator("#saveWordEditButton").click();
  await page.waitForFunction(() => !document.querySelector("#editWordDialog")?.open);
  await page.waitForFunction(
    () => document.querySelector("#serviceStateText")?.textContent === "已保存到本地"
  );
  const remoteConflict = cloudRecords.get(conflictRecordKey);
  remoteConflict.payload = { ...remoteConflict.payload, meanings: ["云端义"] };
  remoteConflict.updated_at = Date.now() + 5000;
  await openAccount(page);
  const syncScrollBefore = await page.evaluate(() => window.scrollY);
  await page.locator("#syncNowButton").click();
  await page.locator('[data-close-dialog="accountDialog"]').click();
  await page.locator("#syncConflictBanner").waitFor({ state: "visible" });
  assert.ok(
    Math.abs((await page.evaluate(() => window.scrollY)) - syncScrollBefore) <= 2
  );
  await page.locator("#conflictMerge").click();
  await page.locator("#syncConflictBanner").waitFor({ state: "hidden" });
  await goToView(page, "library");
  await page.locator("#librarySearch").fill("conflictword");
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  const mergedMeaning = await page.locator("#wordTableBody").textContent();
  assert.match(mergedMeaning, /本机义/);
  assert.match(mergedMeaning, /云端义/);
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^conflictword$/i }) })
    .locator('[data-action="delete"]')
    .click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");
  await page.locator("#librarySearch").fill("");
  await openAccount(page);
  await page.locator("#autoSyncToggle").check();
  await page.locator('[data-close-dialog="accountDialog"]').click();

  // Memory mode reveals meaning only after self-recall and schedules the next review.
  await goToView(page, "memorize");
  await page.waitForFunction(() =>
    document.querySelector("#memorizeStatus")?.textContent.includes("我的本地词库 · 10")
  );
  assert.equal(await page.locator("#memorizeDueCount").textContent(), "0");
  assert.equal(await page.locator("#memorizeNewCount").textContent(), "10");
  assert.equal(await page.locator("#memorizeLearnedCount").textContent(), "0");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    ),
    0
  );
  if (!(await page.locator("#memoryCard").isVisible())) {
    await page.locator("#startMemorizeButton").click();
  }
  await page.locator("#memoryCard").waitFor({ state: "visible" });
  assert.equal(await page.locator("#memoryDetails").isVisible(), false);
  const memoryWord = await page.locator("#memoryWord").textContent();
  assert.ok(memoryWord);
  const memorySpokenBefore = await page.evaluate(() => window.__spoken.length);
  await page.locator("#speakMemoryWordButton").click();
  assert.ok((await page.evaluate(() => window.__spoken.length)) > memorySpokenBefore);
  for (let index = 0; index < 10; index += 1) {
    await page.locator("#revealMeaningButton").click();
    await page.locator("#memoryDetails").waitFor({ state: "visible" });
    if (index === 0 && process.env.CAPTURE_MEMORY) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(450);
      await page.screenshot({
        path: "test-results/memory-mobile.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 1360, height: 900 });
    }
    const rating = index === 9 ? 0 : index === 8 ? 1 : 2;
    await page.locator(`[data-memory-rating="${rating}"]`).click();
    if (index < 9) {
      await page.waitForFunction(
        () => document.querySelector("#memoryDetails")?.hidden === true
      );
    }
  }
  await page.locator("#memoryResult").waitFor({ state: "visible" });
  assert.equal(await page.locator("#memoryResultTotal").textContent(), "10");
  assert.equal(await page.locator("#memoryResultAgain").textContent(), "1");
  assert.equal(await page.locator("#memoryResultHard").textContent(), "1");
  assert.equal(await page.locator("#memoryResultGood").textContent(), "8");
  await page.locator("#memorizeWordbook").selectOption("ielts");
  await page.waitForFunction(() =>
    document.querySelector("#memorizeStatus")?.textContent.includes("雅思热门词汇 · 7298")
  );
  await page.locator("#startMemorizeButton").click();
  await page.locator("#memoryCard").waitFor({ state: "visible" });
  assert.ok(await page.locator("#memoryWord").textContent());
  await page.locator("#endMemorizeButton").click();
  await page.locator("#memoryEmpty").waitFor({ state: "visible" });
  await goToView(page, "library");

  // Manual definitions take source priority and support multiple senses.
  const appleRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^apple$/i }) });
  await appleRow.locator('[data-action="edit"]').click();
  await page.locator("#editMeanings").fill("香蕉");
  await page.locator("#saveWordEditButton").click();
  await page.waitForFunction(() => !document.querySelector("#editWordDialog")?.open);
  const wrongAppleRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^apple$/i }) });
  await wrongAppleRow.locator('[data-action="validate"]').click();
  await page.waitForFunction(() => document.querySelector("#editWordDialog")?.open === true);
  assert.match(await page.locator("#editMeanings").inputValue(), /苹果/);
  await page.locator("#editMeanings").fill("苹果；苹果公司");
  await page.locator("#saveWordEditButton").click();
  await page.waitForFunction(() => !document.querySelector("#editWordDialog")?.open);
  const updatedAppleRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^apple$/i }) });
  await updatedAppleRow.locator(".source-badge").waitFor();
  assert.match(await updatedAppleRow.locator(".source-badge").textContent(), /用户修改/);

  await page.locator("#librarySearch").fill("环境");
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.match(await page.locator("#wordTableBody").textContent(), /environment/);
  await page.locator("#librarySearch").fill("");

  await goToView(page, "study");

  // Four-choice learning is the default path, keeps the same question after
  // reload, exposes four options, and applies answer/pronunciation details.
  await page.locator("#quizMode").selectOption("choice");
  await page.locator("#quizCount").selectOption("10");
  if (await page.locator("#roundResult").isVisible().catch(() => false)) {
    await page.locator("#restartRoundButton").click();
  } else {
    await page.locator("#startQuizButton").click();
  }
  await page.locator("#quizCard").waitFor({ state: "visible" });
  assert.equal(await page.locator("#answerChoices .answer-choice").count(), 4);
  const choicePromptBefore = await page.locator("#questionPrompt").innerText();
  const choiceLabelsBefore = await page
    .locator("#answerChoices .answer-choice-label")
    .allTextContents();
  if (await page.locator("#quizSpeedControls").isVisible()) {
    await page.locator('[data-quiz-rate="0.6"]').click();
    assert.equal(await page.locator("#quizSpeechRate").inputValue(), "0.6");
  }
  await page.reload({ waitUntil: "networkidle" });
  await goToView(page, "home");
  await page.locator("#homeLearnCard").click();
  await page.locator("#quizCard").waitFor({ state: "visible" });
  assert.equal(await page.locator("#questionPrompt").innerText(), choicePromptBefore);
  assert.deepEqual(
    await page.locator("#answerChoices .answer-choice-label").allTextContents(),
    choiceLabelsBefore
  );
  const choiceKicker = await page.locator("#questionKicker").innerText();
  let choiceWord;
  if (choiceKicker.includes("听读音")) {
    await page.waitForFunction(() => window.__spoken.length > 0);
    choiceWord = await page.evaluate(() => window.__spoken.at(-1).text.toLowerCase());
  } else if (choiceKicker.includes("看中文")) {
    const normalized = choicePromptBefore.replace(/^[a-z.]+\n/i, "").trim();
    choiceWord = Object.keys(WORDS).find(
      (candidate) => WORDS[candidate].meanings.join("；") === normalized
    );
  } else {
    choiceWord = choicePromptBefore.split("\n").at(-1).trim().toLowerCase();
  }
  assert.ok(WORDS[choiceWord], `Unknown choice answer: ${choiceWord}`);
  const restoredLabels = await page
    .locator("#answerChoices .answer-choice-label")
    .allTextContents();
  const chooseEnglishOption =
    choiceKicker.includes("选拼写") || choiceKicker.includes("选英文");
  const choiceAnswer = chooseEnglishOption
    ? choiceWord
    : WORDS[choiceWord].meanings.join("；");
  const choiceIndex = chooseEnglishOption
    ? restoredLabels.findIndex((label) => label.toLowerCase() === choiceAnswer)
    : restoredLabels.indexOf(choiceAnswer);
  assert.ok(choiceIndex >= 0, `Missing correct option: ${choiceAnswer}`);
  await page.locator("#answerChoices .answer-choice").nth(choiceIndex).click();
  await page.locator("#answerFeedback").waitFor({ state: "visible" });
  assert.match(await page.locator("#feedbackTitle").textContent(), /正确|选择正确/);
  assert.equal(await page.locator("#feedbackDetails").isVisible(), true);
  await page.locator("#quizUndoButton").click();
  await page.locator("#answerFeedback").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#answerChoices .answer-choice").count(), 4);
  await page.locator("#answerChoices .answer-choice").nth(choiceIndex).click();
  await page.locator("#answerFeedback").waitFor({ state: "visible" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#endRoundButton").click();
  await page.locator("#roundResult").waitFor({ state: "visible" });
  await page.locator("#startBatchTestButton").waitFor({ state: "visible" });
  await page.locator("#startBatchTestButton").click();
  await page.locator("#quizCard").waitFor({ state: "visible" });
  await page.locator("#answerChoices .answer-choice").first().click();
  await page.locator("#answerFeedback").waitFor({ state: "visible" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#endRoundButton").click();
  await page.locator("#roundResult").waitFor({ state: "visible" });
  assert.match(await page.locator("#restartRoundButton").textContent(), /开始下一组/);

  async function ensureStudyView() {
    if (!(await page.locator("#view-study").isVisible())) {
      await goToView(page, "study");
    }
  }

  async function answerRound(mode, { failApple = false, expectWrongReview = false } = {}) {
    await ensureStudyView();
    await page.locator("#quizMode").selectOption(mode);
    await page.locator("#quizCount").selectOption("20");
    if (!expectWrongReview) {
      const resultVisible = await page.locator("#roundResult").isVisible();
      if (resultVisible) await page.locator("#restartRoundButton").click();
      else await page.locator("#startQuizButton").click();
    }
    const seen = new Set();
    let answered = 0;
    const progressText = await page.locator("#quizProgressLabel").textContent();
    const expectedTotal = Number(progressText.match(/\/\s*(\d+)\s*题/)?.[1] || 10);
    let observedSpoken = await page.evaluate(() => window.__spoken.length);
    while (await page.locator("#quizCard").isVisible()) {
      const type = mode;
      let word;
      if (type === "en-zh") {
        const text = await page.locator("#questionPrompt").innerText();
        word = text.split("\n").at(-1).trim();
      } else if (type === "audio") {
        await page.waitForFunction(
          (previous) => window.__spoken.length > previous,
          observedSpoken,
          { timeout: 5000 }
        );
        word = await page.evaluate(() => window.__spoken.at(-1).text);
        observedSpoken = await page.evaluate(() => window.__spoken.length);
      } else {
        const chinese = await page.locator("#questionPrompt").innerText();
        const normalized = chinese.replace(/^[a-z.]+\n/i, "").trim();
        word = Object.keys(WORDS).find(
          (candidate) => WORDS[candidate].meanings.join("；") === normalized
        );
        assert.ok(word, `No mapping for prompt: ${normalized}`);
      }
      const key = word.toLowerCase();
      assert.equal(seen.has(key), false, `Question repeated in one round: ${key}`);
      seen.add(key);

      if (type === "audio" && answered === 0) {
        await page.locator('[data-quiz-rate="0.6"]').click();
        assert.equal(await page.locator("#quizSpeechRate").inputValue(), "0.6");
        const before = await page.evaluate(() => window.__spoken.length);
        await page.locator("#playAudioButton").click();
        await page.locator("#replayAudioButton").click();
        const after = await page.evaluate(() => window.__spoken.length);
        assert.equal(after, before + 2);
        observedSpoken = after;
        assert.ok((await page.evaluate(() => window.__speechCancelCount)) >= 2);
      }
      if (type === "zh-en" && answered === 0) {
        const promptBefore = await page.locator("#questionPrompt").innerText();
        await page.locator("#quizBackHomeButton").click();
        assert.equal(await page.locator("#view-home").isVisible(), true);
        await page.locator("#homeLearnCard").click();
        await page.locator("#view-quiz").waitFor({ state: "visible" });
        assert.equal(await page.locator("#questionPrompt").innerText(), promptBefore);
      }
      if (type === "zh-en" && answered === 0) {
        const before = await page.evaluate(() => window.__spoken.length);
        await page.locator("#playAudioButton").click();
        await page.locator("#replayAudioButton").click();
        const after = await page.evaluate(() => window.__spoken.length);
        assert.equal(after, before + 2);
      }

      let answer;
      if (type === "en-zh") {
        if (failApple && answered === 0) answer = "故意错误";
        else if (key === "apple") answer = "苹果公司";
        else if (key === "beautiful") answer = "漂亮";
        else answer = WORDS[key].meanings[0];
      } else {
        answer = key === "don't" ? "DON'T" : word;
      }

      assert.equal(await page.locator("#answerFeedback").isVisible(), false);
      await page.locator("#answerInput").fill(answer);
      const spokenBefore = await page.evaluate(() => window.__spoken.length);
      await page.locator("#submitAnswerButton").click();
      await page.locator("#answerFeedback").waitFor({ state: "visible" });
      if (failApple && answered === 0) {
        assert.match(await page.locator("#feedbackTitle").textContent(), /错误/);
      } else {
        assert.match(await page.locator("#feedbackTitle").textContent(), /正确/);
        if (key === "beautiful" && type === "en-zh") {
          assert.match(await page.locator("#feedbackTitle").textContent(), /近义表达/);
        }
        const spokenAfter = await page.evaluate(() => window.__spoken.length);
        assert.ok(spokenAfter > spokenBefore, "A correct answer should play the word");
        if (type === "audio") observedSpoken = spokenAfter;
      }
      answered += 1;
      await page.locator("#nextQuestionButton").click();
      if (answered < expectedTotal) {
        await page.waitForFunction(() => document.querySelector("#answerFeedback")?.hidden === true);
      } else {
        await page.locator("#roundResult").waitFor({ state: "visible" });
      }
    }
    assert.equal(answered, expectedTotal);
    await page.locator("#roundResult").waitFor({ state: "visible" });
    assert.equal(await page.locator("#resultTotal").textContent(), String(expectedTotal));
  }

  // Mode 1: Chinese prompt -> English spelling. All ten words, no repetition.
  await answerRound("zh-en");
  assert.equal(
    Number(await page.locator("#resultCorrect").textContent()) +
      Number(await page.locator("#resultWrong").textContent()),
    Number(await page.locator("#resultTotal").textContent())
  );

  // Review is a separate recall flow: answers stay hidden until the user
  // records whether they recognized, felt unsure or forgot the word.
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("vocab-trail-db");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const words = await new Promise((resolve, reject) => {
      const request = db.transaction("words", "readonly").objectStore("words").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("words", "readwrite");
      const store = transaction.objectStore("words");
      for (const word of words) {
        store.put({ ...word, nextReviewAt: Date.now() - 1000 });
      }
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
  await page.reload({ waitUntil: "networkidle" });
  await goToView(page, "study");
  await page.locator('[data-study-phase="review"]').click();
  await page.waitForFunction(() => !document.querySelector("#startQuizButton")?.disabled);
  await page.locator("#startQuizButton").click();
  await page.locator("#quizCard").waitFor({ state: "visible" });
  assert.equal(await page.locator("#reviewRatingControls").isVisible(), true);
  assert.equal(await page.locator("#answerInput").isVisible(), false);
  await page.locator('[data-review-rating="2"]').click();
  await page.locator("#answerFeedback").waitFor({ state: "visible" });
  assert.match(await page.locator("#feedbackTitle").textContent(), /认识/);
  assert.equal(await page.locator("#feedbackDetails").isVisible(), true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#endRoundButton").click();
  await page.locator("#roundResult").waitFor({ state: "visible" });

  // Star and familiar marks filter the library and remove familiar words from quizzes.
  await goToView(page, "library");
  const starApple = page.locator(
    '#wordTableBody [data-mark-action="starred"][data-mark-key="apple"]'
  );
  await starApple.click();
  await page.locator('[data-library-filter="starred"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.match(await page.locator("#wordTableBody").textContent(), /apple/i);
  await page.locator('[data-library-filter="all"]').click();
  const familiarEnvironment = page.locator(
    '#wordTableBody [data-mark-action="familiar"][data-mark-key="environment"]'
  );
  await familiarEnvironment.click();
  await page.locator('[data-library-filter="familiar"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#wordTableBody tr").length === 1);
  assert.match(await page.locator("#wordTableBody").textContent(), /environment/i);
  await goToView(page, "study");
  await page.locator("#quizWordbook").selectOption("local");
  await page.waitForFunction(() =>
    !document.querySelector("#quizPoolCount")?.textContent.includes("：0")
  );
  await goToView(page, "library");
  await page.locator('[data-library-filter="all"]').click();

  // A second device logs into the same account and receives words, history and settings.
  await openAccount(page);
  await page.locator("#syncNowButton").click();
  await page.waitForFunction(
    () => document.querySelector("#serviceStateText")?.textContent === "已同步"
  );
  await page.locator('[data-close-dialog="accountDialog"]').click();
  const collections = new Set(
    [...cloudRecords.values()]
      .filter((record) => record.user_id === cloudUsers.get("owner@example.com").id)
      .map((record) => record.collection)
  );
  assert.equal(collections.has("words"), true);
  assert.equal(collections.has("sessions"), true);
  assert.equal(collections.has("settings"), true);
  assert.equal(
    [...cloudRecords.values()].some(
      (record) =>
        record.user_id === cloudUsers.get("owner@example.com").id &&
        record.collection === "settings" &&
        record.record_key === "learningProgress:local"
    ),
    true
  );
  const syncedGroups = [...cloudRecords.values()].find(
    (record) =>
      record.user_id === cloudUsers.get("owner@example.com").id &&
      record.collection === "settings" &&
      record.record_key === "libraryGroups"
  );
  assert.ok(syncedGroups.payload.some((group) => group.name === "复习组"));
  const syncedEnvironment = [...cloudRecords.values()].find(
    (record) =>
      record.user_id === cloudUsers.get("owner@example.com").id &&
      record.collection === "words" &&
      record.record_key === "environment"
  );
  assert.equal(syncedEnvironment.payload.groupIds.length, 1);
  assert.equal(
    [...cloudRecords.values()].some(
      (record) =>
        record.user_id === cloudUsers.get("owner@example.com").id &&
        record.collection === "settings" &&
        record.record_key === "wordMarks:local"
    ),
    true
  );
  const syncedApple = [...cloudRecords.values()].find(
    (record) =>
      record.user_id === cloudUsers.get("owner@example.com").id &&
      record.collection === "words" &&
      record.record_key === "apple"
  );
  assert.equal(syncedApple.payload.wrongCount, 0);
  assert.ok(syncedApple.payload.correctCount >= 1);

  const secondContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await secondContext.addInitScript(({ injectedCloudUrl }) => {
    window.VOCAB_CLOUD_CONFIG = {
      supabaseUrl: injectedCloudUrl,
      supabaseAnonKey: "browser-test-anon-key",
    };
  }, { injectedCloudUrl: cloudUrl });
  await secondContext.route("**/cloud-config.js", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      body: `globalThis.VOCAB_CLOUD_CONFIG = ${JSON.stringify({
        supabaseUrl: cloudUrl,
        supabaseAnonKey: "browser-test-anon-key",
      })};`,
    });
  });
  const secondPage = await secondContext.newPage();
  await secondPage.goto(baseUrl, { waitUntil: "networkidle" });
  await openAccount(secondPage);
  await secondPage.locator("#loginEmail").fill("owner@example.com");
  await secondPage.locator("#loginPassword").fill("owner-password-123");
  await secondPage.locator("#loginButton").click();
  await secondPage.waitForFunction(
    () => document.querySelector("#libraryCount")?.textContent === "10"
  );
  await secondPage.waitForFunction(() =>
    document.querySelector("#checkinStreak")?.textContent.includes("连续 1 天")
  );
  await secondPage.waitForFunction(() => document.querySelector("#aiToggle")?.checked === true);
  await secondPage.locator('[data-close-dialog="accountDialog"]').click();
  await goToView(secondPage, "home");
  await secondPage.evaluate(() => window.scrollTo(0, 0));
  if (process.env.CAPTURE_MEMORY) {
    await secondPage.waitForTimeout(420);
    await secondPage.screenshot({
      path: path.join(rootDir, "test-results", "home-mobile.png"),
      fullPage: true,
    });
  }
  await goToView(secondPage, "library");
  assert.match(
    await secondPage.locator("#libraryGroupFilter").textContent(),
    /复习组/
  );
  await secondPage.locator("#manageGroupsButton").click();
  await secondPage.locator("#newGroupName").fill("手机组");
  await secondPage.locator("#createGroupForm button[type=submit]").click();
  await secondPage.locator('[data-close-dialog="groupsDialog"]').click();
  await secondPage.locator('[data-select-word="apple"]').check();
  await secondPage.locator("#bulkGroupSelect").selectOption({ label: "手机组" });
  await secondPage.locator("#bulkAddGroupButton").click();
  await secondPage.locator("#libraryGroupFilter").selectOption({ label: "手机组 (1)" });
  await secondPage.waitForFunction(
    () => document.querySelectorAll("#wordTableBody tr").length === 1
  );
  await goToView(secondPage, "study");
  await secondPage.locator("#quizWordbook").selectOption("local");
  const mobileGroupChoice = (name) =>
    secondPage
      .locator(`#quizGroupPicker .group-choice`)
      .filter({ hasText: name })
      .locator('input[type="checkbox"]');
  await mobileGroupChoice("全部").uncheck();
  await mobileGroupChoice("手机组").check();
  await secondPage.waitForFunction(
    () => document.querySelector("#quizPoolCount")?.textContent.includes("1")
  );
  await secondPage.locator("#startQuizButton").click();
  await secondPage.locator("#quizCard").waitFor({ state: "visible" });
  secondPage.once("dialog", (dialog) => dialog.accept());
  await secondPage.locator("#endRoundButton").click();
  await secondPage.locator("#quizEmptyState").waitFor({ state: "visible" });
  await goToView(secondPage, "library");
  await secondPage.locator("#libraryGroupFilter").selectOption("all");
  await secondPage.locator('[data-library-filter="familiar"]').click();
  await secondPage.waitForFunction(
    () => document.querySelectorAll("#wordTableBody tr").length === 1
  );
  assert.match(await secondPage.locator("#wordTableBody").textContent(), /environment/i);
  await goToView(secondPage, "stats");
  await secondPage.waitForTimeout(1500);
  const syncedSessionCount = await secondPage
    .locator("#sessionList .session-item")
    .count();
  assert.ok(
    syncedSessionCount > 0,
    `Expected synced learning sessions, received ${syncedSessionCount}`
  );
  assert.match(await secondPage.locator("#sessionList").textContent(), /记背单词/);

  // A different invited account must not receive the first user's cache or cloud rows.
  secondPage.once("dialog", (dialog) => dialog.accept());
  await openAccount(secondPage);
  await secondPage.locator("#logoutButton").click();
  await secondPage.waitForFunction(
    () => document.querySelector("#libraryCount")?.textContent === "0"
  );
  await secondPage.locator("#loginEmail").fill("friend@example.com");
  await secondPage.locator("#loginPassword").fill("friend-password-123");
  await secondPage.locator("#loginButton").click();
  await secondPage.waitForFunction(
    () => document.querySelector("#accountEmail")?.textContent === "friend@example.com"
  );
  await secondPage.waitForFunction(
    () => document.querySelector("#libraryCount")?.textContent === "0"
  );
  await secondContext.close();

  // Offline edits remain local, then upload after reconnecting; deletion uses a tombstone.
  await goToView(page, "library");
  await context.setOffline(true);
  await page.locator("#singleWord").fill("offlineword 离线测试");
  await page.locator("#addSingleButton").click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "11");
  const offlineRecordKey = `${cloudUsers.get("owner@example.com").id}\u001fwords\u001fofflineword`;
  assert.equal(cloudRecords.has(offlineRecordKey), false);
  await context.setOffline(false);
  await waitForCondition(
    () =>
      cloudRecords.has(offlineRecordKey) &&
      !cloudRecords.get(offlineRecordKey).deleted_at,
    "Offline word was not uploaded after reconnecting"
  );
  const offlineRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^offlineword$/i }) });
  page.once("dialog", (dialog) => dialog.accept());
  await offlineRow.locator('[data-action="delete"]').click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");
  await openAccount(page);
  await page.locator("#syncNowButton").click();
  await page.waitForFunction(
    () => document.querySelector("#serviceStateText")?.textContent === "已同步"
  );
  await page.locator('[data-close-dialog="accountDialog"]').click();
  assert.ok(cloudRecords.get(offlineRecordKey)?.deleted_at);

  // Shared wordbooks expose IELTS, DSE, CET-4, CET-6 and trending collections.
  await goToView(page, "shared");
  await page.waitForFunction(
    () => document.querySelectorAll("#sharedBookTabs .shared-book-tab").length === 5
  );
  assert.match(await page.locator("#sharedBookTabs").textContent(), /雅思/);
  assert.match(await page.locator("#sharedBookTabs").textContent(), /DSE/);
  assert.match(await page.locator("#sharedBookTabs").textContent(), /CET-4/);
  assert.match(await page.locator("#sharedBookTabs").textContent(), /CET-6/);
  await page.locator('[data-book-id="cet4"]').click();
  await page.waitForFunction(() =>
    document.querySelector("#sharedCount")?.textContent.includes("3849")
  );
  await page.waitForFunction(() =>
    document.querySelector("#sharedPageInfo")?.textContent.includes("第 1 / 77 页")
  );
  assert.equal(fullWordbookRequests, 0);
  assert.ok(requestedWordbookShards.some((item) => item === "cet4:000"));
  const firstSharedRow = page.locator(".shared-word-row").first();
  const firstSharedWord = await firstSharedRow.locator(".shared-word-name strong").textContent();
  await firstSharedRow.locator('[data-mark-action="starred"]').click();
  await page.locator('[data-shared-filter="starred"]').click();
  await page.waitForFunction(() =>
    document.querySelector("#sharedCount")?.textContent.includes("1 个星标词汇")
  );
  assert.match(
    await page.locator("#sharedWordList").textContent(),
    new RegExp(firstSharedWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
  );
  await page.locator('[data-shared-filter="all"]').click();
  await page.locator("#sharedSearch").fill("abandon");
  await page.waitForFunction(
    () => document.querySelectorAll("#sharedWordList .shared-word-row").length === 1
  );
  const sharedRowText = await page.locator("#sharedWordList .shared-word-row").innerText();
  assert.match(sharedRowText, /近义词/);
  assert.match(sharedRowText, /衍生词/);
  assert.match(sharedRowText, /We had to abandon our car/);
  assert.match(sharedRowText, /我们不得不将车弃在雪地里/);
  await page.locator('[data-shared-key="abandon"]').click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "11");
  await goToView(page, "library");
  const sharedRow = page
    .locator("#wordTableBody tr")
    .filter({ has: page.locator(".word-primary", { hasText: /^abandon$/i }) });
  assert.match(await sharedRow.locator(".source-badge").textContent(), /共同词库/);
  page.once("dialog", (dialog) => dialog.accept());
  await sharedRow.locator('[data-action="delete"]').click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");

  // Shared wordbooks can be used directly as quiz sources without importing thousands of rows.
  await goToView(page, "study");
  await page.locator('[data-study-phase="learn"]').click();
  await page.locator("#quizWordbook").selectOption("cet4");
  await page.locator("#quizMode").selectOption("audio");
  await page.locator("#quizCount").selectOption("10");
  const speechBeforeSharedRound = await page.evaluate(() => window.__spoken.length);
  await page.locator("#startQuizButton").click();
  await page.locator("#quizCard").waitFor({ state: "visible" });
  assert.match(await page.locator("#quizModeLabel").textContent(), /大学英语四级/);
  await page.locator("#playAudioButton").waitFor({ state: "visible" });
  await page.locator("#playAudioButton").click();
  await page.waitForFunction(
    (previous) => window.__spoken.length > previous,
    speechBeforeSharedRound
  );
  const sharedQuizWord = await page.evaluate(() => window.__spoken.at(-1).text);
  await page.locator("#answerInput").fill(sharedQuizWord);
  await page.locator("#submitAnswerButton").click();
  await page.locator("#answerFeedback").waitFor({ state: "visible" });
  assert.match(await page.locator("#feedbackTitle").textContent(), /正确/);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#endRoundButton").click();
  await page.locator("#roundResult").waitFor({ state: "visible" });
  assert.equal(await page.locator("#resultTotal").textContent(), "1");

  // The already loaded shard is reused from IndexedDB after reload; no full book is fetched.
  requestedWordbookShards.length = 0;
  await page.reload({ waitUntil: "networkidle" });
  await goToView(page, "shared");
  await page.locator('[data-book-id="cet4"]').click();
  await page.waitForFunction(() =>
    document.querySelector("#sharedPageInfo")?.textContent.includes("第 1 / 77 页")
  );
  assert.equal(requestedWordbookShards.includes("cet4:000"), false);
  assert.equal(fullWordbookRequests, 0);
  await goToView(page, "study");
  await page.locator("#quizWordbook").selectOption("cet4");
  await page.locator("#quizCount").selectOption("10");
  await page.locator("#startQuizButton").click();
  await page.locator("#quizCard").waitFor({ state: "visible" });
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("#endRoundButton").click();

  // A failed AI request yields a visible, recoverable state instead of crashing.
  await goToView(page, "library");
  await page.route("**/functions/v1/recognize", async (route) => {
    await route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "AI_PROVIDER_ERROR", message: "模拟联网识别失败", retryable: true },
      }),
    });
  });
  await page.locator("#singleWord").fill("networkfailure");
  await page.locator("#recognizeButton").click();
  await page.waitForFunction(
    () => document.querySelector("#recognitionTitle")?.textContent === "识别部分完成",
    { timeout: 15_000 }
  );
  assert.match(await page.locator("#failureList").textContent(), /networkfailure/);
  assert.match(await page.locator("#failureList").textContent(), /模拟联网识别失败/);
  await page.unroute("**/functions/v1/recognize");

  // JSON/CSV export, double-confirmed deletion and JSON restore.
  await goToView(page, "data");
  const jsonDownloadPromise = page.waitForEvent("download");
  await page.locator("#exportJsonButton").click();
  const jsonDownload = await jsonDownloadPromise;
  const jsonPath = await jsonDownload.path();
  const jsonText = await readFile(jsonPath, "utf8");
  assert.equal(jsonText.includes("browser-test-secret-key"), false);
  const jsonPayload = JSON.parse(jsonText);
  assert.equal(jsonPayload.words.length, 10);
  assert.ok(jsonPayload.groups.some((group) => group.name === "复习组"));

  const csvDownloadPromise = page.waitForEvent("download");
  await page.locator("#exportCsvButton").click();
  const csvDownload = await csvDownloadPromise;
  const csvText = await readFile(await csvDownload.path(), "utf8");
  assert.match(csvText, /^\uFEFF?word,meanings,partOfSpeech/);
  assert.match(csvText, /,groups/);

  const dialogHandler = async (dialog) => {
    if (dialog.type() === "prompt") await dialog.accept("删除全部");
    else await dialog.accept();
  };
  page.on("dialog", dialogHandler);
  await page.locator("#deleteEverythingButton").click();
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "0");
  page.off("dialog", dialogHandler);

  await page.locator("#importFileInput").setInputFiles(jsonPath);
  await page.waitForFunction(() =>
    document.querySelector("#importStatus")?.textContent.includes("导入完成")
  );
  await page.waitForFunction(() => document.querySelector("#libraryCount")?.textContent === "10");
  assert.match(await page.locator("#libraryGroupFilter").textContent(), /复习组/);

  await goToView(page, "library");
  await page.waitForTimeout(380);
  await mkdir(path.join(rootDir, "test-results"), { recursive: true });
  await page.screenshot({
    path: path.join(rootDir, "test-results", "desktop-library.png"),
    fullPage: true,
  });

  // Desktop and three common phone widths must remain overflow-free without
  // the fixed navigation overlapping the header.
  let overflow = 0;
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [360, 800],
    [390, 844],
    [430, 932],
  ]) {
    await page.setViewportSize({ width, height });
    await goToView(page, "library");
    await page.waitForTimeout(380);
    const viewportLayout = await page.evaluate(() => {
      const nav = document.querySelector(".main-nav")?.getBoundingClientRect();
      const header = document.querySelector(".site-header")?.getBoundingClientRect();
      return {
        overflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
        navTop: nav?.top ?? 0,
        headerBottom: header?.bottom ?? 0,
        mobile: window.matchMedia("(max-width: 820px)").matches,
      };
    });
    overflow = Math.max(overflow, viewportLayout.overflow);
    assert.ok(
      viewportLayout.overflow <= 1,
      `${width}x${height} horizontal overflow: ${viewportLayout.overflow}px`
    );
    if (width === 360) {
      await page.screenshot({
        path: path.join(rootDir, "test-results", "mobile-360-debug.png"),
        fullPage: false,
      });
    }
    if (viewportLayout.mobile) {
      assert.ok(
        viewportLayout.navTop > viewportLayout.headerBottom,
        `${width}x${height} navigation overlaps header: ${JSON.stringify(viewportLayout)}`
      );
    }
    if (width === 390) {
      await page.screenshot({
        path: path.join(rootDir, "test-results", "mobile-library.png"),
        fullPage: true,
      });
    }
  }
  assert.equal(await page.locator("#recognizeButton").isVisible(), true);

  const apiKeyExposed = consoleErrors.some((error) => error.includes("browser-test-secret-key"));
  assert.equal(apiKeyExposed, false);
  assert.deepEqual(consoleErrors, []);
  console.log(
    JSON.stringify(
      {
        browser: "Edge headless",
        aiCalls,
        uniqueWordsRequested: [...aiCallsByWord.keys()].length,
        appleRequests: aiCallsByWord.get("apple") || 0,
        consoleErrors,
        mobileOverflow: overflow,
        testedViewports: ["1440x900", "1366x768", "360x800", "390x844", "430x932"],
        testedModes: ["choice", "zh-en", "audio", "review-recall"],
        sharedWordbooks: ["IELTS", "DSE", "CET-4", "CET-6", "trending"],
        aiToggleSyncedAcrossDevices: true,
        sharedQuizSource: "CET-4",
      },
      null,
      2
    )
  );
} catch (error) {
  console.error(JSON.stringify({ failure: error.message, consoleErrors }, null, 2));
  throw error;
} finally {
  if (browser) await browser.close();
  if (appServer.exitCode === null) appServer.kill();
  await close(cloudServer);
  await close(aiServer);
}
