import * as db from "./js/db.js";
import { CloudService } from "./js/cloud.js";
import { SpeechService } from "./js/speech.js";
import {
  SHARED_WORDBOOKS,
  SHARED_LIBRARY_SOURCES,
  getSharedWordbook,
} from "./js/shared-wordbooks.js";
import {
  findSharedWord,
  loadAllSharedShards,
  loadRandomSharedShard,
  loadSharedManifest,
  loadSharedShard,
} from "./js/shared-wordbook-loader.js";
import {
  buildRoundQueue,
  chooseQuestionType,
  eligibleQuizWords,
  formatMeanings,
  formatPercent,
  judgeAnswer,
  judgeChineseMeaning,
  maskSourceLabel,
  mergeInputEntries,
  nextLearningProgress,
  normalizeEnglishAnswer,
  normalizeSpaces,
  parseBilingualInput,
  parseBilingualLine,
  parseInputText,
  parseMeaningList,
  safeFileNameDate,
  toWordKey,
  validateEnglishInput,
} from "./js/core.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const DEFAULT_SETTINGS = {
  mode: "mixed",
  count: "10",
  memorizeWordbook: "local",
  memorizeCount: "10",
  voiceURI: "",
  rate: 0.85,
  aiEnabled: false,
  wordbook: "local",
  checkinDates: [],
};

const MODE_LABELS = {
  "zh-en": "中文释义 → 英文拼写",
  audio: "听音拼写",
  "en-zh": "英文 → 中文意思",
  mixed: "混合模式",
};

const QUESTION_LABELS = {
  "zh-en": "看中文，写英文",
  audio: "听读音，写英文",
  "en-zh": "看英文，写中文",
};

const WORDBOOK_LABELS = {
  local: "我的本地词库",
  ielts: "雅思",
  dse: "DSE",
  cet4: "大学英语四级",
  cet6: "大学英语六级",
};

const MEMORY_BOOK_IDS = Object.freeze([
  "local",
  "ielts",
  "dse",
  "cet4",
  "cet6",
  "trending",
]);
const LEARNING_PROGRESS_PREFIX = "learningProgress:";
const WORD_MARKS_PREFIX = "wordMarks:";
const MEMORY_RATING_LABELS = Object.freeze(["不认识", "模糊", "想起来"]);

const DAILY_ART = [
  { file: "golden-dawn.webp", label: "金色云海", position: "center" },
  { file: "alpine-mist.webp", label: "雾岭清晨", position: "center 42%" },
  { file: "rose-summit.webp", label: "暮色山巅", position: "center 45%" },
  { file: "blue-ice.webp", label: "蓝色冰川", position: "center" },
  { file: "green-botany.webp", label: "雨林花影", position: "center 56%" },
  { file: "quiet-glacier.webp", label: "静默冰海", position: "center" },
  { file: "snow-branch.webp", label: "雪枝晴空", position: "center 35%" },
];

const state = {
  words: [],
  wordMap: new Map(),
  sessions: [],
  learningProgress: Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}])),
  wordMarks: Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}])),
  memorizeSession: null,
  lastMemorizeResult: null,
  memorizeLoading: false,
  settings: { ...DEFAULT_SETTINGS },
  library: {
    query: "",
    page: 1,
    pageSize: 20,
    markFilter: "all",
  },
  shared: {
    bookId: "ielts",
    query: "",
    page: 1,
    pageSize: 50,
    loadedBooks: {},
    loadingBookId: "",
    error: "",
    markFilter: "all",
  },
  recognition: null,
  recognizing: false,
  localValidating: false,
  aiConfigured: null,
  healthError: false,
  lastApiError: "",
  aiQuota: null,
  recognitionBatchSize: 8,
  maxInputChars: 80,
  round: null,
  lastResult: null,
  autoSpokenToken: "",
  renderedQuestionToken: "",
  speech: new SpeechService(),
  cloud: new CloudService(),
  pwa: {
    deferredPrompt: null,
    registration: null,
    currentVersion: "",
    refreshing: false,
  },
  initialized: false,
};

const elements = {
  fatalBanner: $("#fatalBanner"),
  serviceState: $("#serviceState"),
  serviceStateText: $("#serviceStateText"),
  accountButton: $("#accountButton"),
  cloudSetupNotice: $("#cloudSetupNotice"),
  cloudSetupText: $("#cloudSetupText"),
  aiNotice: $("#aiNotice"),
  aiToggle: $("#aiToggle"),
  aiAccessHint: $("#aiAccessHint"),
  dailyThemeLabel: $("#dailyThemeLabel"),
  dailyDateLabel: $("#dailyDateLabel"),
  checkinWeek: $("#checkinWeek"),
  checkinStreak: $("#checkinStreak"),
  checkInButton: $("#checkInButton"),
  heroArt: $(".hero-art"),
  appUpdateNotice: $("#appUpdateNotice"),
  updateAppButton: $("#updateAppButton"),
  pwaInstallCard: $("#pwaInstallCard"),
  installPwaButton: $("#installPwaButton"),
  dismissInstallButton: $("#dismissInstallButton"),
  recognizeForm: $("#recognizeForm"),
  singleWord: $("#singleWord"),
  addSingleButton: $("#addSingleButton"),
  localImportButton: $("#localImportButton"),
  bulkWords: $("#bulkWords"),
  recognizeButton: $("#recognizeButton"),
  clearInputButton: $("#clearInputButton"),
  recognitionPanel: $("#recognitionPanel"),
  recognitionTitle: $("#recognitionTitle"),
  recognitionCounter: $("#recognitionCounter"),
  recognitionProgress: $("#recognitionProgress"),
  recognitionMessage: $("#recognitionMessage"),
  failureList: $("#failureList"),
  retryFailedButton: $("#retryFailedButton"),
  libraryCount: $("#libraryCount"),
  librarySearch: $("#librarySearch"),
  libraryFilterBar: $("#libraryFilterBar"),
  wordTableBody: $("#wordTableBody"),
  libraryEmpty: $("#libraryEmpty"),
  pagination: $("#pagination"),
  pageInfo: $("#pageInfo"),
  prevPageButton: $("#prevPageButton"),
  nextPageButton: $("#nextPageButton"),
  deleteAllButton: $("#deleteAllButton"),
  quizMode: $("#quizMode"),
  quizWordbook: $("#quizWordbook"),
  quizWordbookStatus: $("#quizWordbookStatus"),
  quizCount: $("#quizCount"),
  startQuizButton: $("#startQuizButton"),
  quickStartButton: $("#quickStartButton"),
  quizPoolCount: $("#quizPoolCount"),
  memorizeWordbook: $("#memorizeWordbook"),
  memorizeCount: $("#memorizeCount"),
  startMemorizeButton: $("#startMemorizeButton"),
  quickMemorizeButton: $("#quickMemorizeButton"),
  memorizeStatus: $("#memorizeStatus"),
  memorizeDueCount: $("#memorizeDueCount"),
  memorizeNewCount: $("#memorizeNewCount"),
  memorizeLearnedCount: $("#memorizeLearnedCount"),
  memoryEmpty: $("#memoryEmpty"),
  memoryCard: $("#memoryCard"),
  memoryResult: $("#memoryResult"),
  memoryBookLabel: $("#memoryBookLabel"),
  memoryProgressLabel: $("#memoryProgressLabel"),
  memoryProgressBar: $("#memoryProgressBar"),
  memoryWordMeta: $("#memoryWordMeta"),
  memoryWord: $("#memoryWord"),
  speakMemoryWordButton: $("#speakMemoryWordButton"),
  revealMeaningButton: $("#revealMeaningButton"),
  memoryDetails: $("#memoryDetails"),
  memoryMeanings: $("#memoryMeanings"),
  memorySynonyms: $("#memorySynonyms"),
  memoryDerivatives: $("#memoryDerivatives"),
  memoryExample: $("#memoryExample"),
  memoryExampleEn: $("#memoryExampleEn"),
  memoryExampleZh: $("#memoryExampleZh"),
  memoryRatingRow: $(".memory-rating-row"),
  memoryStarButton: $("#memoryStarButton"),
  memoryFamiliarButton: $("#memoryFamiliarButton"),
  memoryResultTotal: $("#memoryResultTotal"),
  memoryResultAgain: $("#memoryResultAgain"),
  memoryResultHard: $("#memoryResultHard"),
  memoryResultGood: $("#memoryResultGood"),
  memoryAgainButton: $("#memoryAgainButton"),
  endMemorizeButton: $("#endMemorizeButton"),
  voiceSelect: $("#voiceSelect"),
  speechRate: $("#speechRate"),
  speechRateValue: $("#speechRateValue"),
  speechSupportLabel: $("#speechSupportLabel"),
  speechWarning: $("#speechWarning"),
  quizEmptyState: $("#quizEmptyState"),
  quizCard: $("#quizCard"),
  roundResult: $("#roundResult"),
  quizModeLabel: $("#quizModeLabel"),
  quizProgressLabel: $("#quizProgressLabel"),
  quizStepProgress: $("#quizStepProgress"),
  questionKicker: $("#questionKicker"),
  questionPrompt: $("#questionPrompt"),
  audioControls: $("#audioControls"),
  playAudioButton: $("#playAudioButton"),
  replayAudioButton: $("#replayAudioButton"),
  answerForm: $("#answerForm"),
  answerInput: $("#answerInput"),
  submitAnswerButton: $("#submitAnswerButton"),
  skipQuestionButton: $("#skipQuestionButton"),
  answerFeedback: $("#answerFeedback"),
  answerHint: $("#answerHint"),
  feedbackIcon: $("#feedbackIcon"),
  feedbackTitle: $("#feedbackTitle"),
  feedbackAnswer: $("#feedbackAnswer"),
  nextQuestionButton: $("#nextQuestionButton"),
  endRoundButton: $("#endRoundButton"),
  resultAccuracy: $("#resultAccuracy"),
  resultTotal: $("#resultTotal"),
  resultCorrect: $("#resultCorrect"),
  resultWrong: $("#resultWrong"),
  resultWrongList: $("#resultWrongList"),
  restartRoundButton: $("#restartRoundButton"),
  reviewWrongButton: $("#reviewWrongButton"),
  sessionList: $("#sessionList"),
  sessionEmpty: $("#sessionEmpty"),
  difficultList: $("#difficultList"),
  difficultEmpty: $("#difficultEmpty"),
  exportJsonButton: $("#exportJsonButton"),
  exportCsvButton: $("#exportCsvButton"),
  importFileInput: $("#importFileInput"),
  importStatus: $("#importStatus"),
  deleteEverythingButton: $("#deleteEverythingButton"),
  editWordDialog: $("#editWordDialog"),
  editWordForm: $("#editWordForm"),
  editWordKey: $("#editWordKey"),
  editWordEnglish: $("#editWordEnglish"),
  editMeanings: $("#editMeanings"),
  editPartOfSpeech: $("#editPartOfSpeech"),
  saveWordEditButton: $("#saveWordEditButton"),
  toastRegion: $("#toastRegion"),
  accountDialog: $("#accountDialog"),
  loginPane: $("#loginPane"),
  accountPane: $("#accountPane"),
  loginForm: $("#loginForm"),
  loginEmail: $("#loginEmail"),
  loginPassword: $("#loginPassword"),
  loginError: $("#loginError"),
  loginButton: $("#loginButton"),
  accountEmail: $("#accountEmail"),
  accountAvatar: $("#accountAvatar"),
  accountSyncState: $("#accountSyncState"),
  accountSyncDetail: $("#accountSyncDetail"),
  syncNowButton: $("#syncNowButton"),
  changePasswordForm: $("#changePasswordForm"),
  newPassword: $("#newPassword"),
  changePasswordButton: $("#changePasswordButton"),
  logoutButton: $("#logoutButton"),
  sharedBookTabs: $("#sharedBookTabs"),
  sharedSearch: $("#sharedSearch"),
  sharedFilterBar: $("#sharedFilterBar"),
  sharedImportAllButton: $("#sharedImportAllButton"),
  sharedBookTitle: $("#sharedBookTitle"),
  sharedBookShortTitle: $("#sharedBookShortTitle"),
  sharedBookDescription: $("#sharedBookDescription"),
  sharedBookSource: $("#sharedBookSource"),
  sharedSourceList: $("#sharedSourceList"),
  sharedCount: $("#sharedCount"),
  sharedWordList: $("#sharedWordList"),
  sharedPrevPageButton: $("#sharedPrevPageButton"),
  sharedNextPageButton: $("#sharedNextPageButton"),
  sharedPageInfo: $("#sharedPageInfo"),
};

class ApiError extends Error {
  constructor(message, { code = "REQUEST_FAILED", status = 0, retryable = true } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}

function clearElement(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toast(message, type = "info", duration = 3600) {
  while (elements.toastRegion.children.length >= 3) {
    elements.toastRegion.firstElementChild.remove();
  }
  const node = element("div", `toast${type === "error" ? " is-error" : ""}`, message);
  elements.toastRegion.append(node);
  setTimeout(() => node.remove(), duration);
}

function formatDate(timestamp, withTime = true) {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function renderDailyExperience() {
  const today = new Date();
  const epochDay = Math.floor(
    Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) / 86_400_000
  );
  const art = DAILY_ART[((epochDay % DAILY_ART.length) + DAILY_ART.length) % DAILY_ART.length];
  elements.heroArt.src = new URL(`art/daily/${art.file}`, document.baseURI).href;
  elements.heroArt.style.objectPosition = art.position;
  elements.dailyThemeLabel.textContent = `今日风景 · ${art.label}`;
  elements.dailyDateLabel.textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(today);
  document.body.dataset.dailyArt = art.file.replace(".webp", "");
}

function checkinStreak(dates) {
  const checked = new Set(dates);
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  if (!checked.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (checked.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function renderCheckin() {
  const checked = new Set(state.settings.checkinDates || []);
  const todayKey = localDateKey();
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - mondayOffset);
  clearElement(elements.checkinWeek);
  const weekdayLabels = ["一", "二", "三", "四", "五", "六", "日"];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const key = localDateKey(date);
    const day = element("div", "checkin-day");
    day.classList.toggle("is-checked", checked.has(key));
    day.classList.toggle("is-today", key === todayKey);
    if (key > todayKey) day.classList.add("is-future");
    day.append(
      element("span", "", weekdayLabels[index]),
      element("strong", "", String(date.getDate()))
    );
    elements.checkinWeek.append(day);
  }
  const streak = checkinStreak(state.settings.checkinDates || []);
  elements.checkinStreak.textContent = `连续 ${streak} 天`;
  const checkedToday = checked.has(todayKey);
  elements.checkInButton.disabled = checkedToday;
  elements.checkInButton.textContent = checkedToday ? "今日已打卡" : "今日打卡";
}

async function recordCheckin({ automatic = false } = {}) {
  const key = localDateKey();
  if ((state.settings.checkinDates || []).includes(key)) return false;
  state.settings.checkinDates = [...(state.settings.checkinDates || []), key]
    .sort()
    .slice(-730);
  await saveSettings();
  renderCheckin();
  const streak = checkinStreak(state.settings.checkinDates);
  if ([3, 7, 14, 30, 60, 100, 365].includes(streak)) {
    toast(`连续打卡 ${streak} 天，保持这份节奏。`);
  } else {
    toast(automatic ? "完成一轮，今日打卡成功。" : "今日打卡成功。");
  }
  return true;
}

function isStandaloneApp() {
  return (
    globalThis.matchMedia?.("(display-mode: standalone)")?.matches ||
    globalThis.navigator.standalone === true
  );
}

function hideInstallCard() {
  elements.pwaInstallCard.hidden = true;
}

function showInstallCard() {
  if (isStandaloneApp()) return;
  if (!globalThis.matchMedia?.("(max-width: 820px)")?.matches) return;
  try {
    if (localStorage.getItem("vocab-install-dismissed") === "1") return;
  } catch {
    // Continue without persistence if storage is blocked.
  }
  elements.pwaInstallCard.hidden = false;
}

function showUpdateNotice() {
  elements.appUpdateNotice.hidden = false;
}

async function checkAppVersion({ showNotice = true } = {}) {
  try {
    const response = await fetch(new URL("version.json", document.baseURI), {
      cache: "no-store",
    });
    if (!response.ok) return;
    const data = await response.json();
    if (!data?.version) return;
    state.pwa.currentVersion = String(data.version);
    const previous = localStorage.getItem("vocab-app-version");
    if (showNotice && previous && previous !== state.pwa.currentVersion) {
      showUpdateNotice();
    } else if (!previous) {
      localStorage.setItem("vocab-app-version", state.pwa.currentVersion);
    }
  } catch {
    // Offline or version check blocked: the current cached shell remains usable.
  }
}

async function applyAppUpdate() {
  elements.updateAppButton.disabled = true;
  elements.updateAppButton.textContent = "正在更新…";
  try {
    localStorage.setItem("vocab-app-version", state.pwa.currentVersion);
  } catch {
    // Continue with reload even if localStorage is unavailable.
  }
  const waiting = state.pwa.registration?.waiting;
  if (waiting) {
    state.pwa.refreshing = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
  } else {
    await clearAppShellCache();
    window.location.reload();
  }
}

async function clearAppShellCache() {
  const controller = navigator.serviceWorker?.controller;
  if (!controller) return;
  await new Promise((resolve) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(resolve, 1200);
    channel.port1.onmessage = () => {
      clearTimeout(timeout);
      resolve();
    };
    controller.postMessage({ type: "CLEAR_APP_CACHE" }, [channel.port2]);
  });
}

async function installPwa() {
  if (state.pwa.deferredPrompt) {
    state.pwa.deferredPrompt.prompt();
    await state.pwa.deferredPrompt.userChoice;
    state.pwa.deferredPrompt = null;
    hideInstallCard();
    return;
  }
  if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
    window.alert("Safari 安装方法：点击底部分享按钮，然后选择“添加到主屏幕”。");
    return;
  }
  toast("请打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。", "info", 5200);
}

async function initializePWA() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.pwa.deferredPrompt = event;
    showInstallCard();
  });
  window.addEventListener("appinstalled", () => {
    state.pwa.deferredPrompt = null;
    hideInstallCard();
    toast("词迹已安装到桌面。");
  });
  setTimeout(showInstallCard, 2500);

  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(
      new URL("sw.js", document.baseURI),
      { scope: new URL("./", document.baseURI).pathname }
    );
    state.pwa.registration = registration;
    if (registration.waiting && navigator.serviceWorker.controller) showUpdateNotice();
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          showUpdateNotice();
        }
      });
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (state.pwa.refreshing) window.location.reload();
    });
    await registration.update().catch(() => {});
    await checkAppVersion();
    setInterval(() => checkAppVersion().catch(() => {}), 30 * 60 * 1000);
  } catch {
    // PWA support is an enhancement; the online application still works.
  }
}

function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function setFatal(message) {
  elements.fatalBanner.textContent = message;
  elements.fatalBanner.hidden = false;
}

function rebuildWordMap() {
  state.wordMap = new Map(state.words.map((word) => [word.key, word]));
}

function normalizeLearningMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    if (!key || !item || typeof item !== "object") continue;
    const stage = Math.min(7, Math.max(0, Number.parseInt(item.stage, 10) || 0));
    const dueAt = Number(item.dueAt);
    if (!Number.isFinite(dueAt)) continue;
    output[key] = {
      stage,
      intervalDays: Math.max(0, Number(item.intervalDays) || 0),
      dueAt,
      lastReviewedAt: Number(item.lastReviewedAt) || null,
      updatedAt: Number(item.updatedAt) || dueAt,
      reviews: Math.max(0, Number(item.reviews) || 0),
      lapses: Math.max(0, Number(item.lapses) || 0),
      lastRating: Math.min(2, Math.max(0, Number(item.lastRating) || 0)),
      mastered: stage >= 5 || item.mastered === true,
    };
  }
  return output;
}

function normalizeWordMarks(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    if (!key || !item || typeof item !== "object") continue;
    const starred = item.starred === true;
    const familiar = item.familiar === true;
    if (!starred && !familiar) continue;
    output[key] = {
      starred,
      familiar,
      updatedAt: Number(item.updatedAt) || Date.now(),
    };
  }
  return output;
}

async function loadLearningProgress() {
  const values = await Promise.all(
    MEMORY_BOOK_IDS.map((id) => db.getSetting(`${LEARNING_PROGRESS_PREFIX}${id}`, {}))
  );
  state.learningProgress = Object.fromEntries(
    MEMORY_BOOK_IDS.map((id, index) => [id, normalizeLearningMap(values[index])])
  );
}

async function loadWordMarks() {
  const values = await Promise.all(
    MEMORY_BOOK_IDS.map((id) => db.getSetting(`${WORD_MARKS_PREFIX}${id}`, {}))
  );
  state.wordMarks = Object.fromEntries(
    MEMORY_BOOK_IDS.map((id, index) => [id, normalizeWordMarks(values[index])])
  );
}

async function loadAllData() {
  const [words, sessions, savedSettings] = await Promise.all([
    db.getAllWords(),
    db.getAllSessions(20),
    db.getSetting("userSettings", DEFAULT_SETTINGS),
  ]);
  await loadLearningProgress();
  await loadWordMarks();
  state.words = words;
  state.sessions = sessions;
  state.settings = {
    ...DEFAULT_SETTINGS,
    ...(savedSettings && typeof savedSettings === "object" ? savedSettings : {}),
  };
  if (!Object.hasOwn(MODE_LABELS, state.settings.mode)) state.settings.mode = "mixed";
  if (!["10", "20", "30", "all"].includes(String(state.settings.count))) {
    state.settings.count = "10";
  }
  if (!["10", "20", "30"].includes(String(state.settings.memorizeCount))) {
    state.settings.memorizeCount = "10";
  }
  if (!MEMORY_BOOK_IDS.includes(state.settings.memorizeWordbook)) {
    state.settings.memorizeWordbook = "local";
  }
  if (
    !["local", ...SHARED_WORDBOOKS.filter((book) => book.id !== "trending").map((book) => book.id)]
      .includes(state.settings.wordbook)
  ) {
    state.settings.wordbook = "local";
  }
  state.settings.rate = Math.min(1.5, Math.max(0.5, Number(state.settings.rate) || 0.85));
  state.settings.aiEnabled = state.settings.aiEnabled === true;
  state.settings.checkinDates = Array.isArray(state.settings.checkinDates)
    ? [...new Set(
        state.settings.checkinDates.filter((value) =>
          /^\d{4}-\d{2}-\d{2}$/.test(String(value))
        )
      )].sort().slice(-730)
    : [];
  rebuildWordMap();
}

async function refreshWordsFromDatabase() {
  state.words = await db.getAllWords();
  rebuildWordMap();
}

async function saveSettings() {
  try {
    await db.setSetting("userSettings", state.settings);
  } catch {
    toast("设置无法保存，请检查浏览器存储权限。", "error");
  }
}

function applySettingsToForm() {
  elements.quizMode.value = state.settings.mode;
  elements.quizWordbook.value = state.settings.wordbook;
  elements.quizCount.value = String(state.settings.count);
  elements.memorizeWordbook.value = state.settings.memorizeWordbook;
  elements.memorizeCount.value = String(state.settings.memorizeCount);
  elements.speechRate.value = String(state.settings.rate);
  elements.speechRateValue.textContent = Number(state.settings.rate).toFixed(2);
}

async function fetchHealth() {
  if (!navigator.onLine) {
    state.healthError = true;
    renderServiceState();
    return;
  }
  try {
    const response = await fetch(new URL("api/health", document.baseURI), {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Health request failed");
    const data = await response.json();
    state.aiConfigured = Boolean(data.aiConfigured);
    state.healthError = false;
    if (Number.isFinite(Number(data.batchSize))) {
      state.recognitionBatchSize = Math.min(20, Math.max(1, Number(data.batchSize)));
    }
    if (Number.isFinite(Number(data.maxInputChars))) {
      state.maxInputChars = Math.min(160, Math.max(20, Number(data.maxInputChars)));
    }
  } catch {
    state.aiConfigured = null;
    state.healthError = true;
  }
  renderServiceState();
  renderAIStatus();
}

function renderServiceState() {
  const cloud = state.cloud.getState();
  elements.serviceState.classList.remove(
    "is-online",
    "is-error",
    "is-local",
    "is-syncing"
  );
  if (!cloud.configured) {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "纯本地模式";
  } else if (cloud.status === "syncing") {
    elements.serviceState.classList.add("is-syncing");
    elements.serviceStateText.textContent = "正在同步";
  } else if (cloud.status === "error") {
    elements.serviceState.classList.add("is-error");
    elements.serviceStateText.textContent = "同步失败";
  } else if (cloud.status === "offline") {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "离线 · 本机可用";
  } else if (cloud.signedIn && cloud.status === "synced") {
    elements.serviceState.classList.add("is-online");
    elements.serviceStateText.textContent = "已同步";
  } else if (cloud.signedIn) {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "等待同步";
  } else {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "未登录 · 本地可用";
  }
}

function renderCloudState(cloud) {
  renderServiceState();
  elements.cloudSetupNotice.hidden = cloud.configured;
  if (cloud.configError) {
    elements.cloudSetupText.textContent = cloud.configError;
  } else {
    elements.cloudSetupText.textContent =
      "当前词库只保存在这台设备。管理员完成 Supabase 配置后即可登录并在电脑、手机间同步。";
  }
  elements.accountButton.textContent = cloud.signedIn ? "账户" : "登录";
  elements.loginPane.hidden = cloud.signedIn;
  elements.accountPane.hidden = !cloud.signedIn;
  elements.loginButton.disabled = cloud.syncing || !cloud.configured;
  elements.syncNowButton.disabled = cloud.syncing;
  elements.logoutButton.disabled = cloud.syncing;
  elements.changePasswordButton.disabled = cloud.syncing;
  elements.loginError.hidden = !cloud.error || cloud.signedIn;
  if (cloud.error && !cloud.signedIn) elements.loginError.textContent = cloud.error;

  if (cloud.user) {
    const email = cloud.user.email || "已登录用户";
    elements.accountEmail.textContent = email;
    elements.accountAvatar.textContent = email.slice(0, 1).toUpperCase();
  }

  const statusLabels = {
    guest: "未登录",
    syncing: "正在同步",
    synced: "已同步",
    error: "同步失败",
    offline: "离线模式",
    unconfigured: "云同步未配置",
  };
  elements.accountSyncState.textContent = statusLabels[cloud.status] || "等待同步";
  if (cloud.syncing) {
    elements.accountSyncDetail.textContent = "正在合并本机与云端数据…";
  } else if (cloud.error) {
    elements.accountSyncDetail.textContent = cloud.error;
  } else if (cloud.lastSyncAt) {
    elements.accountSyncDetail.textContent = `最近同步：${formatDate(cloud.lastSyncAt)}。修改会在联网后自动同步。`;
  } else {
    elements.accountSyncDetail.textContent = "词库、学习记录、错题和设置会自动同步。";
  }
  updateAIAccessUI();
}

function updateAIAccessUI() {
  const cloud = state.cloud.getState();
  const canToggle = cloud.configured && cloud.signedIn && !state.recognizing;
  elements.aiToggle.disabled = !canToggle;
  elements.aiToggle.checked = canToggle && state.settings.aiEnabled === true;
  if (!cloud.configured) {
    elements.aiAccessHint.textContent = "AI 服务尚未配置；本地录入和共同词库仍可使用。";
  } else if (!cloud.signedIn) {
    elements.aiAccessHint.textContent = "登录指定账号后才能开启 AI；密钥不会显示在网页中。";
  } else if (state.settings.aiEnabled) {
    elements.aiAccessHint.textContent = "当前账号已开启 AI，服务端密钥隐藏，受每日额度保护。";
  } else {
    elements.aiAccessHint.textContent = "当前账号已登录，可按需开启 AI；关闭后不会产生 AI 调用。";
  }
  elements.recognizeButton.disabled =
    state.recognizing ||
    !cloud.signedIn ||
    !state.settings.aiEnabled;
  elements.recognizeButton.title = !cloud.signedIn
    ? "请先登录指定账号"
    : !state.settings.aiEnabled
      ? "请先开启 AI 辅助释义"
      : "使用服务端 AI 识别纯英文内容";
}

async function reloadAfterCloudChange() {
  await loadAllData();
  applySettingsToForm();
  renderAll();
  renderVoiceOptions(state.speech.voices);
  await reconcileActiveRound();
}

async function handleCloudLogin(event) {
  event.preventDefault();
  elements.loginError.hidden = true;
  elements.loginButton.disabled = true;
  elements.loginButton.textContent = "正在登录并同步…";
  try {
    await state.cloud.signIn(elements.loginEmail.value, elements.loginPassword.value);
    elements.loginPassword.value = "";
    await reloadAfterCloudChange();
    toast("登录成功，词库和学习记录已开始同步。");
  } catch (error) {
    elements.loginError.textContent = error.message;
    elements.loginError.hidden = false;
    state.cloud.setStatus("error", error.message);
  } finally {
    elements.loginButton.textContent = "登录并同步";
    elements.loginButton.disabled = state.cloud.getState().syncing;
    renderCloudState(state.cloud.getState());
  }
}

async function handleCloudSync() {
  elements.syncNowButton.disabled = true;
  try {
    const result = await state.cloud.syncNow({ reason: "manual", force: true });
    await reloadAfterCloudChange();
    toast(result.uploaded ? `同步完成，上传 ${result.uploaded} 项变更。` : "同步完成，云端与本机一致。");
  } catch (error) {
    toast(error.message, "error", 5200);
  } finally {
    elements.syncNowButton.disabled = false;
    renderCloudState(state.cloud.getState());
  }
}

async function handleCloudLogout() {
  if (!window.confirm("退出登录会清除这台设备上的账户词库缓存。确认先同步并退出吗？")) {
    return;
  }
  try {
    await state.cloud.signOut();
    await reloadAfterCloudChange();
    elements.loginEmail.value = "";
    elements.loginPassword.value = "";
    toast("已退出登录，并清除这台设备上的账户缓存。");
  } catch (error) {
    toast(`暂时不能安全退出：${error.message}`, "error", 6000);
  }
}

async function handlePasswordChange(event) {
  event.preventDefault();
  const password = elements.newPassword.value;
  if (!password) {
    toast("请输入新密码。", "error");
    return;
  }
  elements.changePasswordButton.disabled = true;
  try {
    await state.cloud.changePassword(password);
    elements.newPassword.value = "";
    toast("密码已更新。");
  } catch (error) {
    toast(error.message, "error", 5200);
  } finally {
    elements.changePasswordButton.disabled = false;
  }
}

function renderAIStatus() {
  elements.aiNotice.hidden = state.aiConfigured !== false;
}

async function initializeSpeech() {
  if (!state.speech.supported) {
    elements.speechSupportLabel.textContent = "不支持";
    elements.speechWarning.hidden = false;
    elements.voiceSelect.disabled = true;
    elements.playAudioButton.disabled = true;
    elements.replayAudioButton.disabled = true;
    elements.speechRate.disabled = true;
    return;
  }

  elements.speechSupportLabel.textContent = "可用";
  state.speech.onChange(renderVoiceOptions);
  await state.speech.loadVoices();
  renderVoiceOptions(state.speech.voices);
}

function renderVoiceOptions(voices) {
  const selected = state.settings.voiceURI;
  clearElement(elements.voiceSelect);
  const fallback = element("option", "", "浏览器默认英文语音");
  fallback.value = "";
  elements.voiceSelect.append(fallback);
  for (const voice of voices) {
    const option = element("option", "", `${voice.name} · ${voice.lang}`);
    option.value = voice.voiceURI;
    elements.voiceSelect.append(option);
  }
  const available = voices.some((voice) => voice.voiceURI === selected);
  elements.voiceSelect.value = available ? selected : "";
  elements.speechSupportLabel.textContent = voices.length ? `${voices.length} 个语音` : "可用";
}

function speakWord(word, { quiet = false } = {}) {
  const result = state.speech.speak(word, {
    voiceURI: state.settings.voiceURI,
    rate: state.settings.rate,
  });
  if (!result.ok && !quiet) toast(result.message, "error");
  return result;
}

async function speakWordByKey(key, options) {
  const word = state.wordMap.get(key) || (await db.getWord(key));
  if (!word) {
    toast("找不到该词条。", "error");
    return;
  }
  speakWord(word.word, options);
}

function switchView(view, { updateHash = true } = {}) {
  const target = ["library", "shared", "memorize", "study", "stats", "data"].includes(view)
    ? view
    : "library";
  for (const button of $$(".nav-button")) {
    button.classList.toggle("is-active", button.dataset.view === target);
  }
  for (const section of $$(".app-view")) {
    const active = section.id === `view-${target}`;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  }
  if (updateHash && window.location.hash !== `#${target}`) {
    history.replaceState(null, "", `#${target}`);
  }
  if (target === "memorize") {
    renderMemorize();
    updateMemorizeOverview().catch(() => {});
  }
  if (target === "study") renderQuiz();
  if (target === "shared") {
    renderSharedLibrary();
    if (!loadedSharedWords(state.shared.bookId)) ensureSharedBook().catch(() => {});
  }
  if (target === "stats") renderStats();
  if (target === "data") elements.importStatus.textContent = elements.importStatus.textContent || "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setServiceError(message = "") {
  state.lastApiError = message;
  renderServiceState();
}

function setRecognitionBusy(busy) {
  state.recognizing = busy;
  elements.recognizeButton.disabled = busy;
  elements.addSingleButton.disabled = busy;
  elements.localImportButton.disabled = busy;
  elements.retryFailedButton.disabled = busy;
  elements.recognizeButton.querySelector("span").textContent = busy
    ? "正在联网识别…"
    : "AI 识别纯英文（可能消耗 token）";
  updateAIAccessUI();
}

function showRecognitionPanel(run) {
  elements.recognitionPanel.hidden = false;
  updateRecognitionPanel(run);
}

function updateRecognitionPanel(run = state.recognition) {
  if (!run) return;
  const total = Math.max(1, run.total);
  const completed = Math.min(run.completed, run.total);
  const percent = Math.round((completed / total) * 100);
  elements.recognitionCounter.textContent = `${completed} / ${run.total}`;
  elements.recognitionProgress.setAttribute("aria-valuenow", String(percent));
  elements.recognitionProgress.firstElementChild.style.width = `${percent}%`;

  if (run.running) {
    elements.recognitionTitle.textContent = "正在识别";
    elements.recognitionMessage.textContent =
      completed < run.total
        ? `正在识别第 ${completed + 1} / ${run.total} 个单词。已使用本地缓存的词条不会重复请求 AI。`
        : "正在整理识别结果…";
  } else if (run.failures.length) {
    elements.recognitionTitle.textContent = "识别部分完成";
    elements.recognitionMessage.textContent = `完成 ${run.completed} / ${run.total}，失败 ${run.failures.length} 个。失败项已保留在输入框中，可重试。`;
  } else if (run.total > 0) {
    elements.recognitionTitle.textContent = "识别完成";
    const cacheText = run.cached ? `其中 ${run.cached} 个使用了本地缓存。` : "";
    const unresolved = run.unrecognized.length
      ? ` ${run.unrecognized.length} 个词条 AI 无法确认，请在词库中修改释义。`
      : "";
    const quotaText = state.aiQuota
      ? ` AI 今日已用 ${state.aiQuota.used} / ${state.aiQuota.limit} 次。`
      : "";
    elements.recognitionMessage.textContent =
      `${cacheText}${unresolved}${quotaText}`.trim() || "全部词条已处理。";
  }

  clearElement(elements.failureList);
  for (const failure of run.failures) {
    const item = element("div", "failure-item");
    item.textContent = `${failure.word}：${failure.message}`;
    elements.failureList.append(item);
  }
  elements.failureList.hidden = run.failures.length === 0;
  elements.retryFailedButton.hidden = run.running || run.failures.length === 0;
}

async function requestRecognitionBatch(entries) {
  if (!state.cloud.signedIn) {
    throw new ApiError("请先登录指定账号，再使用 AI 辅助释义。", {
      code: "AUTH_REQUIRED",
      retryable: false,
      status: 401,
    });
  }
  if (!state.settings.aiEnabled) {
    throw new ApiError("当前账号没有开启 AI 辅助释义。", {
      code: "AI_DISABLED",
      retryable: false,
      status: 403,
    });
  }
  try {
    const data = await state.cloud.recognizeWords(entries.map((entry) => entry.word));
    if (data.quota) state.aiQuota = data.quota;
    return data.items;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new ApiError("识别请求超时，请检查网络后重试。", {
        code: "CLIENT_TIMEOUT",
      });
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(error.message || "无法连接识别服务，请检查网络。", {
      code: error.code || "NETWORK_ERROR",
      status: error.status || 0,
      retryable: error.retryable !== false,
    });
  }
}

async function requestRecognitionWithRetry(entries) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await requestRecognitionBatch(entries);
    } catch (error) {
      lastError = error;
      if (error.retryable === false || attempt === 1) break;
      if ([400, 401, 402, 403, 404, 413].includes(error.status)) break;
      await delay(650 * (attempt + 1));
    }
  }
  throw lastError;
}

function canSplitBatch(error) {
  if (state.cloud.signedIn) return false;
  return ![
    "AI_NOT_CONFIGURED",
    "AI_AUTH_FAILED",
    "AI_INSUFFICIENT_BALANCE",
    "AI_RATE_LIMITED",
    "SERVER_RATE_LIMITED",
    "CLIENT_TIMEOUT",
  ].includes(error.code);
}

function markRecognitionFailure(run, entry, error) {
  run.failures.push({
    key: entry.key,
    word: entry.word,
    message: error.message || "识别失败。",
  });
  setServiceError(error.message || "识别失败");
}

async function recognizeBatchIsolated(entries, run, runId) {
  if (runId !== state.recognition?.id) return;
  try {
    const rawResults = await requestRecognitionWithRetry(entries);
    const byKey = new Map();
    for (const raw of rawResults) {
      if (raw && typeof raw.word === "string") byKey.set(toWordKey(raw.word), raw);
    }
    for (const entry of entries) {
      if (runId !== state.recognition?.id) return;
      const raw = byKey.get(entry.key);
      if (!raw) {
        markRecognitionFailure(run, entry, new ApiError("服务端未返回该词条的结果。"));
        run.completed += 1;
        updateRecognitionPanel(run);
        continue;
      }
      await saveRecognitionResult(entry, raw, run);
    }
  } catch (error) {
    if (entries.length > 1 && canSplitBatch(error)) {
      const midpoint = Math.ceil(entries.length / 2);
      await recognizeBatchIsolated(entries.slice(0, midpoint), run, runId);
      await recognizeBatchIsolated(entries.slice(midpoint), run, runId);
      return;
    }
    for (const entry of entries) {
      if (runId !== state.recognition?.id) return;
      markRecognitionFailure(run, entry, error);
      run.completed += 1;
    }
    updateRecognitionPanel(run);
  }
}

async function saveRecognitionResult(entry, raw, run) {
  const current = state.wordMap.get(entry.key);
  if (current?.manualOverride && !run.explicitKeys.has(entry.key)) {
    run.completed += 1;
    updateRecognitionPanel(run);
    return;
  }

  const meanings = Array.isArray(raw.meanings)
    ? parseMeaningList(raw.meanings)
    : [];
  const recognized = raw.recognized === true && meanings.length > 0;
  if (!recognized) run.unrecognized.push(entry.word);
  const now = Date.now();
  const record = {
    key: entry.key,
    word: entry.word,
    meanings: recognized ? meanings : [],
    partOfSpeech: typeof raw.partOfSpeech === "string" ? normalizeSpaces(raw.partOfSpeech).slice(0, 30) : "",
    recognized,
    source: "ai",
    manualOverride: false,
    createdAt: current?.createdAt || now,
    updatedAt: now,
    recognizedAt: now,
    correctCount: Number(current?.correctCount || 0),
    wrongCount: Number(current?.wrongCount || 0),
    lastReviewedAt: current?.lastReviewedAt || null,
    synonyms: Array.isArray(current?.synonyms) ? current.synonyms : [],
    derivatives: Array.isArray(current?.derivatives) ? current.derivatives : [],
    example:
      current?.example && typeof current.example === "object"
        ? { ...current.example }
        : null,
    phonetic: current?.phonetic || "",
    collocations: Array.isArray(current?.collocations) ? current.collocations : [],
    cefr: current?.cefr || "",
    topic: current?.topic || "",
    sourceNote: current?.sourceNote || "",
    wordbookId: current?.wordbookId || "",
  };
  await db.putWord(record);
  state.wordMap.set(record.key, record);
  const index = state.words.findIndex((word) => word.key === record.key);
  if (index >= 0) state.words[index] = record;
  else state.words.unshift(record);
  run.completed += 1;
  setServiceError("");
  updateRecognitionPanel(run);
}

async function processRecognitionEntries(entries, { explicitKeys = [] } = {}) {
  setServiceError("");
  const uniqueEntries = mergeInputEntries(entries);
  const explicit = new Set(explicitKeys);
  const cachedEntries = uniqueEntries.filter(
    (entry) => state.wordMap.has(entry.key) && !explicit.has(entry.key)
  );
  const pendingEntries = uniqueEntries.filter(
    (entry) => !state.wordMap.has(entry.key) || explicit.has(entry.key)
  );
  const run = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    total: uniqueEntries.length,
    completed: cachedEntries.length,
    cached: cachedEntries.length,
    aiRequested: pendingEntries.length,
    failures: [],
    unrecognized: [],
    explicitKeys: explicit,
    invalidLines: [],
    running: pendingEntries.length > 0,
  };
  state.recognition = run;
  showRecognitionPanel(run);

  if (!pendingEntries.length) {
    run.running = false;
    updateRecognitionPanel(run);
    renderLibrary();
    return run;
  }

  const queue = [...pendingEntries];
  const config = {
    batchSize: state.recognitionBatchSize,
    concurrency: 2,
  };
  const workerCount = Math.min(config.concurrency, queue.length);
  let nextIndex = 0;
  setRecognitionBusy(true);

  try {
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIndex < queue.length) {
          if (run.id !== state.recognition?.id) return;
          const start = nextIndex;
          nextIndex += config.batchSize;
          const batch = queue.slice(start, start + config.batchSize);
          if (!batch.length) return;
          await recognizeBatchIsolated(batch, run, run.id);
        }
      })
    );
  } finally {
    if (run.id === state.recognition?.id) {
      run.running = false;
      setRecognitionBusy(false);
      await refreshWordsFromDatabase();
      renderAll();
      await reconcileActiveRound();
      finishRecognitionInputs(run);
      updateRecognitionPanel(run);
      if (run.failures.length) {
        toast(`识别完成，但有 ${run.failures.length} 个词条失败。`, "error", 5000);
      } else {
        const suffix = run.unrecognized.length
          ? `，${run.unrecognized.length} 个需手动补充释义`
          : "";
        toast(`识别完成：${run.total - run.failures.length} 个词条已处理${suffix}。`);
      }
    }
  }
  return run;
}

function finishRecognitionInputs(run) {
  const remaining = [
    ...run.invalidLines,
    ...run.failures.map((failure) => failure.word),
  ];
  elements.singleWord.value = "";
  elements.bulkWords.value = remaining.join("\n");
}

async function handleRecognizeSubmit(singleOnly = false) {
  if (state.recognizing) {
    toast("当前批次仍在识别，请等待完成。");
    return;
  }
  if (!state.cloud.signedIn) {
    toast("请先登录指定账号，再使用 AI 辅助释义。", "error", 5200);
    return;
  }
  if (!state.settings.aiEnabled) {
    toast("请先在录入区域打开“AI 辅助释义”开关。", "error", 4800);
    return;
  }

  const entries = [];
  const invalidLines = [];
  const singleRaw = normalizeSpaces(elements.singleWord.value);
  if (singleRaw) {
    const single = validateEnglishInput(singleRaw, state.maxInputChars);
    if (!single) {
      invalidLines.push(singleRaw);
    } else {
      entries.push({ word: single, key: toWordKey(single) });
    }
  }

  if (!singleOnly || !singleRaw) {
    const parsed = parseInputText(elements.bulkWords.value, state.maxInputChars);
    entries.push(...parsed.valid);
    invalidLines.push(...parsed.invalid);
  }

  const uniqueEntries = mergeInputEntries(entries);
  if (!uniqueEntries.length && !invalidLines.length) {
    toast("请先输入一个英文单词或短语。", "error");
    elements.singleWord.focus();
    return;
  }
  if (!uniqueEntries.length && invalidLines.length) {
    elements.recognitionPanel.hidden = false;
    elements.recognitionTitle.textContent = "输入格式有误";
    elements.recognitionCounter.textContent = `0 / ${invalidLines.length}`;
    elements.recognitionProgress.setAttribute("aria-valuenow", "0");
    elements.recognitionProgress.firstElementChild.style.width = "0%";
    elements.recognitionMessage.textContent = `以下内容不是有效英文词条，请修改后再试：${invalidLines.join("；")}`;
    elements.failureList.hidden = true;
    elements.retryFailedButton.hidden = true;
    return;
  }

  const run = await processRecognitionEntries(uniqueEntries);
  if (run) run.invalidLines = invalidLines;
  if (run && !run.running) {
    const remaining = [...invalidLines, ...run.failures.map((failure) => failure.word)];
    elements.bulkWords.value = remaining.join("\n");
    if (invalidLines.length) {
      snackInvalidLines(invalidLines);
    }
  }
}

const LOCAL_VALIDATION_BOOK_IDS = new Set(["ielts", "dse", "cet4", "cet6"]);

function setLocalImportBusy(busy) {
  state.localValidating = busy;
  elements.localImportButton.disabled = busy;
  elements.addSingleButton.disabled = busy;
  elements.localImportButton.textContent = busy ? "正在校验释义…" : "本地录入（0 token）";
}

function renderLocalValidationProgress(current, total, word) {
  const percent = total ? Math.round((current / total) * 100) : 0;
  elements.recognitionPanel.hidden = false;
  elements.recognitionTitle.textContent = "正在校验中英释义";
  elements.recognitionCounter.textContent = `${current} / ${total}`;
  elements.recognitionProgress.setAttribute("aria-valuenow", String(percent));
  elements.recognitionProgress.firstElementChild.style.width = `${percent}%`;
  elements.recognitionMessage.textContent = `正在用内置共享词库核对“${word}”，不调用 AI，不消耗 token。`;
  elements.failureList.hidden = true;
  elements.retryFailedButton.hidden = true;
}

async function validateLocalEntry(entry) {
  if (!navigator.onLine) {
    return {
      kind: "unverified",
      entry,
      reason: "当前离线",
    };
  }
  for (const metadata of SHARED_WORDBOOKS) {
    if (!LOCAL_VALIDATION_BOOK_IDS.has(metadata.id)) continue;
    let reference;
    try {
      reference = await findSharedWord(metadata, entry.key);
    } catch {
      return {
        kind: "unverified",
        entry,
        reason: "内置词书暂时无法读取",
      };
    }
    if (!reference) continue;
    const matchedMeaning = entry.meanings.find(
      (meaning) => judgeChineseMeaning(reference.word.meanings, meaning).correct
    );
    return matchedMeaning
      ? { kind: "valid", entry, reference }
      : { kind: "mismatch", entry, reference };
  }
  return {
    kind: "unverified",
    entry,
    reason: "内置词书未收录",
  };
}

async function validateLocalEntries(entries) {
  const validEntries = [];
  const mismatches = [];
  const unverified = [];
  for (const [index, entry] of entries.entries()) {
    renderLocalValidationProgress(index + 1, entries.length, entry.word);
    const result = await validateLocalEntry(entry);
    if (result.kind === "valid") validEntries.push(entry);
    else if (result.kind === "mismatch") mismatches.push(result);
    else {
      unverified.push(result);
      validEntries.push(entry);
    }
  }
  return { validEntries, mismatches, unverified };
}

function renderLocalImportStatus({
  savedCount,
  unhandled,
  duplicateCount,
  mismatches = [],
  unverifiedCount = 0,
  error = "",
}) {
  elements.recognitionPanel.hidden = false;
  clearElement(elements.failureList);
  elements.retryFailedButton.hidden = true;
  const failureCount = unhandled.length + mismatches.length;
  const processedCount = savedCount + failureCount;
  elements.recognitionProgress.setAttribute("aria-valuenow", error ? "0" : "100");
  elements.recognitionProgress.firstElementChild.style.width = error ? "0%" : "100%";

  if (error) {
    elements.recognitionTitle.textContent = "本地录入未完成";
    elements.recognitionCounter.textContent = "0 / 1";
    elements.recognitionMessage.textContent = error;
    elements.failureList.hidden = true;
    return;
  }

  elements.recognitionTitle.textContent =
    failureCount || mismatches.length
      ? savedCount
        ? "本地录入部分完成"
        : "检测到释义错误"
      : "本地录入完成";
  elements.recognitionCounter.textContent = `${savedCount} / ${processedCount || 0}`;
  const ignoredText = duplicateCount ? ` 已自动忽略 ${duplicateCount} 个重复英文词条。` : "";
  const pendingText = unhandled.length
    ? ` ${unhandled.length} 行缺少中文或格式有误，已保留在输入框中。`
    : "";
  const mismatchText = mismatches.length
    ? ` ${mismatches.length} 个词条的中文释义与内置词库不一致，未保存；请按下方常见释义修改。`
    : "";
  const unverifiedText = unverifiedCount
    ? ` ${unverifiedCount} 个词条未被内置词书收录，已按你填写的释义保存，但无法自动校验。`
    : "";
  const savedText = savedCount
    ? `已保存 ${savedCount} 个中英词条，未调用 AI，消耗 0 token。`
    : "没有保存词条。";
  elements.recognitionMessage.textContent =
    `${savedText}${mismatchText}${unverifiedText}${ignoredText}${pendingText}`.trim();
  elements.failureList.hidden = failureCount === 0;
  for (const mismatch of mismatches) {
    elements.failureList.append(
      element(
        "div",
        "failure-item",
        `${mismatch.entry.rawLine}：与内置${mismatch.reference.bookTitle}的常见释义不一致。` +
          `建议改为“${formatMeanings(mismatch.reference.word.meanings)}”。`
      )
    );
  }
  for (const item of unhandled) {
    elements.failureList.append(
      element("div", "failure-item", `${item.rawLine}：${item.message}`)
    );
  }
}

async function handleLocalImportSubmit(singleOnly = false) {
  if (state.recognizing || state.localValidating) {
    toast("当前批次仍在处理，请等待完成。");
    return;
  }
  setServiceError("");

  const singleRaw = normalizeSpaces(elements.singleWord.value);
  const bulkRaw = singleOnly ? "" : elements.bulkWords.value;
  const combined = [singleRaw, bulkRaw].filter(Boolean).join("\n");
  if (!combined.trim()) {
    toast("请先输入中英词对，例如“apple 苹果”。", "error");
    elements.singleWord.focus();
    return;
  }

  const parsed = parseBilingualInput(combined, state.maxInputChars);
  const unhandled = [
    ...parsed.englishOnly.map((item) => ({
      rawLine: item.rawLine,
      message: "缺少中文释义。本地模式不会自动调用 AI。",
    })),
    ...parsed.invalid,
  ];

  if (!parsed.local.length) {
    renderLocalImportStatus({
      savedCount: 0,
      unhandled,
      duplicateCount: parsed.duplicates.length,
      error: unhandled.length
        ? "没有可保存的中英词对。请补充中文释义，或明确使用“AI 识别纯英文”。"
        : "请至少输入一个中英词对。",
    });
    toast("本地录入需要同时提供英文和中文释义。", "error");
    return;
  }

  setLocalImportBusy(true);
  try {
    const { validEntries, mismatches, unverified } = await validateLocalEntries(parsed.local);
    const remainingLines = [
      ...unhandled.map((item) => item.rawLine),
      ...mismatches.map((item) => item.entry.rawLine),
    ];
    const restoreRemainingLines = () => {
      if (singleOnly) {
        elements.singleWord.value = remainingLines[0] || "";
      } else {
        elements.singleWord.value = "";
        elements.bulkWords.value = remainingLines.join("\n");
      }
    };

    if (!validEntries.length) {
      renderLocalImportStatus({
        savedCount: 0,
        unhandled,
        duplicateCount: parsed.duplicates.length,
        mismatches,
        unverifiedCount: unverified.length,
      });
      restoreRemainingLines();
      toast(
        mismatches.length
          ? `${mismatches.length} 个词条释义未通过校验，请修改后再试。`
          : "没有可保存的中英词条。",
        "error",
        5200
      );
      return;
    }

    const now = Date.now();
    const records = [];
    for (const entry of validEntries) {
      const existing = state.wordMap.get(entry.key);
      records.push({
        ...(existing || {}),
        key: entry.key,
        word: entry.word,
        meanings: [...entry.meanings],
        partOfSpeech: entry.partOfSpeech || existing?.partOfSpeech || "",
        recognized: true,
        source: "local",
        manualOverride: true,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        recognizedAt: existing?.recognizedAt || now,
        correctCount: Number(existing?.correctCount || 0),
        wrongCount: Number(existing?.wrongCount || 0),
        lastReviewedAt: existing?.lastReviewedAt || null,
      });
    }

    await db.putWords(records);
    await refreshWordsFromDatabase();
    renderAll();
    await reconcileActiveRound();
    renderLocalImportStatus({
      savedCount: records.length,
      unhandled,
      duplicateCount: parsed.duplicates.length,
      mismatches,
      unverifiedCount: unverified.length,
    });
    restoreRemainingLines();
    if (mismatches.length) {
      toast(
        `已保存 ${records.length} 个词条，${mismatches.length} 个释义未通过校验。`,
        "error",
        5200
      );
    } else {
      toast(`已本地保存 ${records.length} 个中英词条，未消耗 AI token。`);
    }
  } catch (error) {
    renderLocalImportStatus({
      savedCount: 0,
      unhandled,
      duplicateCount: parsed.duplicates.length,
      error: `写入 IndexedDB 失败：${error.message}`,
    });
    toast("本地录入失败，请稍后重试。", "error");
  } finally {
    setLocalImportBusy(false);
  }
}

function snackInvalidLines(invalidLines) {
  toast(`已忽略 ${invalidLines.length} 行非英文内容，内容仍保留在输入框。`, "error", 5000);
}

async function retryFailedRecognition() {
  if (!state.recognition?.failures?.length || state.recognizing) return;
  const entries = state.recognition.failures.map((failure) => ({
    word: failure.word,
    key: failure.key,
  }));
  await processRecognitionEntries(entries);
}

function renderAll() {
  rebuildWordMap();
  renderLibrary();
  renderSharedLibrary();
  renderStats();
  updateQuizPoolCount();
  renderQuiz();
  renderMemorize();
  updateAIAccessUI();
  renderCheckin();
}

function filteredWords() {
  const query = state.library.query.trim().toLocaleLowerCase("zh-CN");
  const marks = state.wordMarks.local || {};
  let words = state.words;
  if (state.library.markFilter === "starred") {
    words = words.filter((word) => marks[word.key]?.starred);
  } else if (state.library.markFilter === "familiar") {
    words = words.filter((word) => marks[word.key]?.familiar);
  }
  if (!query) return words;
  return words.filter(
    (word) =>
      word.word.toLocaleLowerCase("en-US").includes(query) ||
      formatMeanings(word.meanings).toLocaleLowerCase("zh-CN").includes(query)
  );
}

function renderLibrary() {
  elements.libraryCount.textContent = String(state.words.length);
  for (const button of $$("[data-library-filter]", elements.libraryFilterBar)) {
    button.classList.toggle("is-active", button.dataset.libraryFilter === state.library.markFilter);
  }
  const words = filteredWords();
  const totalPages = Math.max(1, Math.ceil(words.length / state.library.pageSize));
  state.library.page = Math.min(Math.max(1, state.library.page), totalPages);
  const start = (state.library.page - 1) * state.library.pageSize;
  const pageWords = words.slice(start, start + state.library.pageSize);

  clearElement(elements.wordTableBody);
  elements.libraryEmpty.hidden = state.words.length !== 0;
  if (!pageWords.length && state.words.length > 0) {
    const row = document.createElement("tr");
    const cell = element("td", "empty-inline", "没有匹配的单词，试试其他关键词。");
    cell.colSpan = 4;
    row.append(cell);
    elements.wordTableBody.append(row);
  }

  for (const word of pageWords) {
    const row = document.createElement("tr");

    const englishCell = document.createElement("td");
    englishCell.dataset.label = "英文";
    const wordPrimary = element("div", "word-primary", word.word);
    wordPrimary.title = word.word;
    const lower = element("span", "word-sub", word.key);
    const wordTitleRow = element("div", "word-title-row");
    const mark = markFor("local", word.key);
    wordTitleRow.append(
      wordPrimary,
      markControl("starred", "local", word.key, mark.starred ? "★" : "☆", mark.starred)
    );
    englishCell.append(wordTitleRow, lower);

    const meaningCell = document.createElement("td");
    meaningCell.dataset.label = "中文释义";
    const meaning = element("div", "meaning-text");
    if (word.partOfSpeech) {
      meaning.append(element("span", "part-of-speech", word.partOfSpeech));
    }
    meaning.append(
      document.createTextNode(
        word.recognized ? formatMeanings(word.meanings) : "尚未确认释义"
      )
    );
    if (!word.recognized) meaning.classList.add("unresolved-text");
    meaningCell.append(meaning);

    const sourceCell = document.createElement("td");
    sourceCell.dataset.label = "来源";
    const source = element(
      "span",
      `source-badge${
        word.source === "local"
          ? " is-local"
          : word.source === "shared"
            ? " is-shared"
          : word.source === "user"
            ? " is-user"
            : word.source === "import"
              ? " is-import"
              : ""
      }`,
      maskSourceLabel(word.source)
    );
    sourceCell.append(source);
    if (!word.recognized) {
      sourceCell.append(document.createElement("br"));
      sourceCell.append(element("span", "status-badge is-warning", "待补充释义"));
    }
    sourceCell.append(
      markControl(
        "familiar",
        "local",
        word.key,
        mark.familiar ? "已熟悉" : "标记熟悉",
        mark.familiar,
        "word-familiar-button"
      )
    );

    const actionCell = document.createElement("td");
    actionCell.dataset.label = "操作";
    const actions = element("div", "row-actions");
    actions.append(
      rowAction("播放", "speak", word.key),
      rowAction("校验释义", "validate", word.key),
      rowAction("修改释义", "edit", word.key),
      rowAction(word.recognized ? "重新识别" : "尝试识别", "rerecognize", word.key),
      rowAction("删除", "delete", word.key, "is-danger")
    );
    actionCell.append(actions);

    row.append(englishCell, meaningCell, sourceCell, actionCell);
    elements.wordTableBody.append(row);
  }

  elements.pageInfo.textContent = `第 ${state.library.page} / ${totalPages} 页`;
  elements.prevPageButton.disabled = state.library.page <= 1;
  elements.nextPageButton.disabled = state.library.page >= totalPages;
  elements.pagination.hidden = words.length === 0;
  elements.deleteAllButton.hidden = state.words.length === 0;
}

function rowAction(label, action, key, extraClass = "") {
  const button = element("button", `row-action ${extraClass}`.trim(), label);
  button.type = "button";
  button.dataset.action = action;
  button.dataset.key = key;
  return button;
}

function markControl(action, source, key, label, active, extraClass = "") {
  const button = element(
    "button",
    `word-mark-button ${extraClass}${active ? " is-active" : ""}`.trim(),
    label
  );
  button.type = "button";
  button.dataset.markAction = action;
  button.dataset.markSource = source;
  button.dataset.markKey = key;
  button.title = action === "starred" ? "星标词汇" : "标记为已熟悉";
  return button;
}

async function handleWordTableAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, key } = button.dataset;
  if (action === "speak") {
    speakWordByKey(key);
    return;
  }
  if (action === "edit") {
    openEditDialog(key);
    return;
  }
  if (action === "validate") {
    await validateStoredWord(key);
    return;
  }
  if (action === "delete") {
    await deleteSingleWord(key);
    return;
  }
  if (action === "rerecognize") {
    await reRecognizeSingleWord(key);
  }
}

async function validateStoredWord(key) {
  const word = state.wordMap.get(key);
  if (!word || state.localValidating) {
    if (state.localValidating) toast("当前已有词条正在校验，请稍等。");
    return;
  }
  state.localValidating = true;
  try {
    const result = await validateLocalEntry({
      key: word.key,
      word: word.word,
      meanings: [...word.meanings],
      rawLine: `${word.word} ${formatMeanings(word.meanings)}`,
    });
    if (result.kind === "valid") {
      toast(`“${word.word}”的释义已通过内置词库校验。`);
      return;
    }
    if (result.kind === "unverified") {
      toast(`“${word.word}”未被内置词书收录，暂时无法自动校验。`, "info", 5200);
      return;
    }
    toast(
      `“${word.word}”的释义与常见释义不一致，已填入建议，请确认后保存。`,
      "error",
      6500
    );
    openEditDialog(key);
    elements.editMeanings.value = formatMeanings(result.reference.word.meanings);
    elements.editMeanings.focus();
  } finally {
    state.localValidating = false;
  }
}

function openEditDialog(key) {
  const word = state.wordMap.get(key);
  if (!word) return;
  elements.editWordKey.value = key;
  elements.editWordEnglish.textContent = word.word;
  elements.editMeanings.value = formatMeanings(word.meanings);
  elements.editPartOfSpeech.value = word.partOfSpeech || "";
  elements.editWordDialog.showModal();
  setTimeout(() => elements.editMeanings.focus(), 30);
}

async function saveEditedWord(event) {
  event.preventDefault();
  const key = elements.editWordKey.value;
  const current = state.wordMap.get(key);
  if (!current) {
    toast("词条已不存在，无法保存。", "error");
    return;
  }
  const meanings = parseMeaningList(elements.editMeanings.value);
  if (!meanings.length) {
    toast("请至少填写一个中文释义。", "error");
    elements.editMeanings.focus();
    return;
  }
  const record = {
    ...current,
    meanings,
    partOfSpeech: normalizeSpaces(elements.editPartOfSpeech.value).slice(0, 30),
    recognized: true,
    source: "user",
    manualOverride: true,
    updatedAt: Date.now(),
  };
  await db.putWord(record);
  elements.editWordDialog.close();
  await refreshWordsFromDatabase();
  renderAll();
  await reconcileActiveRound();
  toast(`已保存“${record.word}”的手动释义。`);
}

async function reRecognizeSingleWord(key) {
  if (state.recognizing) {
    toast("当前批次仍在识别，请等待完成。");
    return;
  }
  if (state.aiConfigured === false || state.healthError) {
    toast("识别服务当前不可用，请检查服务端配置。", "error");
    return;
  }
  const word = state.wordMap.get(key);
  if (!word) return;
  if (word.manualOverride) {
    const confirmed = window.confirm(
      `“${word.word}”包含你手动修改的释义。重新识别将覆盖手动结果，是否继续？`
    );
    if (!confirmed) return;
  }
  switchView("library", { updateHash: false });
  await processRecognitionEntries([{ word: word.word, key: word.key }], {
    explicitKeys: [word.key],
  });
  if (!state.recognition?.failures?.length) elements.bulkWords.value = "";
}

async function deleteSingleWord(key) {
  const word = state.wordMap.get(key);
  if (!word) return;
  if (!window.confirm(`确定删除“${word.word}”吗？`)) return;
  await db.deleteWord(key);
  if (state.learningProgress.local?.[key]) {
    delete state.learningProgress.local[key];
    scheduleLearningProgressSave("local");
  }
  if (state.wordMarks.local?.[key]) {
    delete state.wordMarks.local[key];
    await persistWordMarks("local");
  }
  if (state.round?.current?.key === key && !state.round.feedback) {
    state.round.current = null;
  }
  await refreshWordsFromDatabase();
  renderAll();
  await reconcileActiveRound();
  toast(`已删除“${word.word}”。`);
}

function loadedSharedWords(id) {
  return state.shared.loadedBooks[id]?.pageWords || null;
}

function renderSharedSources() {
  clearElement(elements.sharedSourceList);
  for (const source of SHARED_LIBRARY_SOURCES) {
    const link = element("a", "", source.name);
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = source.note;
    elements.sharedSourceList.append(link);
  }
}

function renderSharedLibrary() {
  clearElement(elements.sharedBookTabs);
  for (const book of SHARED_WORDBOOKS) {
    const button = element("button", "shared-book-tab");
    button.type = "button";
    button.dataset.bookId = book.id;
    button.classList.toggle("is-active", book.id === state.shared.bookId);
    button.append(
      element("strong", "", book.title),
      element("span", "", `${book.shortTitle} · ${book.count ?? book.words.length}`)
    );
    elements.sharedBookTabs.append(button);
  }

  const baseBook = getSharedWordbook(state.shared.bookId);
  const record = state.shared.loadedBooks[baseBook.id];
  const book = {
    ...baseBook,
    ...(record?.manifest || {}),
  };
  state.shared.bookId = book.id;
  elements.sharedBookTitle.textContent = book.title;
  elements.sharedBookShortTitle.textContent = book.shortTitle;
  elements.sharedBookDescription.textContent = book.description;
  elements.sharedBookSource.textContent = `来源定位：${book.sourceLabel}`;
  renderSharedSources();
  clearElement(elements.sharedWordList);

  const manifest = record?.manifest;
  if (!manifest) {
    const message = element("div", "shared-empty");
    if (state.shared.error) {
      message.append(
        element("p", "", state.shared.error),
        element("button", "button button-secondary button-small", "重新下载")
      );
      message.lastElementChild.dataset.reloadBook = book.id;
    } else if (state.shared.loadingBookId === book.id) {
      message.textContent = `正在加载当前 50 个词条的分片并写入离线缓存…`;
    } else {
      message.textContent = "进入此分类后将自动准备离线词书。";
    }
    elements.sharedWordList.append(message);
    elements.sharedCount.textContent = `${book.count ?? 0} 个词条`;
    elements.sharedImportAllButton.disabled = true;
    elements.sharedPrevPageButton.disabled = true;
    elements.sharedNextPageButton.disabled = true;
    elements.sharedPageInfo.textContent = "第 1 / 1 页";
    return;
  }

  const query = state.shared.query.trim().toLocaleLowerCase("zh-CN");
  const markFilter = state.shared.markFilter;
  for (const button of $$("[data-shared-filter]", elements.sharedFilterBar)) {
    button.classList.toggle("is-active", button.dataset.sharedFilter === markFilter);
  }
  const markedMode = markFilter !== "all";
  if (
    markedMode &&
    record.markedFilter !== markFilter &&
    record.markedLoadingFilter !== markFilter
  ) {
    queueMicrotask(() => loadSharedMarkedWords(markFilter).catch(() => {}));
  }
  const markedWords = markedMode
    ? (record.markedWords || []).filter(
        (word) =>
          !query ||
          word.word.toLocaleLowerCase("en-US").includes(query) ||
          formatMeanings(word.meanings).toLocaleLowerCase("zh-CN").includes(query)
      )
    : null;
  const displayCount = markedMode ? markedWords.length : manifest.count;
  const totalPages = Math.max(1, Math.ceil(displayCount / state.shared.pageSize));
  state.shared.page = Math.min(Math.max(state.shared.page, 1), totalPages);
  let pageWords;
  if (markedMode) {
    if (record.markedLoadingFilter === markFilter) {
      elements.sharedWordList.append(
        element("div", "shared-empty", "正在读取已标记的词汇…")
      );
      elements.sharedCount.textContent =
        markFilter === "starred" ? "正在读取星标词汇" : "正在读取已熟悉词汇";
      elements.sharedPageInfo.textContent = "读取中";
      return;
    }
    const start = (state.shared.page - 1) * state.shared.pageSize;
    pageWords = markedWords.slice(start, start + state.shared.pageSize);
    elements.sharedCount.textContent =
      markFilter === "starred"
        ? `${markedWords.length} 个星标词汇`
        : `${markedWords.length} 个已熟悉词汇`;
    elements.sharedPrevPageButton.disabled = state.shared.page <= 1;
    elements.sharedNextPageButton.disabled = state.shared.page >= totalPages;
    elements.sharedPageInfo.textContent = `第 ${state.shared.page} / ${totalPages} 页`;
  } else if (query) {
    if (record.searching) {
      elements.sharedWordList.append(
        element(
          "div",
          "shared-empty",
          `正在按需搜索分片 ${record.searchProgress || ""}…`
        )
      );
      elements.sharedCount.textContent = `正在搜索 ${manifest.count} 个词条`;
      elements.sharedImportAllButton.disabled = true;
      elements.sharedPrevPageButton.disabled = true;
      elements.sharedNextPageButton.disabled = true;
      elements.sharedPageInfo.textContent = "搜索中";
      return;
    }
    pageWords = record.searchResults || [];
    elements.sharedCount.textContent = `找到 ${pageWords.length} 个匹配词条`;
    elements.sharedPrevPageButton.disabled = true;
    elements.sharedNextPageButton.disabled = true;
    elements.sharedPageInfo.textContent = record.searchComplete
      ? "搜索完成"
      : "当前结果";
  } else {
    pageWords = record.pageWords || [];
    elements.sharedCount.textContent = `${manifest.count} 个词条 · 当前页 ${state.shared.pageSize}`;
    elements.sharedPrevPageButton.disabled = state.shared.page <= 1;
    elements.sharedNextPageButton.disabled = state.shared.page >= totalPages;
  }
  elements.sharedImportAllButton.disabled = manifest.count === 0;
  if (!query) {
    elements.sharedPageInfo.textContent = `第 ${state.shared.page} / ${totalPages} 页`;
  }

  if (!pageWords.length) {
    elements.sharedWordList.append(
      element("div", "shared-empty", "没有匹配的词汇，试试其他关键词。")
    );
    return;
  }

  for (const word of pageWords) {
    const existing = state.wordMap.has(word.key);
    const mark = markFor(book.id, word.key);
    const row = element("div", "shared-word-row");
    const name = element("div", "shared-word-name");
    name.append(
      element("strong", "", word.word),
      element("span", "", word.partOfSpeech || "词汇")
    );
    if (word.phonetic) name.append(element("small", "", word.phonetic));
    const content = element("div", "shared-word-content");
    content.append(
      element("div", "shared-word-meaning", formatMeanings(word.meanings))
    );
    content.append(
      detailLine("近义词", word.synonyms?.length ? word.synonyms : ["暂无"])
    );
    content.append(
      detailLine("衍生词", word.derivatives?.length ? word.derivatives : ["暂无"])
    );
    if (word.example?.en) {
      const example = element("div", "shared-word-example");
      example.append(
        element("span", "", "例句"),
        element("p", "example-en", word.example.en)
      );
      if (word.example.zh) {
        example.append(element("p", "example-zh", word.example.zh));
      }
      content.append(example);
    } else {
      const example = element("div", "shared-word-example is-empty");
      example.append(
        element("span", "", "例句"),
        element("p", "example-en", "暂无可靠双语例句")
      );
      content.append(example);
    }
    const button = element(
      "button",
      `button button-small shared-add-button${existing ? " is-added" : " button-secondary"}`,
      existing ? "已存在" : "加入词库"
    );
    button.type = "button";
    button.dataset.sharedKey = word.key;
    button.disabled = existing;
    const rowActions = element("div", "shared-row-actions");
    rowActions.append(
      markControl(
        "starred",
        book.id,
        word.key,
        mark.starred ? "★" : "☆",
        mark.starred,
        "shared-word-mark"
      ),
      markControl(
        "familiar",
        book.id,
        word.key,
        mark.familiar ? "已熟悉" : "熟悉",
        mark.familiar,
        "shared-word-mark shared-word-familiar"
      ),
      button
    );
    row.append(name, content, rowActions);
    elements.sharedWordList.append(row);
  }
}

function normalizeSharedWord(word) {
  return {
    ...word,
    key: word.key || word.word.toLocaleLowerCase("en-US"),
    recognized: word.recognized !== false && word.meanings?.length > 0,
  };
}

async function loadSharedMarkedWords(filter) {
  const bookId = state.shared.bookId;
  const record = state.shared.loadedBooks[bookId];
  if (!record?.manifest || !["starred", "familiar"].includes(filter)) return;
  record.markedLoadingFilter = filter;
  renderSharedLibrary();
  const marks = state.wordMarks[bookId] || {};
  const keys = Object.keys(marks).filter((key) => marks[key]?.[filter]);
  try {
    const context = await getMemoryBookContext(bookId);
    const words = await loadMemoryWords(context, keys);
    record.markedWords = words.sort((a, b) => a.word.localeCompare(b.word, "en"));
    record.markedFilter = filter;
  } catch {
    record.markedWords = [];
    record.markedFilter = filter;
  } finally {
    record.markedLoadingFilter = "";
    if (state.shared.bookId === bookId && state.shared.markFilter === filter) {
      renderSharedLibrary();
    }
  }
}

async function ensureSharedPage(id = state.shared.bookId, page = 1) {
  const book = getSharedWordbook(id);
  if (!book) return;
  state.shared.bookId = book.id;
  state.shared.page = page;
  state.shared.error = "";
  state.shared.loadingBookId = book.id;
  renderSharedLibrary();
  try {
    if (book.id === "trending") {
      const words = book.words.map(normalizeSharedWord);
      state.shared.loadedBooks[book.id] = {
        manifest: {
          ...book,
          count: words.length,
          shardSize: state.shared.pageSize,
          shards: [{ index: 0, start: 0, count: words.length }],
          wordShards: Object.fromEntries(words.map((word) => [word.key, 0])),
        },
        pageWords: words.slice(
          (page - 1) * state.shared.pageSize,
          page * state.shared.pageSize
        ),
        searchResults: null,
        searching: false,
        searchComplete: false,
      };
    } else {
      const manifest = await loadSharedManifest(book);
      const start = (page - 1) * state.shared.pageSize;
      const shardIndex = Math.floor(start / manifest.shardSize);
      const shard = await loadSharedShard(manifest, shardIndex);
      const offset = start - shardIndex * manifest.shardSize;
      const record = state.shared.loadedBooks[book.id] || {
        shards: {},
        searchResults: null,
        searching: false,
        searchComplete: false,
      };
      record.manifest = manifest;
      record.shards = record.shards || {};
      record.shards[shardIndex] = shard;
      record.pageWords = shard.words
        .slice(offset, offset + state.shared.pageSize)
        .map(normalizeSharedWord);
      state.shared.loadedBooks[book.id] = record;
    }
  } catch (error) {
    state.shared.error = `当前分片加载失败：${error.message}`;
  } finally {
    state.shared.loadingBookId = "";
    renderSharedLibrary();
    updateQuizPoolCount();
  }
}

async function ensureSharedBook(id = state.shared.bookId) {
  return ensureSharedPage(id, state.shared.page || 1);
}

async function performSharedSearch(rawQuery) {
  const query = rawQuery.trim().toLocaleLowerCase("zh-CN");
  if (!query) {
    state.shared.query = "";
    await ensureSharedPage(state.shared.bookId, 1);
    return;
  }
  const book = getSharedWordbook(state.shared.bookId);
  if (book.id === "trending") {
    if (!state.shared.loadedBooks[book.id]) await ensureSharedPage(book.id, 1);
    const record = state.shared.loadedBooks[book.id];
    record.searchResults = book.words
      .map(normalizeSharedWord)
      .filter(
        (word) =>
          word.word.toLocaleLowerCase("en-US").includes(query) ||
          formatMeanings(word.meanings).toLocaleLowerCase("zh-CN").includes(query)
      );
    state.shared.query = rawQuery;
    renderSharedLibrary();
    return;
  }

  state.shared.query = rawQuery;
  const token = `${Date.now()}-${Math.random()}`;
  state.shared.searchToken = token;
  try {
    const manifest = await loadSharedManifest(book);
    const record = state.shared.loadedBooks[book.id] || {
      manifest,
      shards: {},
    };
    record.manifest = manifest;
    record.shards = record.shards || {};
    record.searchResults = [];
    record.searchComplete = false;
    record.searching = true;
    record.searchProgress = `0 / ${manifest.shards.length}`;
    state.shared.loadedBooks[book.id] = record;
    renderSharedLibrary();
    const exactShard = manifest.wordShards[query];
    const shardIndexes = Number.isInteger(exactShard)
      ? [exactShard]
      : manifest.shards.map((shard) => shard.index);
    for (let position = 0; position < shardIndexes.length; position += 1) {
      if (state.shared.searchToken !== token) return;
      const shard = await loadSharedShard(manifest, shardIndexes[position]);
      record.shards[shard.shard] = shard;
      for (const word of shard.words.map(normalizeSharedWord)) {
        if (
          word.word.toLocaleLowerCase("en-US").includes(query) ||
          formatMeanings(word.meanings).toLocaleLowerCase("zh-CN").includes(query)
        ) {
          record.searchResults.push(word);
          if (record.searchResults.length >= 50) break;
        }
      }
      record.searchProgress = `${position + 1} / ${shardIndexes.length}`;
      if (record.searchResults.length >= 50) break;
    }
    record.searchComplete = true;
  } catch (error) {
    state.shared.error = `搜索失败：${error.message}`;
  } finally {
    const record = state.shared.loadedBooks[book.id];
    if (record) record.searching = false;
    if (state.shared.searchToken === token) renderSharedLibrary();
  }
}

function detailLine(label, values) {
  const line = element("div", "shared-detail-line");
  line.append(element("strong", "", label));
  const chips = element("span", "detail-chips");
  for (const value of values) chips.append(element("em", "", value));
  line.append(chips);
  return line;
}

async function importSharedWords(keys = null) {
  const book = getSharedWordbook(state.shared.bookId);
  const selected = keys ? new Set(keys) : null;
  let record = state.shared.loadedBooks[book.id];
  if (!record?.manifest) {
    await ensureSharedBook(book.id);
    record = state.shared.loadedBooks[book.id];
  }
  if (!record?.manifest) {
    toast("词书尚未准备完成。", "error");
    return;
  }
  let sourceWords;
  if (selected) {
    const loaded = Object.values(record.shards || {}).flatMap(
      (shard) => shard.words || []
    );
    const found = new Map(
      [...(record.pageWords || []), ...loaded].map((word) => [word.key, word])
    );
    for (const key of selected) {
      if (!found.has(key) && Number.isInteger(record.manifest.wordShards[key])) {
        const shard = await loadSharedShard(
          record.manifest,
          record.manifest.wordShards[key]
        );
        record.shards[shard.shard] = shard;
        for (const word of shard.words) found.set(word.key, word);
      }
    }
    sourceWords = [...selected].map((key) => found.get(key)).filter(Boolean);
  } else {
    const confirmed = window.confirm(
      `确定将“${book.title}”的 ${record.manifest.count} 个词条全部导入个人词库吗？这会下载全部分片并增加云同步数据量。`
    );
    if (!confirmed) return;
    elements.sharedImportAllButton.textContent = "正在加载全部分片…";
    sourceWords = await loadAllSharedShards(
      record.manifest,
      (completed, total) => {
        elements.sharedImportAllButton.textContent = `加载分片 ${completed}/${total}`;
      }
    );
  }
  const now = Date.now();
  const records = [];
  let existingCount = 0;
  for (const word of sourceWords) {
    if (state.wordMap.has(word.key)) {
      existingCount += 1;
      continue;
    }
    records.push({
      key: word.key,
      word: word.word,
      meanings: [...word.meanings],
      partOfSpeech: word.partOfSpeech || "",
      recognized: true,
      source: "shared",
      manualOverride: true,
      createdAt: now,
      updatedAt: now,
      recognizedAt: now,
      correctCount: 0,
      wrongCount: 0,
      lastReviewedAt: null,
      synonyms: [...(word.synonyms || [])],
      derivatives: [...(word.derivatives || [])],
      example: word.example ? { ...word.example } : null,
      phonetic: word.phonetic || "",
      collocations: [...(word.collocations || [])],
      cefr: word.cefr || "",
      topic: word.topic || "",
      sourceNote: word.sourceNote || book.sourceNote || "",
      wordbookId: book.id,
    });
  }
  if (!records.length) {
    toast(existingCount ? "这些词条已经在你的词库中，已保留现有释义。" : "没有可导入的词条。");
    return;
  }
  elements.sharedImportAllButton.disabled = true;
  try {
    await db.putWords(records);
    await refreshWordsFromDatabase();
    renderAll();
    await reconcileActiveRound();
    toast(
      `已从“${book.title}”导入 ${records.length} 个词条。${
        existingCount ? `跳过 ${existingCount} 个已存在词条。` : ""
      }`
    );
  } catch (error) {
    toast(`共同词库导入失败：${error.message}`, "error", 5200);
  } finally {
    elements.sharedImportAllButton.disabled = false;
    elements.sharedImportAllButton.textContent = "导入本分类";
  }
}

async function deleteAllDataWithDoubleConfirmation() {
  const hasLearningProgress = MEMORY_BOOK_IDS.some(
    (id) => Object.keys(state.learningProgress[id] || {}).length > 0
  );
  const hasWordMarks = MEMORY_BOOK_IDS.some(
    (id) => Object.keys(state.wordMarks[id] || {}).length > 0
  );
  if (
    !state.words.length &&
    !state.sessions.length &&
    !hasLearningProgress &&
    !hasWordMarks
  ) {
    toast("当前没有可删除的数据。");
    return;
  }
  if (
    !window.confirm("这会删除全部词库和学习记录。此操作无法撤销，是否继续？")
  ) {
    return;
  }
  const typed = window.prompt("请输入“删除全部”以完成第二次确认：", "");
  if (typed !== "删除全部") {
    toast("二次确认未通过，未删除任何数据。");
    return;
  }
  state.speech.stop();
  if (state.cloud.signedIn) {
    try {
      await state.cloud.deleteAllCloudData();
    } catch (error) {
      toast(`云端数据删除失败，本机数据未删除：${error.message}`, "error", 6000);
      return;
    }
  }
  await db.deleteAllUserData();
  state.words = [];
  state.sessions = [];
  state.wordMap = new Map();
  state.round = null;
  state.memorizeSession = null;
  state.lastMemorizeResult = null;
  state.learningProgress = Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}]));
  state.wordMarks = Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}]));
  state.lastResult = null;
  state.library.page = 1;
  state.settings = { ...DEFAULT_SETTINGS };
  applySettingsToForm();
  renderAll();
  renderRoundResult(null);
  toast("本机全部数据已删除。");
}

function updateQuizPoolCount() {
  const wordbookId = state.settings.wordbook || "local";
  const sharedBook =
    wordbookId === "local"
      ? null
      : SHARED_WORDBOOKS.find((book) => book.id === wordbookId);
  const marks = state.wordMarks[wordbookId] || {};
  const manifest = state.shared.loadedBooks[wordbookId]?.manifest;
  const familiarCount = Object.entries(marks).filter(
    ([key, mark]) =>
      mark?.familiar &&
      (!manifest?.wordShards || Object.hasOwn(manifest.wordShards, key))
  ).length;
  const count =
    wordbookId === "local"
      ? eligibleQuizWords(state.words).filter((word) => !marks[word.key]?.familiar).length
      : Math.max(0, (sharedBook?.count ?? 0) - familiarCount);
  elements.quizPoolCount.textContent = `可抽背词条：${count}`;
  elements.quizWordbookStatus.textContent =
    wordbookId === "local"
      ? "使用当前账号的本地词库，编辑后下一轮自动更新。"
      : state.shared.loadedBooks[wordbookId]?.manifest
        ? "已按需加载该词书分片；已加载内容可离线使用。"
        : "首次开始时会下载词书并缓存，之后可离线使用。";
  elements.startQuizButton.disabled = count === 0;
  elements.quickStartButton.disabled = count === 0;
}

function renderStats() {
  const totalWords = state.words.length;
  const recognized = eligibleQuizWords(state.words).length;
  const totalAnswers = state.sessions.reduce((sum, session) => sum + Number(session.total || 0), 0);
  const totalCorrect = state.sessions.reduce(
    (sum, session) => sum + Number(session.correct || 0),
    0
  );
  const latest = state.sessions[0];

  $("#heroTotalWords").textContent = String(totalWords);
  $("#heroReadyWords").textContent = String(recognized);
  $("#heroSessions").textContent = String(state.sessions.length);
  $("#statsTotalWords").textContent = String(totalWords);
  $("#statsRecognizedWords").textContent = `${recognized} 个可抽背`;
  $("#statsTotalAnswers").textContent = String(totalAnswers);
  $("#statsAccuracy").textContent = formatPercent(totalCorrect, totalAnswers);
  $("#statsCorrectAnswers").textContent = `答对 ${totalCorrect} 题`;
  $("#statsLatestAccuracy").textContent = latest
    ? formatPercent(latest.correct, latest.total)
    : "—";
  $("#statsLatestTime").textContent = latest ? formatDate(latest.completedAt) : "尚无记录";

  renderSessions();
  renderDifficultWords();
}

function renderSessions() {
  clearElement(elements.sessionList);
  elements.sessionEmpty.hidden = state.sessions.length > 0;
  state.sessions.forEach((session, index) => {
    const item = element("div", "session-item");
    item.append(element("div", "session-index", String(index + 1).padStart(2, "0")));
    const copy = element("div");
    copy.append(
      element(
        "strong",
        "",
        `${
          session.mode === "memorize" ? "记背单词" : MODE_LABELS[session.mode] || "抽背"
        } · ${
          session.mode === "memorize"
            ? "间隔复习"
            : session.label === "wrong-review"
              ? "错题复习"
              : "常规轮次"
        }`
      ),
      element(
        "span",
        "",
        `${formatDate(session.completedAt)} · ${session.total} 题 · 错 ${session.wrong} 题`
      )
    );
    item.append(
      copy,
      element("span", "session-score", formatPercent(session.correct, session.total))
    );
    elements.sessionList.append(item);
  });
}

function renderDifficultWords() {
  clearElement(elements.difficultList);
  const difficult = state.words
    .filter((word) => Number(word.wrongCount || 0) > 0)
    .sort((a, b) => Number(b.wrongCount) - Number(a.wrongCount))
    .slice(0, 8);
  elements.difficultEmpty.hidden = difficult.length > 0;
  for (const word of difficult) {
    const item = element("div", "difficult-item");
    const copy = element("div", "difficult-word");
    copy.append(element("strong", "", word.word), element("span", "", formatMeanings(word.meanings)));
    item.append(copy, element("span", "wrong-count", `错 ${word.wrongCount} 次`));
    elements.difficultList.append(item);
  }
}

const learningProgressSaveTimers = new Map();

async function persistLearningProgress(source) {
  if (!MEMORY_BOOK_IDS.includes(source)) return;
  clearTimeout(learningProgressSaveTimers.get(source));
  learningProgressSaveTimers.delete(source);
  await db.setSetting(
    `${LEARNING_PROGRESS_PREFIX}${source}`,
    state.learningProgress[source] || {}
  );
}

function scheduleLearningProgressSave(source) {
  clearTimeout(learningProgressSaveTimers.get(source));
  learningProgressSaveTimers.set(
    source,
    setTimeout(() => {
      persistLearningProgress(source).catch(() => {
        toast("记背进度暂时无法保存，请检查浏览器存储空间。", "error");
      });
    }, 450)
  );
}

async function persistWordMarks(source) {
  if (!MEMORY_BOOK_IDS.includes(source)) return;
  await db.setSetting(`${WORD_MARKS_PREFIX}${source}`, state.wordMarks[source] || {});
}

function markFor(source, key) {
  return state.wordMarks[source]?.[key] || { starred: false, familiar: false };
}

function updateMemoryMarkButtons() {
  const session = state.memorizeSession;
  if (!session?.current) return;
  const mark = markFor(session.source, session.current.key);
  elements.memoryStarButton.textContent = mark.starred ? "★ 已星标" : "☆ 星标";
  elements.memoryStarButton.classList.toggle("is-active", mark.starred);
  elements.memoryFamiliarButton.textContent = mark.familiar ? "已熟悉" : "标记已熟悉";
  elements.memoryFamiliarButton.classList.toggle("is-active", mark.familiar);
}

async function skipFamiliarMemoryCard() {
  const session = state.memorizeSession;
  if (!session?.current) return;
  session.total = Math.max(0, session.total - 1);
  const next = session.remaining.shift();
  if (next) {
    session.current = next;
    session.revealed = false;
    await persistActiveMemorizeSession();
    renderMemorize();
    return;
  }
  if (session.results.length) {
    await finishMemorizeSession();
    return;
  }
  await db.deleteSetting("activeMemorize").catch(() => {});
  state.memorizeSession = null;
  state.lastMemorizeResult = null;
  renderMemorize();
}

async function toggleWordMark(source, key, field) {
  if (!["starred", "familiar"].includes(field) || !MEMORY_BOOK_IDS.includes(source)) {
    return;
  }
  const sourceMarks = state.wordMarks[source] || {};
  const current = sourceMarks[key] || { starred: false, familiar: false };
  const next = {
    ...current,
    [field]: !current[field],
    updatedAt: Date.now(),
  };
  if (!next.starred && !next.familiar) delete sourceMarks[key];
  else sourceMarks[key] = next;
  state.wordMarks[source] = sourceMarks;
  await persistWordMarks(source).catch(() => {
    toast("词汇标记保存失败，请检查浏览器存储权限。", "error");
  });
  const markedWord =
    state.memorizeSession?.current?.key === key
      ? state.memorizeSession.current.word
      : "";

  if (state.shared.loadedBooks[source]) {
    state.shared.loadedBooks[source].markedWords = null;
    state.shared.loadedBooks[source].markedFilter = "";
  }
  renderLibrary();
  renderSharedLibrary();
  renderMemorize();
  updateQuizPoolCount();
  updateMemorizeOverview().catch(() => {});
  if (state.memorizeSession?.source === source && state.memorizeSession.current?.key === key) {
    if (field === "familiar" && next.familiar) {
      await skipFamiliarMemoryCard();
      toast(`已将“${markedWord || "该词"}”标记为熟悉并跳过。`);
    } else {
      updateMemoryMarkButtons();
    }
  }
}

function memorySourceTitle(source) {
  return source === "local"
    ? WORDBOOK_LABELS.local
    : getSharedWordbook(source)?.title || source;
}

async function getMemoryBookContext(source) {
  if (source === "local") {
    const words = eligibleQuizWords(state.words).sort((a, b) =>
      a.word.localeCompare(b.word, "en")
    );
    return {
      source,
      title: WORDBOOK_LABELS.local,
      allKeys: words.map((word) => word.key),
      localWords: new Map(words.map((word) => [word.key, word])),
    };
  }
  const book = getSharedWordbook(source);
  if (!book) throw new Error("找不到所选词书。");
  if (source === "trending") {
    const words = book.words.map(normalizeSharedWord);
    return {
      source,
      title: book.title,
      allKeys: words.map((word) => word.key),
      localWords: new Map(words.map((word) => [word.key, word])),
    };
  }
  const manifest = await loadSharedManifest(book);
  const record = state.shared.loadedBooks[source] || {
    manifest,
    shards: {},
    searchResults: null,
    searching: false,
    searchComplete: false,
  };
  record.manifest = manifest;
  record.shards = record.shards || {};
  state.shared.loadedBooks[source] = record;
  return {
    source,
    title: book.title,
    book,
    manifest,
    record,
    allKeys: Object.keys(manifest.wordShards || {}),
  };
}

async function loadMemoryWords(context, keys) {
  if (context.localWords) {
    return keys.map((key) => context.localWords.get(key)).filter(Boolean);
  }
  const shardGroups = new Map();
  for (const key of keys) {
    const shardIndex = Number(context.manifest.wordShards?.[key]);
    if (!Number.isInteger(shardIndex)) continue;
    if (!shardGroups.has(shardIndex)) shardGroups.set(shardIndex, []);
    shardGroups.get(shardIndex).push(key);
  }
  await Promise.all(
    [...shardGroups.keys()].map(async (shardIndex) => {
      const shard = await loadSharedShard(context.manifest, shardIndex);
      context.record.shards[shardIndex] = shard;
    })
  );
  const words = new Map(
    Object.values(context.record.shards || {})
      .flatMap((shard) => shard.words || [])
      .map((word) => [word.key, normalizeSharedWord(word)])
  );
  return keys.map((key) => words.get(key)).filter(Boolean);
}

function memorySelection(source, allKeys) {
  const progress = state.learningProgress[source] || {};
  const marks = state.wordMarks[source] || {};
  const activeKeys = allKeys.filter((key) => !marks[key]?.familiar);
  const keySet = new Set(activeKeys);
  const now = Date.now();
  const due = Object.entries(progress)
    .filter(([key, item]) => keySet.has(key) && Number(item.dueAt) <= now)
    .sort((a, b) => Number(a[1].dueAt) - Number(b[1].dueAt))
    .map(([key]) => key);
  const dueSet = new Set(due);
  const unseen = activeKeys.filter((key) => !progress[key] && !dueSet.has(key));
  return {
    due,
    unseen,
    learnedCount: activeKeys.length - unseen.length,
    candidates: [...new Set([...due, ...unseen])],
  };
}

async function updateMemorizeOverview() {
  const source = state.settings.memorizeWordbook || "local";
  elements.memorizeStatus.textContent = "正在读取词书…";
  elements.startMemorizeButton.disabled = true;
  elements.quickMemorizeButton.disabled = true;
  try {
    const context = await getMemoryBookContext(source);
    const selection = memorySelection(source, context.allKeys);
    elements.memorizeDueCount.textContent = String(selection.due.length);
    elements.memorizeNewCount.textContent = String(selection.unseen.length);
    elements.memorizeLearnedCount.textContent = String(
      selection.learnedCount
    );
    elements.memorizeStatus.textContent =
      selection.candidates.length > 0
        ? `${context.title} · 共 ${context.allKeys.length} 个词条`
        : `${context.title} · 今天没有待学习或到期的词条`;
    elements.startMemorizeButton.disabled = selection.candidates.length === 0;
    elements.quickMemorizeButton.disabled = selection.candidates.length === 0;
  } catch (error) {
    elements.memorizeDueCount.textContent = "0";
    elements.memorizeNewCount.textContent = "0";
    elements.memorizeLearnedCount.textContent = "0";
    elements.memorizeStatus.textContent = `词书暂时无法读取：${error.message}`;
  }
}

async function persistActiveMemorizeSession() {
  if (!state.memorizeSession) return;
  await db.setSetting("activeMemorize", state.memorizeSession).catch(() => {});
}

function renderMemorize() {
  const session = state.memorizeSession;
  const result = state.lastMemorizeResult;
  elements.memoryEmpty.hidden = Boolean(session) || Boolean(result);
  elements.memoryCard.hidden = !session;
  elements.memoryResult.hidden = Boolean(session) || !result;

  if (result && !session) {
    elements.memoryResultTotal.textContent = String(result.total);
    elements.memoryResultAgain.textContent = String(result.again);
    elements.memoryResultHard.textContent = String(result.hard);
    elements.memoryResultGood.textContent = String(result.good);
    return;
  }
  if (!session?.current) return;

  const word = session.current;
  const ratedCount = session.results.length;
  const percent = session.total ? (ratedCount / session.total) * 100 : 0;
  elements.memoryBookLabel.textContent = session.bookTitle;
  elements.memoryProgressLabel.textContent = `已记 ${ratedCount} / ${session.total}`;
  elements.memoryProgressBar.style.width = `${Math.min(100, percent)}%`;
  elements.memoryWordMeta.textContent = [word.partOfSpeech, word.phonetic]
    .filter(Boolean)
    .join(" · ");
  elements.memoryWord.textContent = word.word;

  clearElement(elements.memoryMeanings);
  for (const meaning of parseMeaningList(word.meanings)) {
    elements.memoryMeanings.append(element("strong", "", meaning));
  }
  elements.memorySynonyms.textContent = word.synonyms?.length
    ? word.synonyms.join("；")
    : "暂无";
  elements.memoryDerivatives.textContent = word.derivatives?.length
    ? word.derivatives.join("；")
    : "暂无";
  const example = word.example;
  elements.memoryExample.hidden = !example?.en && !example?.zh;
  elements.memoryExampleEn.textContent = example?.en || "";
  elements.memoryExampleZh.textContent = example?.zh || "";
  elements.memoryDetails.hidden = session.revealed !== true;
  elements.revealMeaningButton.hidden = session.revealed === true;
  updateMemoryMarkButtons();
}

async function startMemorizeSession() {
  if (state.memorizeLoading) return;
  if (
    state.memorizeSession &&
    !window.confirm("当前有一组记背尚未完成，开始新一组会放弃现有进度。是否继续？")
  ) {
    return;
  }
  state.memorizeLoading = true;
  elements.startMemorizeButton.disabled = true;
  elements.quickMemorizeButton.disabled = true;
  try {
    const source = state.settings.memorizeWordbook || "local";
    const context = await getMemoryBookContext(source);
    const selection = memorySelection(source, context.allKeys);
    const limit = Math.max(1, Number(state.settings.memorizeCount) || 10);
    const keys = selection.candidates.slice(0, limit);
    if (!keys.length) {
      toast("今天没有更多需要记背的词条。");
      return;
    }
    elements.memorizeStatus.textContent = `正在准备 ${keys.length} 张卡片…`;
    const words = await loadMemoryWords(context, keys);
    if (!words.length) {
      toast("没有读取到可记背的词条。", "error");
      return;
    }
    state.lastMemorizeResult = null;
    state.memorizeSession = {
      id: globalThis.crypto?.randomUUID?.() || `memory-${Date.now()}`,
      source,
      bookTitle: context.title,
      total: words.length,
      current: words[0],
      remaining: words.slice(1),
      results: [],
      revealed: false,
      startedAt: Date.now(),
    };
    await persistActiveMemorizeSession();
    switchView("memorize");
    renderMemorize();
  } catch (error) {
    toast(`记背词书准备失败：${error.message}`, "error", 5600);
  } finally {
    state.memorizeLoading = false;
    updateMemorizeOverview().catch(() => {});
  }
}

function revealMemoryMeaning() {
  if (!state.memorizeSession?.current) return;
  state.memorizeSession.revealed = true;
  persistActiveMemorizeSession();
  renderMemorize();
}

async function rateMemorizeCard(rating) {
  const session = state.memorizeSession;
  if (!session?.current || session.revealed !== true) return;
  const word = session.current;
  const progress = state.learningProgress[session.source] || {};
  progress[word.key] = nextLearningProgress(progress[word.key], rating);
  state.learningProgress[session.source] = progress;
  session.results.push({
    key: word.key,
    word: word.word,
    meanings: [...word.meanings],
    partOfSpeech: word.partOfSpeech || "",
    rating,
    answeredAt: Date.now(),
  });
  scheduleLearningProgressSave(session.source);

  const next = session.remaining.shift();
  if (next) {
    session.current = next;
    session.revealed = false;
    await persistActiveMemorizeSession();
    renderMemorize();
    return;
  }
  await finishMemorizeSession();
}

async function finishMemorizeSession() {
  const session = state.memorizeSession;
  if (!session) return;
  const total = session.results.length;
  const counts = [0, 0, 0];
  for (const item of session.results) counts[item.rating] += 1;
  state.lastMemorizeResult = {
    total,
    again: counts[0],
    hard: counts[1],
    good: counts[2],
  };
  await persistLearningProgress(session.source);
  await db.deleteSetting("activeMemorize").catch(() => {});
  state.memorizeSession = null;
  if (total > 0) {
    await db.addSession(
      {
        completedAt: Date.now(),
        mode: "memorize",
        label: "memory",
        wordbookId: session.source,
        wordbookTitle: session.bookTitle,
        total,
        correct: counts[2],
        wrong: counts[0],
        accuracy: Math.round((counts[2] / total) * 100),
        history: session.results,
        wrongWords: [],
      },
      20
    );
    state.sessions = await db.getAllSessions(20);
    await recordCheckin({ automatic: true });
  }
  renderAll();
  renderMemorize();
  await updateMemorizeOverview();
}

async function endMemorizeSessionEarly() {
  const session = state.memorizeSession;
  if (!session) return;
  if (!session.results.length) {
    await db.deleteSetting("activeMemorize").catch(() => {});
    state.memorizeSession = null;
    renderMemorize();
    return;
  }
  if (window.confirm("结束本轮并保存已经做出的记忆评分吗？")) {
    await finishMemorizeSession();
  }
}

async function restoreActiveMemorizeSession() {
  const saved = await db.getSetting("activeMemorize", null).catch(() => null);
  if (
    saved &&
    typeof saved === "object" &&
    saved.current?.word &&
    Array.isArray(saved.remaining) &&
    Array.isArray(saved.results)
  ) {
    state.memorizeSession = saved;
    renderMemorize();
  }
}

function createRound({
  wordPool = state.words,
  wordbookId = "local",
  poolKeys = null,
  count = state.settings.count,
  label = "",
} = {}) {
  if (
    state.round &&
    !window.confirm("当前有一轮尚未完成，开始新一轮会放弃现有进度。是否继续？")
  ) {
    return false;
  }
  const normalizedPool = wordPool.map((word) => ({
    ...word,
    key: word.key || toWordKey(word.word),
    recognized: word.recognized !== false && word.meanings?.length > 0,
  })).filter((word) => !state.wordMarks[wordbookId]?.[word.key]?.familiar);
  const queue = buildRoundQueue(normalizedPool, {
    mode: state.settings.mode,
    count,
    poolKeys,
  });
  if (!queue.keys.length) {
    toast(
      poolKeys
        ? "没有可复习的错题，词条可能已被删除或缺少释义。"
        : "词库中没有已识别释义的单词，请先添加词条。",
      "error"
    );
    return false;
  }
  const targetCount =
    count === "all" ? queue.keys.length : Math.min(Number(count) || 10, queue.keys.length);
  const poolByKey = new Map(normalizedPool.map((word) => [word.key, word]));
  const wordSnapshot = Object.fromEntries(
    queue.keys
      .map((key) => poolByKey.get(key))
      .filter(Boolean)
      .map((word) => [word.key, word])
  );
  state.round = {
    id: globalThis.crypto?.randomUUID?.() || `round-${Date.now()}`,
    mode: state.settings.mode,
    targetCount,
    allMode: count === "all",
    poolKeys: poolKeys ? [...poolKeys] : null,
    wordbookId,
    wordbookTitle: WORDBOOK_LABELS[wordbookId] || wordbookId,
    wordSnapshot,
    current: {
      key: queue.keys[0],
      type: queue.types[0],
    },
    pending: queue.keys.slice(1).map((key, index) => ({
      key,
      type: queue.types[index + 1],
    })),
    history: [],
    feedback: null,
    startedAt: Date.now(),
    label,
  };
  state.lastResult = null;
  state.renderedQuestionToken = "";
  state.autoSpokenToken = "";
  elements.resultWrongList.hidden = true;
  persistActiveRound();
  switchView("study");
  renderQuiz();
  return true;
}

async function startRegularRound() {
  const wordbookId = state.settings.wordbook || "local";
  let wordPool;
  if (wordbookId === "local") {
    wordPool = state.words;
  } else {
    const book = getSharedWordbook(wordbookId);
    if (!book) {
      toast("找不到所选词书。", "error");
      return;
    }
    toast(`正在按需加载“${book.title}”分片…`);
    try {
      const manifest = await loadSharedManifest(book);
      const record = state.shared.loadedBooks[wordbookId] || {
        manifest,
        shards: {},
        searchResults: null,
        searching: false,
        searchComplete: false,
      };
      record.manifest = manifest;
      record.shards = record.shards || {};
      state.shared.loadedBooks[wordbookId] = record;
      if (elements.quizCount.value === "all") {
        wordPool = await loadAllSharedShards(
          manifest,
          (completed, total) => {
            elements.quizWordbookStatus.textContent = `正在加载全部词书分片 ${completed}/${total}…`;
          }
        );
      } else {
        const shard = await loadRandomSharedShard(manifest, {
          preferCached: !navigator.onLine,
        });
        record.shards[shard.shard] = shard;
        wordPool = shard.words.map(normalizeSharedWord);
      }
    } catch (error) {
      toast(`词书准备失败：${error.message}`, "error", 5200);
      return;
    }
  }
  createRound({
    wordPool,
    wordbookId,
    count: elements.quizCount.value,
    label: "",
  });
}

function startWrongReview() {
  if (!state.lastResult?.wrongWords?.length) {
    toast("本轮没有可复习的错题。");
    return;
  }
  const words = state.lastResult.wrongWords.map((word) => ({
    ...word,
    key: word.key || toWordKey(word.word),
    recognized: true,
  }));
  const keys = [...new Set(words.map((word) => word.key))];
  createRound({
    wordPool: words,
    wordbookId: state.lastResult.wordbookId || "local",
    poolKeys: keys,
    count: "all",
    label: "wrong-review",
  });
}

function currentRoundWord() {
  if (!state.round?.current) return null;
  const current =
    (state.round.wordbookId === "local"
      ? state.wordMap.get(state.round.current.key)
      : null) ||
    state.round.wordSnapshot?.[state.round.current.key];
  return current && current.recognized ? current : null;
}

function renderQuiz() {
  const hasRound = Boolean(state.round);
  elements.quizEmptyState.hidden = hasRound || Boolean(state.lastResult);
  elements.quizCard.hidden = !hasRound;
  elements.roundResult.hidden = hasRound || !state.lastResult;

  if (!hasRound) {
    if (state.lastResult) renderRoundResult(state.lastResult);
    return;
  }
  const round = state.round;
  const word = round.feedback?.word || currentRoundWord();
  if (!round.current || !word) {
    elements.quizCard.hidden = true;
    return;
  }

  const answeredCount = round.history.length;
  const totalQuestions =
    round.history.length +
    round.pending.length +
    (round.feedback ? 0 : 1);
  const currentNumber = round.feedback ? answeredCount : answeredCount + 1;
  const questionType = round.current.type;
  elements.quizModeLabel.textContent = `${round.wordbookTitle || "本地词库"} · ${
    MODE_LABELS[round.mode]
  } · ${QUESTION_LABELS[questionType]}`;
  elements.quizProgressLabel.textContent = round.feedback
    ? `已作答 ${answeredCount} / ${totalQuestions}`
    : `第 ${currentNumber} / ${totalQuestions} 题`;
  const progress = totalQuestions ? (currentNumber / totalQuestions) * 100 : 0;
  elements.quizStepProgress.style.width = `${Math.min(100, progress)}%`;

  clearElement(elements.questionPrompt);
  elements.audioControls.hidden = true;
  elements.questionKicker.textContent = QUESTION_LABELS[questionType];

  if (questionType === "zh-en") {
    if (word.partOfSpeech) {
      elements.questionPrompt.append(element("span", "pos", word.partOfSpeech));
    }
    elements.questionPrompt.append(document.createTextNode(formatMeanings(word.meanings)));
    elements.audioControls.hidden = false;
  } else if (questionType === "en-zh") {
    if (word.partOfSpeech) {
      elements.questionPrompt.append(element("span", "pos", word.partOfSpeech));
    }
    elements.questionPrompt.append(document.createTextNode(word.word));
  } else {
    elements.questionPrompt.classList.add("audio-prompt");
    elements.questionPrompt.append(element("span", "sound-glyph", "♪"));
    elements.audioControls.hidden = false;
  }
  if (questionType !== "audio") elements.questionPrompt.classList.remove("audio-prompt");

  const questionToken = `${round.id}:${round.current.key}:${answeredCount}:${questionType}`;
  if (state.renderedQuestionToken !== questionToken && !round.feedback) {
    elements.answerInput.value = "";
  }
  state.renderedQuestionToken = questionToken;

  elements.answerForm.hidden = Boolean(round.feedback);
  elements.answerFeedback.hidden = !round.feedback;
  if (round.feedback) {
    renderFeedback(round.feedback);
  } else {
    elements.answerInput.disabled = false;
    elements.submitAnswerButton.disabled = false;
    elements.skipQuestionButton.disabled = false;
    elements.answerInput.placeholder =
      questionType === "en-zh" ? "输入中文意思，可写近义表达" : "输入英文拼写";
    elements.answerHint.textContent =
      questionType === "en-zh"
        ? "支持义项、近义表达和中文标点；按 Enter 提交。"
        : "按 Enter 提交；提交后可再次按 Enter 进入下一题。";
  }
  elements.nextQuestionButton.textContent = round.pending.length ? "下一题" : "查看本轮结果";

  if (questionType === "audio" && !round.feedback && state.autoSpokenToken !== questionToken) {
    state.autoSpokenToken = questionToken;
    setTimeout(() => speakWord(word.word, { quiet: true }), 120);
  }
}

function renderFeedback(feedback) {
  const wrong = !feedback.correct;
  elements.answerFeedback.classList.toggle("is-wrong", wrong);
  elements.feedbackIcon.textContent = wrong ? "×" : "✓";
  elements.feedbackTitle.textContent = feedback.skipped
    ? "本题已跳过"
    : feedback.correct
      ? feedback.matchType === "synonym"
        ? "回答正确 · 近义表达"
        : "回答正确"
      : "回答错误";
  clearElement(elements.feedbackAnswer);
  const label = element("span", "", wrong ? "正确答案：" : "单词：");
  const spelling = element("strong", "feedback-word", feedback.word.word);
  const meanings = element("span", "", ` ${formatMeanings(feedback.word.meanings)}`);
  elements.feedbackAnswer.append(label, spelling, meanings);
  if (wrong && feedback.userAnswer) {
    elements.feedbackAnswer.append(
      document.createElement("br"),
      element("span", "", `你的答案：${feedback.userAnswer}`)
    );
  }
  elements.answerInput.disabled = true;
  elements.submitAnswerButton.disabled = true;
  elements.skipQuestionButton.disabled = true;
}

async function submitCurrentAnswer(skipped = false) {
  const round = state.round;
  if (!round?.current) return;
  if (round.feedback) {
    advanceQuestion();
    return;
  }
  const word = currentRoundWord();
  if (!word) {
    await reconcileActiveRound();
    return;
  }
  const answer = skipped ? "" : elements.answerInput.value.trim();
  if (!skipped && !answer) {
    toast("请输入答案，或使用“跳过”。", "error");
    elements.answerInput.focus();
    return;
  }
  const judgment =
    skipped || round.current.type !== "en-zh"
      ? {
          correct: skipped
            ? false
            : judgeAnswer({
                type: round.current.type,
                word: word.word,
                meanings: word.meanings,
                answer,
              }),
          matchType: "none",
          matchedMeaning: "",
        }
      : judgeChineseMeaning(word.meanings, answer);
  const correct = judgment.correct;
  const feedback = {
    correct,
    skipped,
    matchType: judgment.matchType,
    matchedMeaning: judgment.matchedMeaning,
    type: round.current.type,
    userAnswer: answer,
    word: {
      key: word.key,
      word: word.word,
      meanings: [...word.meanings],
      partOfSpeech: word.partOfSpeech || "",
    },
  };
  round.feedback = feedback;
  round.history.push({
    key: word.key,
    word: word.word,
    meanings: [...word.meanings],
    partOfSpeech: word.partOfSpeech || "",
    phonetic: word.phonetic || "",
    synonyms: [...(word.synonyms || [])],
    derivatives: [...(word.derivatives || [])],
    example: word.example ? { ...word.example } : null,
    type: round.current.type,
    correct,
    skipped,
    matchType: judgment.matchType,
    userAnswer: answer,
    answeredAt: Date.now(),
  });

  if (round.wordbookId === "local") {
    const updated = await db.updateWordAfterAnswer(word.key, correct);
    if (updated) {
      state.wordMap.set(updated.key, updated);
      round.wordSnapshot[updated.key] = updated;
      const index = state.words.findIndex((item) => item.key === updated.key);
      if (index >= 0) state.words[index] = updated;
    }
  }
  if (correct) speakWord(word.word, { quiet: true });
  await persistActiveRound();
  renderQuiz();
  renderStats();
}

async function advanceQuestion() {
  const round = state.round;
  if (!round?.feedback) return;
  round.feedback = null;
  if (!round.pending.length) {
    await finishActiveRound();
    return;
  }
  round.current = round.pending.shift();
  state.autoSpokenToken = "";
  await persistActiveRound();
  renderQuiz();
  setTimeout(() => {
    if (state.round === round && !round.feedback) elements.answerInput.focus();
  }, 40);
}

async function finishActiveRound() {
  const round = state.round;
  if (!round) return;
  state.round = null;
  await db.deleteSetting("activeRound").catch(() => {});
  if (!round.history.length) {
    state.lastResult = null;
    renderQuiz();
    toast("本轮还没有作答记录。");
    return;
  }
  const total = round.history.length;
  const correct = round.history.filter((item) => item.correct).length;
  const wrongItems = round.history.filter((item) => !item.correct);
  const session = {
    completedAt: Date.now(),
    mode: round.mode,
    wordbookId: round.wordbookId || "local",
    wordbookTitle: round.wordbookTitle || WORDBOOK_LABELS.local,
    label: round.label,
    total,
    correct,
    wrong: wrongItems.length,
    accuracy: Math.round((correct / total) * 100),
    wrongWords: wrongItems.map((item) => ({
      key: item.key,
      word: item.word,
      meanings: [...item.meanings],
      partOfSpeech: item.partOfSpeech || "",
      phonetic: item.phonetic || "",
      synonyms: [...(item.synonyms || [])],
      derivatives: [...(item.derivatives || [])],
      example: item.example ? { ...item.example } : null,
      userAnswer: item.userAnswer,
      skipped: item.skipped,
    })),
    history: round.history,
  };
  const saved = await db.addSession(session, 20);
  state.lastResult = saved;
  state.sessions = await db.getAllSessions(20);
  renderStats();
  renderQuiz();
  renderRoundResult(saved);
  toast("本轮成绩已保存。");
  await recordCheckin({ automatic: true });
}

function renderRoundResult(session) {
  if (!session) {
    elements.roundResult.hidden = true;
    return;
  }
  elements.quizEmptyState.hidden = true;
  elements.quizCard.hidden = true;
  elements.roundResult.hidden = false;
  const accuracy = session.total ? Math.round((session.correct / session.total) * 100) : 0;
  elements.resultAccuracy.textContent = `${accuracy}%`;
  const scoreCircle = elements.resultAccuracy.parentElement;
  scoreCircle.style.setProperty("--accuracy", `${accuracy}%`);
  elements.resultTotal.textContent = String(session.total);
  elements.resultCorrect.textContent = String(session.correct);
  elements.resultWrong.textContent = String(session.wrong);
  clearElement(elements.resultWrongList);
  elements.resultWrongList.hidden = !session.wrongWords?.length;
  for (const word of session.wrongWords || []) {
    const item = element("div", "wrong-list-item");
    item.append(
      element("strong", "", word.word),
      element(
        "span",
        "",
        `${formatMeanings(word.meanings)}${word.userAnswer ? ` · 你的答案：${word.userAnswer}` : " · 已跳过"}`
      )
    );
    elements.resultWrongList.append(item);
  }
  elements.reviewWrongButton.disabled = !session.wrongWords?.length;
}

function reconcileRoundCollections(round) {
  const allowedPool = round.poolKeys ? new Set(round.poolKeys) : null;
  const sourceWords =
    round.wordbookId && round.wordbookId !== "local"
      ? Object.values(round.wordSnapshot || {})
      : state.words;
  const eligible = eligibleQuizWords(sourceWords).filter(
    (word) => !allowedPool || allowedPool.has(word.key)
  );
  const eligibleMap = new Map(eligible.map((word) => [word.key, word]));
  const historyKeys = new Set(round.history.map((item) => item.key));
  const usedKeys = new Set(historyKeys);
  if (round.current && !round.feedback) usedKeys.add(round.current.key);

  const cleanedPending = [];
  const pendingSeen = new Set();
  for (const pending of round.pending) {
    if (
      eligibleMap.has(pending.key) &&
      !historyKeys.has(pending.key) &&
      !pendingSeen.has(pending.key) &&
      (!round.current || pending.key !== round.current.key)
    ) {
      pendingSeen.add(pending.key);
      cleanedPending.push(pending);
      usedKeys.add(pending.key);
    }
  }
  round.pending = cleanedPending;

  if (round.current && !round.feedback && !eligibleMap.has(round.current.key)) {
    round.current = null;
  }

  if (!round.current && round.pending.length) {
    round.current = round.pending.shift();
    usedKeys.add(round.current.key);
  }

  if (round.current && !round.feedback) usedKeys.add(round.current.key);

  let candidates = eligible
    .filter((word) => !usedKeys.has(word.key))
    .sort(() => Math.random() - 0.5);
  if (!round.current && candidates.length) {
    const next = candidates[0];
    round.current = { key: next.key, type: chooseQuestionType(round.mode) };
    candidates = candidates.slice(1);
    usedKeys.add(next.key);
  }

  let desiredSlots;
  if (round.allMode) {
    desiredSlots = candidates.length;
  } else {
    const unansweredCurrent = round.current && !round.feedback ? 1 : 0;
    desiredSlots = Math.max(
      0,
      round.targetCount - round.history.length - unansweredCurrent - round.pending.length
    );
  }
  for (const candidate of candidates.slice(0, desiredSlots)) {
    round.pending.push({
      key: candidate.key,
      type: chooseQuestionType(round.mode),
    });
  }
}

async function reconcileActiveRound() {
  const round = state.round;
  if (!round) return;
  reconcileRoundCollections(round);
  if (!round.current) {
    if (round.history.length > 0) {
      await finishActiveRound();
    } else {
      state.round = null;
      await db.deleteSetting("activeRound").catch(() => {});
      toast("词库变化后已没有可继续作答的单词。", "error");
      renderQuiz();
    }
    return;
  }
  await persistActiveRound();
  if (document.querySelector("#view-study")?.hidden === false) renderQuiz();
}

async function persistActiveRound() {
  if (!state.round) return;
  try {
    await db.setSetting("activeRound", state.round);
  } catch {
    toast("当前答题进度无法保存。", "error");
  }
}

async function restoreActiveRound() {
  let saved = null;
  try {
    saved = await db.getSetting("activeRound", null);
  } catch {
    return;
  }
  if (
    !saved ||
    typeof saved !== "object" ||
    !saved.current ||
    !Array.isArray(saved.pending) ||
    !Array.isArray(saved.history) ||
    !Object.hasOwn(MODE_LABELS, saved.mode)
  ) {
    if (saved) await db.deleteSetting("activeRound").catch(() => {});
    return;
  }
  saved.wordbookId = saved.wordbookId || "local";
  saved.wordbookTitle =
    saved.wordbookTitle || WORDBOOK_LABELS[saved.wordbookId] || "本地词库";
  if (!saved.wordSnapshot || typeof saved.wordSnapshot !== "object") {
    const keys = [
      saved.current?.key,
      ...(saved.pending || []).map((item) => item.key),
      ...(saved.history || []).map((item) => item.key),
    ].filter(Boolean);
    saved.wordSnapshot = Object.fromEntries(
      keys
        .map((key) => state.wordMap.get(key))
        .filter(Boolean)
        .map((word) => [word.key, word])
    );
  }
  state.round = saved;
  await reconcileActiveRound();
  if (state.round) {
    state.lastResult = null;
    renderQuiz();
  }
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportJson() {
  const payload = {
    app: "vocab-trail",
    version: 1,
    exportedAt: new Date().toISOString(),
    words: state.words,
    sessions: state.sessions,
    learningProgress: state.learningProgress,
    wordMarks: state.wordMarks,
    settings: {
      mode: state.settings.mode,
      count: state.settings.count,
      wordbook: state.settings.wordbook,
      memorizeCount: state.settings.memorizeCount,
      memorizeWordbook: state.settings.memorizeWordbook,
      checkinDates: state.settings.checkinDates,
      voiceURI: state.settings.voiceURI,
      rate: state.settings.rate,
    },
  };
  downloadBlob(
    JSON.stringify(payload, null, 2),
    `vocab-trail-${safeFileNameDate()}.json`,
    "application/json;charset=utf-8"
  );
  toast("JSON 备份已导出，未包含任何服务端密钥。");
}

function exportCsv() {
  const headers = [
    "word",
    "meanings",
    "partOfSpeech",
    "source",
    "recognized",
    "manualOverride",
    "correctCount",
    "wrongCount",
    "createdAt",
    "updatedAt",
    "synonyms",
    "derivatives",
    "exampleEn",
    "exampleZh",
    "phonetic",
    "collocations",
    "cefr",
    "topic",
    "sourceNote",
    "wordbookId",
  ];
  const lines = [headers.join(",")];
  for (const word of state.words) {
    lines.push(
      [
        word.word,
        formatMeanings(word.meanings),
        word.partOfSpeech || "",
        word.source || "",
        Boolean(word.recognized),
        Boolean(word.manualOverride),
        Number(word.correctCount || 0),
        Number(word.wrongCount || 0),
        word.createdAt || "",
        word.updatedAt || "",
        Array.isArray(word.synonyms) ? word.synonyms.join("；") : "",
        Array.isArray(word.derivatives) ? word.derivatives.join("；") : "",
        word.example?.en || "",
        word.example?.zh || "",
        word.phonetic || "",
        Array.isArray(word.collocations) ? word.collocations.join("；") : "",
        word.cefr || "",
        word.topic || "",
        word.sourceNote || "",
        word.wordbookId || "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  downloadBlob(
    `\uFEFF${lines.join("\r\n")}`,
    `vocab-trail-${safeFileNameDate()}.csv`,
    "text/csv;charset=utf-8"
  );
  toast("CSV 词库已导出。");
}

function downloadBlob(content, fileName, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field.replace(/\r$/, ""));
    rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map((header) => header.trim());
  return rows
    .slice(1)
    .filter((values) => values.some((value) => value.trim()))
    .map((values) =>
      Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]))
    );
}

function normalizeImportedWord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const englishRaw =
    raw.word ?? raw.english ?? raw.English ?? raw["英文"] ?? raw["英文单词"] ?? "";
  const word = validateEnglishInput(englishRaw, 80);
  if (!word) return null;
  const meanings = parseMeaningList(
    raw.meanings ?? raw.meaning ?? raw.chinese ?? raw["中文释义"] ?? raw["释义"] ?? ""
  );
  const recognized =
    typeof raw.recognized === "boolean" ? raw.recognized : meanings.length > 0;
  if (recognized && !meanings.length) return null;
  const sourceValue = ["ai", "cache", "import", "user", "local", "shared"].includes(raw.source)
    ? raw.source
    : "import";
  const manualOverride =
    raw.manualOverride === true ||
    sourceValue === "user" ||
    sourceValue === "local" ||
    sourceValue === "shared" ||
    String(raw.manualOverride).toLowerCase() === "true";
  const source = sourceValue;
  const now = Date.now();
  const listValue = (value) =>
    Array.isArray(value)
      ? value.map((item) => normalizeSpaces(item)).filter(Boolean)
      : String(value ?? "")
          .split(/[；;\n]/)
          .map((item) => normalizeSpaces(item))
          .filter(Boolean);
  const exampleEn = normalizeSpaces(raw.exampleEn ?? raw.example?.en ?? raw["例句英文"]);
  const exampleZh = normalizeSpaces(raw.exampleZh ?? raw.example?.zh ?? raw["例句中文"]);
  return {
    key: toWordKey(word),
    word,
    meanings: recognized ? meanings : [],
    partOfSpeech: normalizeSpaces(raw.partOfSpeech ?? raw.pos ?? raw["词性"] ?? "").slice(0, 30),
    recognized,
    source,
    manualOverride,
    createdAt: Number(raw.createdAt || now),
    updatedAt: Number(raw.updatedAt || now),
    recognizedAt: Number(raw.recognizedAt || raw.updatedAt || now),
    correctCount: Math.max(0, Number(raw.correctCount || 0)),
    wrongCount: Math.max(0, Number(raw.wrongCount || 0)),
    lastReviewedAt: Number(raw.lastReviewedAt || 0) || null,
    synonyms: listValue(raw.synonyms ?? raw["近义词"]),
    derivatives: listValue(raw.derivatives ?? raw["衍生词"]),
    example:
      exampleEn || exampleZh
        ? { en: exampleEn, zh: exampleZh }
        : null,
    phonetic: normalizeSpaces(raw.phonetic || raw["音标"]),
    collocations: listValue(raw.collocations || raw["搭配"]),
    cefr: normalizeSpaces(raw.cefr || ""),
    topic: normalizeSpaces(raw.topic || ""),
    sourceNote: normalizeSpaces(raw.sourceNote || ""),
    wordbookId: normalizeSpaces(raw.wordbookId || ""),
  };
}

async function importFile(file) {
  if (!file) return;
  elements.importFileInput.disabled = true;
  elements.importStatus.textContent = "正在读取备份文件…";
  try {
    const text = await file.text();
    const extension = file.name.split(".").pop()?.toLowerCase();
    let rawWords = [];
    let rawSessions = [];
    let importedSettings = null;
    let importedProgress = null;
    let importedMarks = null;
    if (extension === "csv" || (!text.trim().startsWith("{") && !text.trim().startsWith("["))) {
      rawWords = parseCsv(text);
    } else {
      const payload = JSON.parse(text);
      rawWords = Array.isArray(payload) ? payload : payload.words;
      rawSessions = Array.isArray(payload?.sessions) ? payload.sessions : [];
      importedSettings =
        payload?.settings && typeof payload.settings === "object" ? payload.settings : null;
      importedProgress =
        payload?.learningProgress && typeof payload.learningProgress === "object"
          ? payload.learningProgress
          : null;
      importedMarks =
        payload?.wordMarks && typeof payload.wordMarks === "object"
          ? payload.wordMarks
          : null;
    }
    if (!Array.isArray(rawWords)) throw new Error("备份中缺少 words 数组。");

    const importedWords = rawWords.map(normalizeImportedWord).filter(Boolean);
    let added = 0;
    let updated = 0;
    let keptManual = 0;
    const updates = [];
    for (const incoming of importedWords) {
      const existing = state.wordMap.get(incoming.key);
      if (existing?.manualOverride && !incoming.manualOverride) {
        keptManual += 1;
        continue;
      }
      if (existing && !incoming.recognized && existing.recognized) {
        keptManual += 1;
        continue;
      }
      updates.push(incoming);
      if (existing) updated += 1;
      else added += 1;
    }
    await db.putWords(updates);

    let sessionCount = 0;
    for (const session of rawSessions.slice(-20)) {
      if (
        session &&
        Number.isFinite(Number(session.total)) &&
        Array.isArray(session.history)
      ) {
        const { id: _ignoredId, ...sessionWithoutId } = session;
        await db.addSession(
          {
            ...sessionWithoutId,
            total: Number(session.total),
            correct: Number(session.correct || 0),
            wrong: Number(session.wrong || 0),
            accuracy: Number(session.accuracy || 0),
            completedAt: Number(session.completedAt || Date.now()),
          },
          20
        );
        sessionCount += 1;
      }
    }

    if (importedSettings) {
      if (Object.hasOwn(MODE_LABELS, importedSettings.mode)) {
        state.settings.mode = importedSettings.mode;
      }
      if (["10", "20", "30", "all"].includes(String(importedSettings.count))) {
        state.settings.count = String(importedSettings.count);
      }
      if (["10", "20", "30"].includes(String(importedSettings.memorizeCount))) {
        state.settings.memorizeCount = String(importedSettings.memorizeCount);
      }
      if (
        ["local", ...SHARED_WORDBOOKS.filter((book) => book.id !== "trending").map((book) => book.id)]
          .includes(importedSettings.wordbook)
      ) {
        state.settings.wordbook = importedSettings.wordbook;
      }
      if (typeof importedSettings.voiceURI === "string") {
        state.settings.voiceURI = importedSettings.voiceURI;
      }
      if (MEMORY_BOOK_IDS.includes(importedSettings.memorizeWordbook)) {
        state.settings.memorizeWordbook = importedSettings.memorizeWordbook;
      }
      const rate = Number(importedSettings.rate);
      if (Number.isFinite(rate)) state.settings.rate = Math.min(1.5, Math.max(0.5, rate));
      if (Array.isArray(importedSettings.checkinDates)) {
        state.settings.checkinDates = [...new Set(
          importedSettings.checkinDates.filter((value) =>
            /^\d{4}-\d{2}-\d{2}$/.test(String(value))
          )
        )].sort().slice(-730);
      }
      await saveSettings();
      applySettingsToForm();
    }

    if (importedProgress) {
      for (const source of MEMORY_BOOK_IDS) {
        const incoming = normalizeLearningMap(importedProgress[source]);
        const existing = state.learningProgress[source] || {};
        for (const [key, item] of Object.entries(incoming)) {
          if (!existing[key] || Number(item.updatedAt) >= Number(existing[key].updatedAt)) {
            existing[key] = item;
          }
        }
        state.learningProgress[source] = existing;
        await persistLearningProgress(source);
      }
    }
    if (importedMarks) {
      for (const source of MEMORY_BOOK_IDS) {
        const incoming = normalizeWordMarks(importedMarks[source]);
        const existing = state.wordMarks[source] || {};
        for (const [key, item] of Object.entries(incoming)) {
          if (!existing[key] || Number(item.updatedAt) >= Number(existing[key].updatedAt)) {
            existing[key] = item;
          }
        }
        state.wordMarks[source] = existing;
        await persistWordMarks(source);
      }
    }

    await loadAllData();
    renderAll();
    renderVoiceOptions(state.speech.voices);
    await reconcileActiveRound();
    elements.importStatus.textContent = `导入完成：新增 ${added} 个，更新 ${updated} 个，保留手动释义 ${keptManual} 个，新增 ${sessionCount} 条成绩记录。`;
    toast("备份导入完成。");
  } catch (error) {
    elements.importStatus.textContent = `导入失败：${error.message}`;
    toast(`导入失败：${error.message}`, "error", 5500);
  } finally {
    elements.importFileInput.disabled = false;
    elements.importFileInput.value = "";
  }
}

function bindEvents() {
  for (const button of $$(".nav-button")) {
    button.addEventListener("click", () => switchView(button.dataset.view));
  }
  elements.accountButton.addEventListener("click", () => {
    if (!state.cloud.configured) {
      elements.loginError.textContent =
        "云同步尚未配置。请管理员先在 cloud-config.js 中填写 Supabase 项目地址和公开密钥。";
      elements.loginError.hidden = false;
    } else {
      elements.loginError.hidden = true;
    }
    renderCloudState(state.cloud.getState());
    elements.accountDialog.showModal();
    setTimeout(() => {
      if (!state.cloud.signedIn) elements.loginEmail.focus();
    }, 30);
  });
  elements.loginForm.addEventListener("submit", handleCloudLogin);
  elements.syncNowButton.addEventListener("click", handleCloudSync);
  elements.logoutButton.addEventListener("click", handleCloudLogout);
  elements.changePasswordForm.addEventListener("submit", handlePasswordChange);
  window.addEventListener("vocab-cloud-applied", async () => {
    if (!state.initialized) return;
    try {
      await reloadAfterCloudChange();
      toast("检测到云端更新，已同步到本机。");
    } catch (error) {
      toast(`应用云端更新失败：${error.message}`, "error", 5500);
    }
  });
  window.addEventListener("hashchange", () => {
    const view = window.location.hash.replace(/^#/, "");
    switchView(view, { updateHash: false });
  });

  elements.recognizeForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await handleLocalImportSubmit(false);
  });
  elements.addSingleButton.addEventListener("click", async () => {
    await handleLocalImportSubmit(true);
  });
  elements.recognizeButton.addEventListener("click", async () => {
    await handleRecognizeSubmit(false);
  });
  elements.clearInputButton.addEventListener("click", () => {
    elements.singleWord.value = "";
    elements.bulkWords.value = "";
    elements.singleWord.focus();
  });
  elements.retryFailedButton.addEventListener("click", retryFailedRecognition);
  elements.checkInButton.addEventListener("click", () => recordCheckin());
  elements.installPwaButton.addEventListener("click", installPwa);
  elements.dismissInstallButton.addEventListener("click", () => {
    try {
      localStorage.setItem("vocab-install-dismissed", "1");
    } catch {
      // Dismiss for the current page even when storage is unavailable.
    }
    hideInstallCard();
  });
  elements.updateAppButton.addEventListener("click", applyAppUpdate);
  elements.aiToggle.addEventListener("change", async () => {
    if (!state.cloud.signedIn) {
      elements.aiToggle.checked = false;
      toast("请先登录指定账号。", "error");
      return;
    }
    state.settings.aiEnabled = elements.aiToggle.checked;
    await saveSettings();
    updateAIAccessUI();
    toast(
      state.settings.aiEnabled
        ? "已开启当前账号的 AI 辅助；密钥仍只保存在服务端。"
        : "已关闭 AI 辅助，本地录入和共同词库不受影响。"
    );
  });

  elements.librarySearch.addEventListener(
    "input",
    debounce(() => {
      state.library.query = elements.librarySearch.value;
      state.library.page = 1;
      renderLibrary();
    }, 180)
  );
  elements.prevPageButton.addEventListener("click", () => {
    state.library.page -= 1;
    renderLibrary();
  });
  elements.nextPageButton.addEventListener("click", () => {
    state.library.page += 1;
    renderLibrary();
  });
  elements.libraryFilterBar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-library-filter]");
    if (!button) return;
    state.library.markFilter = button.dataset.libraryFilter;
    state.library.page = 1;
    renderLibrary();
  });
  elements.wordTableBody.addEventListener("click", handleWordTableAction);
  elements.deleteAllButton.addEventListener("click", deleteAllDataWithDoubleConfirmation);

  elements.sharedBookTabs.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-book-id]");
    if (!button) return;
    state.shared.bookId = button.dataset.bookId;
    state.shared.query = "";
    state.shared.page = 1;
    state.shared.error = "";
    elements.sharedSearch.value = "";
    await ensureSharedPage(state.shared.bookId, 1);
  });
  elements.sharedSearch.addEventListener(
    "input",
    debounce(async () => {
      state.shared.page = 1;
      if (state.shared.markFilter !== "all") {
        state.shared.query = elements.sharedSearch.value;
        renderSharedLibrary();
        return;
      }
      await performSharedSearch(elements.sharedSearch.value);
    }, 160)
  );
  elements.sharedFilterBar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-shared-filter]");
    if (!button) return;
    state.shared.markFilter = button.dataset.sharedFilter;
    state.shared.query = "";
    state.shared.page = 1;
    elements.sharedSearch.value = "";
    renderSharedLibrary();
  });
  elements.sharedWordList.addEventListener("click", (event) => {
    const reload = event.target.closest("[data-reload-book]");
    if (reload) {
      ensureSharedPage(reload.dataset.reloadBook, state.shared.page);
      return;
    }
    const button = event.target.closest("[data-shared-key]");
    if (button && !button.disabled) importSharedWords([button.dataset.sharedKey]);
  });
  elements.sharedImportAllButton.addEventListener("click", () => importSharedWords());
  elements.sharedPrevPageButton.addEventListener("click", async () => {
    if (state.shared.markFilter !== "all") {
      state.shared.page = Math.max(1, state.shared.page - 1);
      renderSharedLibrary();
    } else {
      await ensureSharedPage(state.shared.bookId, Math.max(1, state.shared.page - 1));
    }
    document.querySelector(".shared-browser")?.scrollIntoView({ behavior: "smooth" });
  });
  elements.sharedNextPageButton.addEventListener("click", async () => {
    if (state.shared.markFilter !== "all") {
      state.shared.page += 1;
      renderSharedLibrary();
    } else {
      await ensureSharedPage(state.shared.bookId, state.shared.page + 1);
    }
    document.querySelector(".shared-browser")?.scrollIntoView({ behavior: "smooth" });
  });

  elements.quizMode.addEventListener("change", async () => {
    state.settings.mode = elements.quizMode.value;
    await saveSettings();
    updateQuizPoolCount();
  });
  elements.quizWordbook.addEventListener("change", async () => {
    state.settings.wordbook = elements.quizWordbook.value;
    await saveSettings();
    updateQuizPoolCount();
    if (state.settings.wordbook !== "local") {
      toast("首次使用该词书时会下载并缓存，之后可离线抽背。");
    }
  });
  elements.quizCount.addEventListener("change", async () => {
    state.settings.count = elements.quizCount.value;
    await saveSettings();
  });
  elements.memorizeWordbook.addEventListener("change", async () => {
    state.settings.memorizeWordbook = elements.memorizeWordbook.value;
    await saveSettings();
    updateMemorizeOverview().catch(() => {});
  });
  elements.memorizeCount.addEventListener("change", async () => {
    state.settings.memorizeCount = elements.memorizeCount.value;
    await saveSettings();
  });
  elements.startMemorizeButton.addEventListener("click", startMemorizeSession);
  elements.quickMemorizeButton.addEventListener("click", () => {
    elements.memorizeCount.value = "10";
    state.settings.memorizeCount = "10";
    saveSettings();
    startMemorizeSession();
  });
  elements.speakMemoryWordButton.addEventListener("click", () => {
    const word = state.memorizeSession?.current;
    if (word) speakWord(word.word);
  });
  elements.revealMeaningButton.addEventListener("click", revealMemoryMeaning);
  elements.memoryRatingRow.addEventListener("click", (event) => {
    const button = event.target.closest("[data-memory-rating]");
    if (!button) return;
    rateMemorizeCard(Number(button.dataset.memoryRating));
  });
  elements.memoryStarButton.addEventListener("click", () => {
    const session = state.memorizeSession;
    if (session?.current) {
      toggleWordMark(session.source, session.current.key, "starred");
    }
  });
  elements.memoryFamiliarButton.addEventListener("click", () => {
    const session = state.memorizeSession;
    if (session?.current) {
      toggleWordMark(session.source, session.current.key, "familiar");
    }
  });
  elements.endMemorizeButton.addEventListener("click", endMemorizeSessionEarly);
  elements.memoryAgainButton.addEventListener("click", startMemorizeSession);
  elements.startQuizButton.addEventListener("click", startRegularRound);
  elements.quickStartButton.addEventListener("click", () => {
    elements.quizMode.value = "mixed";
    elements.quizCount.value = "10";
    state.settings.mode = "mixed";
    state.settings.count = "10";
    saveSettings();
    startRegularRound();
  });

  elements.answerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitCurrentAnswer(false);
  });
  elements.skipQuestionButton.addEventListener("click", () => submitCurrentAnswer(true));
  elements.nextQuestionButton.addEventListener("click", advanceQuestion);
  elements.speechRate.addEventListener("input", () => {
    elements.speechRateValue.textContent = Number(elements.speechRate.value).toFixed(2);
  });
  elements.speechRate.addEventListener("change", async () => {
    state.settings.rate = Number(elements.speechRate.value);
    await saveSettings();
  });
  elements.voiceSelect.addEventListener("change", async () => {
    state.settings.voiceURI = elements.voiceSelect.value;
    await saveSettings();
  });
  elements.playAudioButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word);
  });
  elements.replayAudioButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word);
  });
  elements.endRoundButton.addEventListener("click", async () => {
    if (!state.round) return;
    if (window.confirm("提前结束本轮并保存目前已作答的成绩吗？")) {
      await finishActiveRound();
    }
  });
  elements.restartRoundButton.addEventListener("click", startRegularRound);
  elements.reviewWrongButton.addEventListener("click", startWrongReview);

  elements.exportJsonButton.addEventListener("click", exportJson);
  elements.exportCsvButton.addEventListener("click", exportCsv);
  elements.importFileInput.addEventListener("change", () => {
    importFile(elements.importFileInput.files?.[0]);
  });
  elements.deleteEverythingButton.addEventListener("click", deleteAllDataWithDoubleConfirmation);

  elements.editWordForm.addEventListener("submit", saveEditedWord);
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mark-action]");
    if (!button) return;
    toggleWordMark(
      button.dataset.markSource,
      button.dataset.markKey,
      button.dataset.markAction
    ).catch(() => {});
  });
  for (const button of $$("[data-close-dialog]")) {
    button.addEventListener("click", () => {
      const dialog = document.getElementById(button.dataset.closeDialog);
      dialog?.close();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Enter" &&
      state.round?.feedback &&
      !elements.quizCard.hidden &&
      !elements.editWordDialog.open &&
      !elements.accountDialog.open
    ) {
      event.preventDefault();
      advanceQuestion();
    }
  });

  window.addEventListener("online", () => {
    toast("网络已恢复，正在检查识别服务。");
    fetchHealth();
  });
  window.addEventListener("offline", () => {
    renderServiceState();
    toast("网络已断开。已缓存的词库和抽背仍可使用。", "error");
  });
}

async function initialize() {
  bindEvents();
  initializePWA().catch(() => {});
  try {
    await db.openDatabase();
    await loadAllData();
  } catch (error) {
    setFatal(`IndexedDB 初始化失败：${error.message}。请检查浏览器隐私设置或存储空间。`);
    return;
  }
  applySettingsToForm();
  renderDailyExperience();
  renderServiceState();
  renderAIStatus();
  renderAll();
  await initializeSpeech();
  renderVoiceOptions(state.speech.voices);
  state.cloud.subscribe(renderCloudState);
  try {
    await state.cloud.initialize();
  } catch (error) {
    toast(`云同步初始化失败：${error.message}`, "error", 6000);
  }
  await reloadAfterCloudChange();
  await restoreActiveRound();
  await restoreActiveMemorizeSession();
  const requestedView = window.location.hash.replace(/^#/, "") || "library";
  switchView(requestedView, { updateHash: false });
  renderQuiz();
  fetchHealth();
  db.requestPersistentStorage().catch(() => {});
  state.initialized = true;
}

initialize().catch((error) => {
  setFatal(`页面初始化失败：${error.message}`);
  console.error("[app] initialization failed:", error);
});
