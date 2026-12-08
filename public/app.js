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
  DAILY_THEMES,
  themeAfter,
  themeById,
  themeForDate,
} from "./js/themes.js";
import {
  buildRoundQueue,
  buildChoiceOptions,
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
  mode: "choice",
  count: "10",
  studyPhase: "learn",
  memorizeWordbook: "local",
  memorizeCount: "10",
  quizGroupIds: ["all"],
  autoSyncEnabled: true,
  voiceURI: "",
  rate: 0.75,
  aiEnabled: false,
  wordbook: "local",
  checkinDates: [],
};

const MODE_LABELS = {
  choice: "四选一学习",
  review: "回想复习",
  "zh-en": "中文释义 → 英文拼写",
  audio: "听音拼写",
  "en-zh": "英文 → 中文意思",
  mixed: "混合模式",
};

const QUESTION_LABELS = {
  "review-recall": "先回想词义，再评价记忆程度",
  "choice-en-zh": "看英文，选中文",
  "choice-zh-en": "看中文，选英文",
  "choice-audio-zh": "听读音，选释义",
  "choice-audio-spelling": "听读音，选拼写",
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
const THEME_STORAGE_PREFIX = "vocab-theme-day:";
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
  groups: [],
  groupSelection: { add: [], edit: [] },
  sessions: [],
  learningProgress: Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}])),
  wordMarks: Object.fromEntries(MEMORY_BOOK_IDS.map((id) => [id, {}])),
  memorizeSession: null,
  memoryQuick: null,
  learningBatch: null,
  lastMemorizeResult: null,
  memorizeLoading: false,
  settings: { ...DEFAULT_SETTINGS },
  library: {
    query: "",
    page: 1,
    pageSize: 20,
    markFilter: "all",
    groupFilter: "all",
    selectedKeys: new Set(),
    showGroups: true,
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
  aiHealth: null,
  aiHealthError: "",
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
  theme: {
    dateKey: "",
    dailyId: "",
    activeId: "",
    pendingDateKey: "",
  },
  initialized: false,
};

const elements = {
  fatalBanner: $("#fatalBanner"),
  serviceState: $("#serviceState"),
  serviceStateText: $("#serviceStateText"),
  accountButton: $("#accountButton"),
  profileNavButton: $("#profileNavButton"),
  moreNav: $("#moreNav"),
  myAccountName: $("#myAccountName"),
  myCloudStatus: $("#myCloudStatus"),
  myLibraryButton: $("#myLibraryButton"),
  myGroupsButton: $("#myGroupsButton"),
  myStatsButton: $("#myStatsButton"),
  myDataButton: $("#myDataButton"),
  myThemeButton: $("#myThemeButton"),
  mySyncButton: $("#mySyncButton"),
  themeButton: $("#themeButton"),
  themeBackdropImage: $("#themeBackdropImage"),
  themeDialog: $("#themeDialog"),
  themePreviewGrid: $("#themePreviewGrid"),
  shuffleThemeButton: $("#shuffleThemeButton"),
  restoreThemeButton: $("#restoreThemeButton"),
  themeAttribution: $("#themeAttribution"),
  cloudSetupNotice: $("#cloudSetupNotice"),
  cloudSetupText: $("#cloudSetupText"),
  syncConflictBanner: $("#syncConflictBanner"),
  syncConflictText: $("#syncConflictText"),
  conflictKeepLocal: $("#conflictKeepLocal"),
  conflictUseCloud: $("#conflictUseCloud"),
  conflictMerge: $("#conflictMerge"),
  aiNotice: $("#aiNotice"),
  aiToggle: $("#aiToggle"),
  aiAccessHint: $("#aiAccessHint"),
  dailyThemeLabel: $("#dailyThemeLabel"),
  dailyDateLabel: $("#dailyDateLabel"),
  checkinWeek: $("#checkinWeek"),
  checkinStreak: $("#checkinStreak"),
  checkInButton: $("#checkInButton"),
  heroArt: $(".hero-art"),
  homeGreeting: $("#homeGreeting"),
  homeGroupLabel: $("#homeGroupLabel"),
  homeLearnCard: $("#homeLearnCard"),
  homeReviewCard: $("#homeReviewCard"),
  homeLearnCount: $("#homeLearnCount"),
  homeLearnDetail: $("#homeLearnDetail"),
  homeReviewCount: $("#homeReviewCount"),
  homeReviewDetail: $("#homeReviewDetail"),
  homeStreak: $("#homeStreak"),
  startLearningButton: $("#startLearningButton"),
  chooseGroupButton: $("#chooseGroupButton"),
  homeLibraryButton: $("#homeLibraryButton"),
  resumeLearningButton: $("#resumeLearningButton"),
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
  libraryGroupFilter: $("#libraryGroupFilter"),
  manageGroupsButton: $("#manageGroupsButton"),
  toggleGroupTags: $("#toggleGroupTags"),
  clearLibraryFilters: $("#clearLibraryFilters"),
  bulkGroupBar: $("#bulkGroupBar"),
  bulkSelectionCount: $("#bulkSelectionCount"),
  bulkGroupSelect: $("#bulkGroupSelect"),
  bulkAddGroupButton: $("#bulkAddGroupButton"),
  bulkRemoveGroupButton: $("#bulkRemoveGroupButton"),
  bulkMoveGroupButton: $("#bulkMoveGroupButton"),
  bulkClearSelectionButton: $("#bulkClearSelectionButton"),
  selectAllWords: $("#selectAllWords"),
  wordTableBody: $("#wordTableBody"),
  libraryEmpty: $("#libraryEmpty"),
  pagination: $("#pagination"),
  pageInfo: $("#pageInfo"),
  prevPageButton: $("#prevPageButton"),
  nextPageButton: $("#nextPageButton"),
  deleteAllButton: $("#deleteAllButton"),
  quizMode: $("#quizMode"),
  studyPhaseTabs: $("#studyPhaseTabs"),
  quizWordbook: $("#quizWordbook"),
  quizWordbookStatus: $("#quizWordbookStatus"),
  quizCount: $("#quizCount"),
  startQuizButton: $("#startQuizButton"),
  quickStartButton: $("#quickStartButton"),
  quizPoolCount: $("#quizPoolCount"),
  learningSummary: $("#learningSummary"),
  learnNewCount: $("#learnNewCount"),
  learnReinforcementCount: $("#learnReinforcementCount"),
  learnQueueTotal: $("#learnQueueTotal"),
  learnMasteredCount: $("#learnMasteredCount"),
  quizScopeSection: $("#quizScopeSection"),
  quizGroupPicker: $("#quizGroupPicker"),
  classifyScopeLabel: $("#classifyScopeLabel"),
  classificationGroupList: $("#classificationGroupList"),
  classifyBackHomeButton: $("#classifyBackHomeButton"),
  classifyLibraryButton: $("#classifyLibraryButton"),
  quizStageMount: $("#quizStageMount"),
  quizBackClassifyButton: $("#quizBackClassifyButton"),
  quizBackHomeButton: $("#quizBackHomeButton"),
  quizTopClassifyButton: $("#quizTopClassifyButton"),
  quizTopHomeButton: $("#quizTopHomeButton"),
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
  memoryQuickChoices: $("#memoryQuickChoices"),
  memoryQuickFeedback: $("#memoryQuickFeedback"),
  speakMemoryWordButton: $("#speakMemoryWordButton"),
  revealMeaningButton: $("#revealMeaningButton"),
  memoryDetails: $("#memoryDetails"),
  memoryMeanings: $("#memoryMeanings"),
  memorySynonyms: $("#memorySynonyms"),
  memoryDerivatives: $("#memoryDerivatives"),
  memoryExample: $("#memoryExample"),
  memoryExampleEn: $("#memoryExampleEn"),
  memoryExampleZh: $("#memoryExampleZh"),
  memoryHint: $("#memoryHint"),
  memoryDifference: $("#memoryDifference"),
  memoryRatingRow: $(".memory-rating-row"),
  memoryStarButton: $("#memoryStarButton"),
  memoryFamiliarButton: $("#memoryFamiliarButton"),
  memoryResultTotal: $("#memoryResultTotal"),
  memoryResultAgain: $("#memoryResultAgain"),
  memoryResultHard: $("#memoryResultHard"),
  memoryResultGood: $("#memoryResultGood"),
  memoryAgainButton: $("#memoryAgainButton"),
  memoryTestButton: $("#memoryTestButton"),
  prevMemoryButton: $("#prevMemoryButton"),
  nextMemoryButton: $("#nextMemoryButton"),
  endMemorizeButton: $("#endMemorizeButton"),
  voiceSelect: $("#voiceSelect"),
  voiceUsButton: $("#voiceUsButton"),
  voiceUkButton: $("#voiceUkButton"),
  speechRate: $("#speechRate"),
  speechRateValue: $("#speechRateValue"),
  speechSupportLabel: $("#speechSupportLabel"),
  speechWarning: $("#speechWarning"),
  quizEmptyState: $("#quizEmptyState"),
  quizCard: $("#quizCard"),
  roundResult: $("#roundResult"),
  quizModeLabel: $("#quizModeLabel"),
  quizProgressLabel: $("#quizProgressLabel"),
  quizUndoButton: $("#quizUndoButton"),
  quizStarButton: $("#quizStarButton"),
  quizSpellingButton: $("#quizSpellingButton"),
  quizFamiliarButton: $("#quizFamiliarButton"),
  quizReplayMenuButton: $("#quizReplayMenuButton"),
  quizReportButton: $("#quizReportButton"),
  quizSkipMenuButton: $("#quizSkipMenuButton"),
  quizBackGroupMenuButton: $("#quizBackGroupMenuButton"),
  quizStepProgress: $("#quizStepProgress"),
  questionKicker: $("#questionKicker"),
  questionPrompt: $("#questionPrompt"),
  audioControls: $("#audioControls"),
  playAudioButton: $("#playAudioButton"),
  replayAudioButton: $("#replayAudioButton"),
  quizSpeedControls: $("#quizSpeedControls"),
  quizSpeechRate: $("#quizSpeechRate"),
  slowReplayButton: $("#slowReplayButton"),
  answerChoices: $("#answerChoices"),
  reviewRatingControls: $("#reviewRatingControls"),
  choiceSkipRow: $("#choiceSkipRow"),
  choiceSkipButton: $("#choiceSkipButton"),
  answerForm: $("#answerForm"),
  answerInput: $("#answerInput"),
  submitAnswerButton: $("#submitAnswerButton"),
  skipQuestionButton: $("#skipQuestionButton"),
  answerFeedback: $("#answerFeedback"),
  answerHint: $("#answerHint"),
  feedbackIcon: $("#feedbackIcon"),
  feedbackTitle: $("#feedbackTitle"),
  feedbackAnswer: $("#feedbackAnswer"),
  feedbackDetails: $("#feedbackDetails"),
  nextQuestionButton: $("#nextQuestionButton"),
  feedbackAgainButton: $("#feedbackAgainButton"),
  endRoundButton: $("#endRoundButton"),
  resultAccuracy: $("#resultAccuracy"),
  resultTotal: $("#resultTotal"),
  resultCorrect: $("#resultCorrect"),
  resultWrong: $("#resultWrong"),
  resultLearningSummary: $("#resultLearningSummary"),
  resultWrongList: $("#resultWrongList"),
  resultScope: $("#resultScope"),
  restartRoundButton: $("#restartRoundButton"),
  startBatchTestButton: $("#startBatchTestButton"),
  reviewWrongButton: $("#reviewWrongButton"),
  resultHomeButton: $("#resultHomeButton"),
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
  addGroupPicker: $("#addGroupPicker"),
  editGroupPicker: $("#editGroupPicker"),
  groupsDialog: $("#groupsDialog"),
  createGroupForm: $("#createGroupForm"),
  newGroupName: $("#newGroupName"),
  groupManageList: $("#groupManageList"),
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
  autoSyncToggle: $("#autoSyncToggle"),
  logoutButton: $("#logoutButton"),
  sharedBookTabs: $("#sharedBookTabs"),
  sharedSearch: $("#sharedSearch"),
  sharedFilterBar: $("#sharedFilterBar"),
  sharedImportAllButton: $("#sharedImportAllButton"),
  sharedBookTitle: $("#sharedBookTitle"),
  sharedBookShortTitle: $("#sharedBookShortTitle"),
  sharedBookDescription: $("#sharedBookDescription"),
  sharedBookSource: $("#sharedBookSource"),
  sharedDifficulty: $("#sharedDifficulty"),
  sharedExam: $("#sharedExam"),
  sharedJoinStatus: $("#sharedJoinStatus"),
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

function manualThemeForDate(dateKey) {
  try {
    return themeById(localStorage.getItem(`${THEME_STORAGE_PREFIX}${dateKey}`));
  } catch {
    return null;
  }
}

function preloadTheme(theme) {
  if (!theme) return;
  const preload = () => {
    const image = new Image();
    image.src = new URL(
      globalThis.matchMedia?.("(max-width: 820px)")?.matches
        ? theme.backgroundMobile
        : theme.backgroundDesktop,
      document.baseURI
    ).href;
  };
  if (typeof globalThis.requestIdleCallback === "function") {
    globalThis.requestIdleCallback(preload, { timeout: 2500 });
  } else {
    globalThis.setTimeout(preload, 800);
  }
}

function renderThemeDialog() {
  clearElement(elements.themePreviewGrid);
  const previewUsesMobile =
    globalThis.matchMedia?.("(max-width: 820px)")?.matches;
  for (const theme of DAILY_THEMES) {
    const button = element("button", "theme-preview-card");
    button.type = "button";
    button.dataset.themeId = theme.id;
    button.classList.toggle("is-active", theme.id === state.theme.activeId);
    button.style.setProperty(
      "--preview-image",
      `url("${new URL(
        previewUsesMobile ? theme.backgroundMobile : theme.backgroundDesktop,
        document.baseURI
      ).href}")`
    );
    button.style.setProperty("--preview-accent", theme.accentColor);
    button.style.setProperty("--preview-title", theme.titleColor);
    button.setAttribute(
      "aria-label",
      `${theme.name}，${theme.category}，${theme.attribution.author} 摄影`
    );
    button.append(
      element("strong", "", theme.name),
      element("span", "", theme.id === state.theme.dailyId ? "今日默认" : "预览")
    );
    elements.themePreviewGrid.append(button);
  }
  const active = themeById(state.theme.activeId);
  clearElement(elements.themeAttribution);
  if (active) {
    elements.themeAttribution.append(document.createTextNode("素材："));
    const link = element("a", "", active.attribution.author);
    link.href = active.attribution.source;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const licenseLink = element("a", "", "查看授权");
    licenseLink.href = active.attribution.licenseUrl;
    licenseLink.target = "_blank";
    licenseLink.rel = "noopener noreferrer";
    elements.themeAttribution.append(
      link,
      document.createTextNode(
        ` · ${active.location} · ${active.attribution.license}`
      ),
      document.createTextNode(" · "),
      licenseLink
    );
  }
}

function applyTheme(theme, { manual = false, persistPreference = true } = {}) {
  if (!theme) return;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const focused = document.activeElement;
  state.theme.activeId = theme.id;
  document.body.dataset.theme = theme.id;
  document.body.dataset.themeStyle = theme.decoration;
  document.body.style.setProperty("--theme-fallback", theme.fallbackColor);
  document.body.style.setProperty(
    "--theme-fallback-gradient",
    theme.fallbackGradient || theme.fallbackColor
  );
  document.body.style.setProperty("--theme-card", theme.cardColor);
  document.body.style.setProperty("--theme-title", theme.titleColor);
  document.body.style.setProperty("--theme-text", theme.textColor);
  document.body.style.setProperty("--theme-muted", theme.mutedColor);
  document.body.style.setProperty("--theme-accent", theme.accentColor);
  document.body.style.setProperty("--theme-accent-text", theme.accentText);
  document.body.style.setProperty("--home-overlay", theme.homeOverlay || "");
  document.body.style.setProperty("--theme-focus-desktop", theme.desktopFocus || "center");
  document.body.style.setProperty("--theme-focus-mobile", theme.mobileFocus || "center");
  elements.themeBackdropImage.hidden = false;
  elements.themeBackdropImage.classList.remove("is-loaded");
  elements.themeBackdropImage.onload = () => {
    elements.themeBackdropImage.classList.add("is-loaded");
  };
  elements.themeBackdropImage.onerror = () => {
    elements.themeBackdropImage.hidden = true;
  };
  const background =
    globalThis.matchMedia?.("(max-width: 820px)")?.matches
      ? theme.backgroundMobile
      : theme.backgroundDesktop;
  elements.themeBackdropImage.src = new URL(background, document.baseURI).href;
  elements.heroArt.onerror = () => {
    elements.heroArt.onerror = null;
    elements.heroArt.src = new URL("art/journey-landscape.svg", document.baseURI).href;
  };
  elements.heroArt.src = new URL(background, document.baseURI).href;
  elements.heroArt.style.objectPosition = "";
  elements.themeBackdropImage.style.objectPosition = "";
  elements.dailyThemeLabel.textContent = theme.name;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = theme.fallbackColor;

  if (manual && persistPreference) {
    try {
      localStorage.setItem(
        `${THEME_STORAGE_PREFIX}${state.theme.dateKey}`,
        theme.id
      );
    } catch {
      // Theme still applies for the current page.
    }
  }
  renderThemeDialog();
  preloadTheme(themeAfter(theme.id));
  requestAnimationFrame(() => {
    if (focused && document.contains(focused) && typeof focused.focus === "function") {
      focused.focus({ preventScroll: true });
    }
    if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
      window.scrollTo({ left: scrollX, top: scrollY, behavior: "auto" });
    }
  });
}

function activateThemeForDate(dateKey, { manual = false } = {}) {
  state.theme.dateKey = dateKey;
  state.theme.dailyId = themeForDate(dateKey).id;
  const chosen = manualThemeForDate(dateKey);
  applyTheme(chosen || themeForDate(dateKey), {
    manual: false,
    persistPreference: false,
  });
}

function checkDailyTheme() {
  const todayKey = localDateKey();
  if (todayKey === state.theme.dateKey) return;
  if (state.round || state.memorizeSession) {
    state.theme.pendingDateKey = todayKey;
    return;
  }
  activateThemeForDate(todayKey);
}

function applyPendingThemeIfIdle() {
  if (!state.theme.pendingDateKey || state.round || state.memorizeSession) return;
  activateThemeForDate(state.theme.pendingDateKey);
  state.theme.pendingDateKey = "";
}

function initializeDailyTheme() {
  activateThemeForDate(localDateKey());
  setInterval(checkDailyTheme, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkDailyTheme();
  });
}

function renderDailyExperience() {
  const today = new Date();
  elements.dailyDateLabel.textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(today);
  const active = themeById(state.theme.activeId) || themeForDate(localDateKey());
  applyTheme(active, { persistPreference: false });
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

function normalizeGroupIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item || "").trim()).filter(Boolean))];
}

function normalizeGroups(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const groups = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id || "").trim();
    const name = normalizeSpaces(item.name).slice(0, 30);
    const nameKey = name.toLocaleLowerCase("zh-CN");
    if (!id || !name || seen.has(nameKey)) continue;
    seen.add(nameKey);
    groups.push({
      id,
      name,
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: Number(item.updatedAt) || Date.now(),
    });
  }
  return groups;
}

async function loadLibraryGroups() {
  state.groups = normalizeGroups(await db.getSetting("libraryGroups", []));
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
  const [words, sessions, savedSettings, savedBatch] = await Promise.all([
    db.getAllWords(),
    db.getAllSessions(20),
    db.getSetting("userSettings", DEFAULT_SETTINGS),
    db.getSetting("learningBatch", null),
  ]);
  await loadLearningProgress();
  await loadWordMarks();
  await loadLibraryGroups();
  state.words = words;
  state.words = state.words.map((word) => ({
    ...word,
    groupIds: normalizeGroupIds(word.groupIds),
    correctCount: Math.max(0, Number(word.correctCount || 0)),
    wrongCount: Math.max(0, Number(word.wrongCount || 0)),
    errorCount: Math.max(0, Number(word.errorCount || word.wrongCount || 0)),
    sessionErrorCount: Math.max(0, Number(word.sessionErrorCount || 0)),
    consecutiveErrors: Math.max(
      0,
      Number(word.consecutiveErrors || word.wrongStreak || 0)
    ),
    reinforcementCorrectStreak: Math.max(
      0,
      Number(word.reinforcementCorrectStreak || 0)
    ),
    repeatWrongOptionCount: Math.max(
      0,
      Number(word.repeatWrongOptionCount || 0)
    ),
    correctStreak: Math.max(0, Number(word.correctStreak || 0)),
    wrongStreak: Math.max(0, Number(word.wrongStreak || 0)),
    lastResult:
      word.lastResult === "correct" ||
      word.lastResult === "wrong" ||
      word.lastResult === "hard"
      ? word.lastResult
      : "",
    lastAnsweredAt: Number(word.lastAnsweredAt || word.lastReviewedAt || 0) || null,
    answerHistory: Array.isArray(word.answerHistory) ? word.answerHistory.slice(-40) : [],
    reviewSchemaVersion: 2,
  }));
  state.sessions = sessions;
  state.settings = {
    ...DEFAULT_SETTINGS,
    ...(savedSettings && typeof savedSettings === "object" ? savedSettings : {}),
  };
  if (!Object.hasOwn(MODE_LABELS, state.settings.mode)) state.settings.mode = "choice";
  if (!["10", "15", "20"].includes(String(state.settings.count))) {
    state.settings.count = "10";
  }
  if (state.settings.studyPhase === "new" || state.settings.studyPhase === "wrong") {
    state.settings.studyPhase = "learn";
  }
  if (!["learn", "review"].includes(state.settings.studyPhase)) {
    state.settings.studyPhase = "learn";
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
  state.settings.rate = Math.min(1.5, Math.max(0.5, Number(state.settings.rate) || 0.75));
  state.settings.aiEnabled = state.settings.aiEnabled === true;
  state.settings.autoSyncEnabled = state.settings.autoSyncEnabled !== false;
  state.settings.quizGroupIds = normalizeGroupIds(state.settings.quizGroupIds);
  if (!state.settings.quizGroupIds.length) state.settings.quizGroupIds = ["all"];
  state.settings.checkinDates = Array.isArray(state.settings.checkinDates)
    ? [...new Set(
        state.settings.checkinDates.filter((value) =>
          /^\d{4}-\d{2}-\d{2}$/.test(String(value))
        )
      )].sort().slice(-730)
    : [];
  state.cloud.setAutoSyncEnabled(state.settings.autoSyncEnabled);
  state.learningBatch =
    savedBatch && Array.isArray(savedBatch.keys) && savedBatch.keys.length
      ? savedBatch
      : null;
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
  renderStudyPhase();
  elements.quizSpeechRate.value = String(state.settings.rate);
  for (const button of $$("[data-quiz-rate]")) {
    button.classList.toggle(
      "button-secondary",
      Number(button.dataset.quizRate) === Number(state.settings.rate)
    );
    button.classList.toggle(
      "button-quiet",
      Number(button.dataset.quizRate) !== Number(state.settings.rate)
    );
  }
}

async function fetchHealth() {
  if (!navigator.onLine) {
    state.healthError = true;
    state.aiConfigured = false;
    state.aiHealth = null;
    state.aiHealthError = "当前没有网络连接。";
    renderServiceState();
    return;
  }
  try {
    const data = await state.cloud.healthCheck();
    state.aiHealth = data;
    state.aiConfigured = Boolean(data.aiConfigured);
    state.aiHealthError =
      data.error?.message ||
      (data.aiConfigured ? "" : "AI 服务尚未配置。");
    state.healthError = false;
    const reportedBatchSize = state.cloud.signedIn
      ? data.batchSize
      : data.guestBatchSize || data.batchSize;
    if (Number.isFinite(Number(reportedBatchSize))) {
      state.recognitionBatchSize = Math.min(20, Math.max(1, Number(reportedBatchSize)));
    }
    if (Number.isFinite(Number(data.maxInputChars))) {
      state.maxInputChars = Math.min(160, Math.max(20, Number(data.maxInputChars)));
    }
  } catch (error) {
    state.aiConfigured = false;
    state.aiHealth = null;
    state.aiHealthError = error.message || "AI 服务不可达。";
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
    elements.serviceStateText.textContent = "本地";
  } else if (cloud.status === "syncing") {
    elements.serviceState.classList.add("is-syncing");
    elements.serviceStateText.textContent = cloud.syncProgress
      ? `同步 ${cloud.syncProgress.completed}/${cloud.syncProgress.total}`
      : "同步中";
  } else if (cloud.status === "error") {
    elements.serviceState.classList.add("is-error");
    elements.serviceStateText.textContent = "同步失败";
  } else if (cloud.status === "conflict") {
    elements.serviceState.classList.add("is-error");
    elements.serviceStateText.textContent = "需要处理";
  } else if (cloud.status === "offline") {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "离线";
  } else if (cloud.status === "local") {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "已保存到本地";
  } else if (cloud.signedIn && cloud.status === "synced") {
    elements.serviceState.classList.add("is-online");
    elements.serviceStateText.textContent = "已同步";
  } else if (cloud.signedIn) {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "等待同步";
  } else {
    elements.serviceState.classList.add("is-local");
    elements.serviceStateText.textContent = "本地";
  }
}

function renderCloudState(cloud) {
  renderServiceState();
  renderMy();
  const conflict = cloud.conflicts?.[0];
  elements.syncConflictBanner.hidden = !conflict;
  if (conflict) {
    elements.syncConflictText.textContent = `同步冲突：${conflict.recordKey}`;
  }
  elements.cloudSetupNotice.hidden = cloud.configured;
  if (cloud.configError) {
    elements.cloudSetupText.textContent = cloud.configError;
  } else {
    elements.cloudSetupText.textContent =
      "数据仅保存在本机";
  }
  elements.accountButton.textContent = cloud.signedIn ? "管理账户" : "登录或注册";
  elements.accountButton.title = cloud.signedIn
    ? `已登录：${cloud.user?.email || "账户"}`
    : "登录或管理本机数据";
  elements.loginPane.hidden = cloud.signedIn;
  elements.accountPane.hidden = !cloud.signedIn;
  elements.loginButton.disabled = cloud.syncing || !cloud.configured;
  elements.syncNowButton.disabled = cloud.syncing;
  elements.autoSyncToggle.checked = state.settings.autoSyncEnabled;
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
    elements.accountSyncDetail.textContent = "同步中…";
  } else if (cloud.error) {
    elements.accountSyncDetail.textContent = cloud.error;
  } else if (cloud.lastSyncAt) {
    elements.accountSyncDetail.textContent = `同步：${formatDate(cloud.lastSyncAt)}`;
  } else {
    elements.accountSyncDetail.textContent = "自动同步";
  }
  updateAIAccessUI();
}

function renderMy() {
  const cloud = state.cloud.getState();
  if (elements.myAccountName) {
    elements.myAccountName.textContent = cloud.user?.email || "未登录";
  }
  if (elements.myCloudStatus) {
    const labels = {
      guest: "数据保存在本机",
      syncing: "正在同步",
      synced: "已同步",
      error: "同步失败",
      offline: "当前离线",
      local: "已保存到本地",
      unconfigured: "云同步未配置",
    };
    elements.myCloudStatus.textContent = labels[cloud.status] || "等待同步";
  }
  if (elements.mySyncButton) {
    elements.mySyncButton.disabled = !cloud.signedIn || cloud.syncing;
  }
}

function updateAIAccessUI() {
  const cloud = state.cloud.getState();
  const endpointAvailable = state.aiConfigured === true;
  const accountAvailable =
    endpointAvailable &&
    cloud.signedIn &&
    state.aiHealth?.authorized === true &&
    state.aiHealth?.aiAvailable === true;
  const canToggle = accountAvailable && !state.recognizing;
  elements.aiToggle.disabled = !canToggle;
  elements.aiToggle.checked = canToggle && state.settings.aiEnabled === true;
  if (!endpointAvailable) {
    elements.aiAccessHint.textContent = state.aiHealthError || "服务不可达";
  } else if (!cloud.signedIn) {
    elements.aiAccessHint.textContent = "登录后可用";
  } else if (state.aiHealth?.authorized === false) {
    elements.aiAccessHint.textContent = "当前账号无 AI 权限";
  } else if (state.aiHealth?.error?.message) {
    elements.aiAccessHint.textContent = state.aiHealth.error.message;
  } else if (Number(state.aiHealth?.quota?.remaining) === 0) {
    elements.aiAccessHint.textContent = "今日 AI 额度已用完";
  } else if (state.aiHealth?.aiAvailable === false) {
    elements.aiAccessHint.textContent = "AI 服务不可用";
  } else if (state.settings.aiEnabled) {
    elements.aiAccessHint.textContent = "已开启";
  } else {
    elements.aiAccessHint.textContent = "已关闭";
  }
  elements.recognizeButton.disabled =
    state.recognizing ||
    !accountAvailable ||
    !state.settings.aiEnabled;
  elements.recognizeButton.title = !endpointAvailable
    ? state.aiHealthError || "AI 服务不可达"
    : !cloud.signedIn
      ? "请先登录指定账号"
      : state.aiHealth?.authorized === false
        ? "当前账号没有 AI 使用权限"
        : state.aiHealth?.error?.message
          ? state.aiHealth.error.message
        : Number(state.aiHealth?.quota?.remaining) === 0
          ? "今天的 AI 额度已用完"
    : !state.settings.aiEnabled
      ? "请先开启 AI"
      : "AI 识别英文";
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
    await fetchHealth();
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
  } catch (error) {
    toast(error.message, "error", 5200);
  } finally {
    elements.syncNowButton.disabled = false;
    renderCloudState(state.cloud.getState());
  }
}

async function handleConflictChoice(choice) {
  const conflict = state.cloud.getState().conflicts?.[0];
  if (!conflict) return;
  elements.syncConflictBanner.hidden = true;
  try {
    await state.cloud.resolveConflict(conflict.id, choice);
    await reloadAfterCloudChange();
  } catch (error) {
    toast(`冲突处理失败：${error.message}`, "error", 5200);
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

function speakWord(word, { quiet = false, rate = state.settings.rate } = {}) {
  const result = state.speech.speak(word, {
    voiceURI: state.settings.voiceURI,
    rate,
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
  const target = ["home", "library", "shared", "memorize", "study", "quiz", "stats", "data", "my"].includes(view)
    ? view
    : "home";
  if (target === "quiz" && !state.round && !state.lastResult) {
    switchView("study", { updateHash });
    return;
  }
  document.body.dataset.view = target;
  if (elements.moreNav) elements.moreNav.open = false;
  const navTarget =
    target === "quiz"
      ? "study"
      : ["library", "stats", "data"].includes(target)
        ? "my"
        : target;
  for (const button of $$(".nav-button")) {
    button.classList.toggle("is-active", button.dataset.view === navTarget);
  }
  for (const section of $$(".app-view")) {
    const active = section.id === `view-${target}`;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  }
  if (updateHash && window.location.hash !== `#${target}`) {
    history.pushState(null, "", `#${target}`);
  }
  if (target === "home") renderHome();
  if (target === "memorize") {
    renderMemorize();
    updateMemorizeOverview().catch(() => {});
  }
  if (target === "study") {
    renderStudyPhase();
    renderGroupControls();
    renderClassificationGroups();
    updateQuizPoolCount();
  }
  if (target === "quiz") renderQuiz();
  if (target === "shared") {
    renderSharedLibrary();
    if (!loadedSharedWords(state.shared.bookId)) ensureSharedBook().catch(() => {});
  }
  if (target === "stats") renderStats();
  if (target === "my") renderMy();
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
    ? "识别中…"
    : "AI 识别";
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
        ? `识别 ${completed + 1} / ${run.total}`
        : "正在完成…";
  } else if (run.failures.length) {
    elements.recognitionTitle.textContent = "识别部分完成";
    elements.recognitionMessage.textContent = `完成 ${run.completed} / ${run.total}，失败 ${run.failures.length} 个`;
  } else if (run.total > 0) {
    elements.recognitionTitle.textContent = "识别完成";
    const cacheText = run.cached ? `缓存 ${run.cached} 个` : "";
    const unresolved = run.unrecognized.length
      ? ` 未识别 ${run.unrecognized.length} 个`
      : "";
    const quotaText = state.aiQuota
      ? ` 今日 ${state.aiQuota.used} / ${state.aiQuota.limit}`
      : "";
    elements.recognitionMessage.textContent =
      `${cacheText}${unresolved}${quotaText}`.trim() || "完成";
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
    throw new ApiError("当前没有开启 AI 辅助释义。", {
      code: "AI_DISABLED",
      retryable: false,
      status: 403,
    });
  }
  try {
    const data = await state.cloud.recognizeWords(entries.map((entry) => entry.word));
    if (data.quota) {
      state.aiQuota = data.quota;
      state.aiHealth = {
        ...(state.aiHealth || {}),
        quota: {
          used: Number(data.quota.used || 0),
          remaining: Math.max(
            0,
            Number(data.quota.limit || 0) - Number(data.quota.used || 0)
          ),
          limit: Number(data.quota.limit || 0),
        },
      };
      updateAIAccessUI();
    }
    return data.items;
  } catch (error) {
    if (error.code === "AI_DAILY_LIMIT") {
      state.aiHealth = {
        ...(state.aiHealth || {}),
        aiAvailable: false,
        quota: { ...(state.aiHealth?.quota || {}), remaining: 0 },
      };
      updateAIAccessUI();
    }
    if (error.code === "INVALID_SESSION" || error.status === 401) {
      await fetchHealth();
    }
    if (error instanceof ApiError) throw error;
    throw new ApiError(error.message || "AI 服务暂时不可用。", {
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
  const trace = [error.code, error.requestId].filter(Boolean).join(" · ");
  run.failures.push({
    key: entry.key,
    word: entry.word,
    message: `${error.message || "识别失败。"}${trace ? `（${trace}）` : ""}`,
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
    groupIds: [
      ...new Set([
        ...normalizeGroupIds(current?.groupIds),
        ...state.groupSelection.add,
      ]),
    ],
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
  elements.localImportButton.textContent = busy ? "校验中…" : "保存";
}

function renderLocalValidationProgress(current, total, word) {
  const percent = total ? Math.round((current / total) * 100) : 0;
  elements.recognitionPanel.hidden = false;
  elements.recognitionTitle.textContent = "校验释义";
  elements.recognitionCounter.textContent = `${current} / ${total}`;
  elements.recognitionProgress.setAttribute("aria-valuenow", String(percent));
  elements.recognitionProgress.firstElementChild.style.width = `${percent}%`;
  elements.recognitionMessage.textContent = `校验“${word}”`;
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
    elements.recognitionTitle.textContent = "保存失败";
    elements.recognitionCounter.textContent = "0 / 1";
    elements.recognitionMessage.textContent = error;
    elements.failureList.hidden = true;
    return;
  }

  elements.recognitionTitle.textContent =
    failureCount || mismatches.length
      ? savedCount
        ? "部分保存"
        : "释义错误"
      : "保存完成";
  elements.recognitionCounter.textContent = `${savedCount} / ${processedCount || 0}`;
  const ignoredText = duplicateCount ? ` 重复 ${duplicateCount} 个` : "";
  const pendingText = unhandled.length
    ? ` 格式错误 ${unhandled.length} 行`
    : "";
  const mismatchText = mismatches.length
    ? ` 释义不匹配 ${mismatches.length} 个`
    : "";
  const unverifiedText = unverifiedCount
    ? ` 未校验 ${unverifiedCount} 个`
    : "";
  const savedText = savedCount
    ? `已保存 ${savedCount} 个`
    : "未保存";
  elements.recognitionMessage.textContent =
    `${savedText}${mismatchText}${unverifiedText}${ignoredText}${pendingText}`.trim();
  elements.failureList.hidden = failureCount === 0;
  for (const mismatch of mismatches) {
    elements.failureList.append(
      element(
        "div",
        "failure-item",
        `${mismatch.entry.rawLine}：释义不符，建议“${formatMeanings(
          mismatch.reference.word.meanings
        )}”`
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
      message: "缺少中文",
    })),
    ...parsed.invalid,
  ];

  if (!parsed.local.length) {
    renderLocalImportStatus({
      savedCount: 0,
      unhandled,
      duplicateCount: parsed.duplicates.length,
      error: unhandled.length
        ? "请补充中文释义。"
        : "请输入词对。",
    });
    toast("请补充中文释义。", "error");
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
          ? `释义未通过 ${mismatches.length} 个`
          : "没有可保存的词条。",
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
        groupIds: [
          ...new Set([
            ...normalizeGroupIds(existing?.groupIds),
            ...state.groupSelection.add,
          ]),
        ],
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
      toast(`已保存 ${records.length} 个词条。`);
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
  renderGroupControls();
  renderHome();
  renderLibrary();
  renderSharedLibrary();
  renderStats();
  updateQuizPoolCount();
  renderQuiz();
  renderMemorize();
  updateAIAccessUI();
  renderCheckin();
}

function todayLearnedKeys() {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const keys = new Set();
  for (const session of state.sessions) {
    for (const item of session.history || []) {
      if (Number(item.answeredAt || session.completedAt || 0) >= todayStart.getTime()) {
        keys.add(item.key);
      }
    }
  }
  for (const item of state.round?.history || []) {
    keys.add(item.key);
  }
  for (const item of state.memorizeSession?.results || []) {
    keys.add(item.key);
  }
  return keys;
}

function renderHome() {
  const hour = new Date().getHours();
  elements.homeGreeting.textContent =
    hour < 12
      ? "Good morning. Ready for today’s words?"
      : hour < 18
        ? "Good afternoon. Take one word at a time."
        : "Good evening. End the day with a few words.";
  elements.homeGroupLabel.textContent = selectedQuizScopeLabel();
  const homeReadyWords = eligibleQuizWords(state.words).filter(
    (word) =>
      !state.wordMarks.local?.[word.key]?.familiar && wordMatchesQuizScope(word)
  );
  const homeBuckets = learningPhaseBuckets(homeReadyWords);
  const homeReviewCount = studyPhaseWords(homeReadyWords, "review").length;
  elements.homeLearnCount.textContent = String(
    homeBuckets.newWords.length + homeBuckets.reinforcementWords.length
  );
  const learnSummary = `新 ${homeBuckets.newWords.length} · 强化 ${homeBuckets.reinforcementWords.length}`;
  elements.homeLearnDetail.textContent = state.round
    ? `继续上次抽背 · ${learnSummary}`
    : state.memorizeSession
      ? `继续上次记背 · ${learnSummary}`
      : learnSummary;
  elements.homeReviewCount.textContent = String(homeReviewCount);
  elements.homeReviewDetail.textContent = `到期 ${homeReviewCount}`;
  const streak = checkinStreak(state.settings.checkinDates || []);
  elements.homeStreak.textContent = `${streak} 天`;
  elements.startLearningButton.textContent = state.round
    ? "继续上次抽背"
    : state.memorizeSession
      ? "继续上次记背"
      : "开始今天的学习";
  elements.resumeLearningButton.hidden = true;
}

function groupLearningProgress(wordList) {
  const progress = state.learningProgress.local || {};
  const marks = state.wordMarks.local || {};
  const learned = wordList.filter(
    (word) => progress[word.key] || marks[word.key]?.familiar
  ).length;
  return { learned, total: wordList.length };
}

function renderClassificationGroups() {
  clearElement(elements.classificationGroupList);
  const scope = new Set(state.settings.quizGroupIds || ["all"]);
  const cards = [
    {
      id: "all",
      name: "全部分组",
      words: eligibleQuizWords(state.words),
    },
    {
      id: "ungrouped",
      name: "未分组",
      words: eligibleQuizWords(state.words).filter((word) => wordGroupIds(word).length === 0),
    },
    ...state.groups.map((group) => ({
      id: group.id,
      name: group.name,
      words: eligibleQuizWords(state.words).filter((word) =>
        wordGroupIds(word).includes(group.id)
      ),
    })),
  ];
  for (const card of cards) {
    const button = element(
      "button",
      `classification-group-card${scope.has(card.id) ? " is-selected" : ""}`
    );
    button.type = "button";
    button.dataset.classifyGroup = card.id;
    button.setAttribute("role", "checkbox");
    button.setAttribute("aria-checked", scope.has(card.id) ? "true" : "false");
    const progress = groupLearningProgress(card.words);
    const percent = progress.total ? Math.round((progress.learned / progress.total) * 100) : 0;
    const bar = element("span", "classification-group-progress");
    const fill = document.createElement("i");
    fill.style.width = `${percent}%`;
    bar.append(fill);
    const check = element(
      "span",
      "classification-group-check",
      scope.has(card.id) ? "✓" : ""
    );
    check.setAttribute("aria-hidden", "true");
    const copy = element("span", "classification-group-copy");
    copy.append(
      element("strong", "", card.name),
      element("small", "", `${progress.total} 个词 · 已学 ${progress.learned}`)
    );
    const progressWrap = element("span", "classification-group-track");
    progressWrap.append(
      bar,
      element("span", "classification-group-percent", `${percent}%`)
    );
    button.append(check, copy, progressWrap);
    elements.classificationGroupList.append(button);
  }
  elements.classifyScopeLabel.textContent = selectedQuizScopeLabel();
}

function validGroupIdSet() {
  return new Set(state.groups.map((group) => group.id));
}

function wordGroupIds(word) {
  const valid = validGroupIdSet();
  return normalizeGroupIds(word?.groupIds).filter((id) => valid.has(id));
}

function groupName(groupId) {
  return state.groups.find((group) => group.id === groupId)?.name || "";
}

function groupCounts() {
  const counts = new Map(state.groups.map((group) => [group.id, 0]));
  let ungrouped = 0;
  for (const word of state.words) {
    const ids = wordGroupIds(word);
    if (!ids.length) ungrouped += 1;
    else for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return { counts, ungrouped };
}

function selectedGroupValues(container) {
  return [...container.querySelectorAll('input[type="checkbox"]:checked')].map(
    (input) => input.value
  );
}

function renderGroupChoices(container, mode, selectedIds, { includeAll = false } = {}) {
  clearElement(container);
  const selected = new Set(selectedIds);
  if (includeAll) {
    const allLabel = element("label", "group-choice");
    const allInput = document.createElement("input");
    allInput.type = "checkbox";
    allInput.value = "all";
    allInput.dataset.groupChoice = mode;
    allInput.checked = selected.has("all");
    allLabel.append(allInput, element("span", "", "全部"));
    container.append(allLabel);
  }
  const counts = groupCounts();
  for (const group of state.groups) {
    const label = element("label", "group-choice");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = group.id;
    input.dataset.groupChoice = mode;
    input.checked = selected.has(group.id);
    input.disabled = includeAll && selected.has("all");
    label.append(
      input,
      element("span", "", group.name),
      element("small", "", String(counts.counts.get(group.id) || 0))
    );
    container.append(label);
  }
  if (includeAll) {
    const label = element("label", "group-choice");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = "ungrouped";
    input.dataset.groupChoice = mode;
    input.checked = selected.has("ungrouped");
    input.disabled = selected.has("all");
    label.append(
      input,
      element("span", "", "未分组"),
      element("small", "", String(counts.ungrouped))
    );
    container.append(label);
  }
  if (!state.groups.length && !includeAll) {
    container.append(element("span", "group-picker-empty", "未分组"));
  }
}

function renderGroupControls() {
  const valid = validGroupIdSet();
  state.groupSelection.add = normalizeGroupIds(state.groupSelection.add).filter(
    (id) => valid.has(id)
  );
  state.groupSelection.edit = normalizeGroupIds(state.groupSelection.edit).filter(
    (id) => valid.has(id)
  );
  state.settings.quizGroupIds = normalizeGroupIds(state.settings.quizGroupIds).filter(
    (id) => id === "all" || id === "none" || id === "ungrouped" || valid.has(id)
  );
  if (!state.settings.quizGroupIds.length) state.settings.quizGroupIds = ["all"];
  if (
    state.library.groupFilter !== "all" &&
    state.library.groupFilter !== "ungrouped" &&
    !valid.has(state.library.groupFilter)
  ) {
    state.library.groupFilter = "all";
  }

  const { counts, ungrouped } = groupCounts();
  elements.libraryGroupFilter.replaceChildren(
    new Option("全部分组", "all"),
    new Option("未分组", "ungrouped")
  );
  for (const group of state.groups) {
    elements.libraryGroupFilter.append(
      new Option(`${group.name} (${counts.get(group.id) || 0})`, group.id)
    );
  }
  elements.libraryGroupFilter.value = state.library.groupFilter;

  elements.bulkGroupSelect.replaceChildren(
    new Option("选择分组…", ""),
    new Option("未分组", "ungrouped")
  );
  for (const group of state.groups) {
    elements.bulkGroupSelect.append(new Option(group.name, group.id));
  }
  renderGroupChoices(
    elements.addGroupPicker,
    "add",
    state.groupSelection.add
  );
  renderGroupChoices(
    elements.editGroupPicker,
    "edit",
    state.groupSelection.edit
  );
  renderGroupChoices(
    elements.quizGroupPicker,
    "quiz",
    state.settings.quizGroupIds,
    { includeAll: true }
  );
  elements.quizScopeSection.hidden = state.settings.wordbook !== "local";
  renderGroupManager();
  renderClassificationGroups();
}

function renderGroupManager() {
  clearElement(elements.groupManageList);
  const { counts } = groupCounts();
  if (!state.groups.length) {
    elements.groupManageList.append(
      element("div", "empty-inline", "还没有分组")
    );
    return;
  }
  for (const group of state.groups) {
    const row = element("div", "group-manage-row");
    row.append(
      element("strong", "", group.name),
      element("span", "", `${counts.get(group.id) || 0} 个单词`),
      element("button", "text-button", "重命名"),
      element("button", "text-danger-button", "删除")
    );
    row.lastElementChild.previousElementSibling.dataset.renameGroup = group.id;
    row.lastElementChild.dataset.deleteGroup = group.id;
    elements.groupManageList.append(row);
  }
}

async function saveLibraryGroups() {
  await db.setSetting("libraryGroups", state.groups);
}

function groupNameExists(name, excludeId = "") {
  const normalized = normalizeSpaces(name).toLocaleLowerCase("zh-CN");
  return state.groups.some(
    (group) =>
      group.id !== excludeId &&
      group.name.toLocaleLowerCase("zh-CN") === normalized
  );
}

async function createGroup(name) {
  const normalized = normalizeSpaces(name).slice(0, 30);
  if (!normalized) {
    toast("分组名称不能为空。", "error");
    return false;
  }
  if (groupNameExists(normalized)) {
    toast("分组名称重复。", "error");
    return false;
  }
  state.groups.push({
    id: globalThis.crypto?.randomUUID?.() || `group-${Date.now()}`,
    name: normalized,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  await saveLibraryGroups();
  renderGroupControls();
  renderLibrary();
  updateQuizPoolCount();
  return true;
}

async function renameGroup(id) {
  const group = state.groups.find((item) => item.id === id);
  if (!group) return;
  const name = window.prompt("新的分组名称：", group.name);
  if (name === null) return;
  const normalized = normalizeSpaces(name).slice(0, 30);
  if (!normalized) {
    toast("分组名称不能为空。", "error");
    return;
  }
  if (groupNameExists(normalized, id)) {
    toast("分组名称重复。", "error");
    return;
  }
  group.name = normalized;
  group.updatedAt = Date.now();
  await saveLibraryGroups();
  await saveSettings();
  renderAll();
}

async function deleteGroup(id) {
  const group = state.groups.find((item) => item.id === id);
  if (!group) return;
  if (!window.confirm(`删除分组“${group.name}”？分组内的单词不会被删除。`)) {
    return;
  }
  const destination = window.prompt(
    "输入另一个分组名称可把这些词移过去；留空则进入“未分组”。",
    ""
  );
  let destinationId = "";
  if (destination !== null && normalizeSpaces(destination)) {
    const target = state.groups.find(
      (item) =>
        item.id !== id &&
        item.name.toLocaleLowerCase("zh-CN") ===
          normalizeSpaces(destination).toLocaleLowerCase("zh-CN")
    );
    destinationId = target?.id || "";
  }
  const now = Date.now();
  const updates = state.words
    .filter((word) => wordGroupIds(word).includes(id))
    .map((word) => {
      const remaining = wordGroupIds(word).filter((groupId) => groupId !== id);
      const groupIds = destinationId
        ? [...new Set([...remaining, destinationId])]
        : remaining;
      return { ...word, groupIds, updatedAt: now };
    });
  state.groups = state.groups.filter((item) => item.id !== id);
  state.settings.quizGroupIds = state.settings.quizGroupIds.filter(
    (groupId) => groupId !== id
  );
  if (!state.settings.quizGroupIds.length) state.settings.quizGroupIds = ["all"];
  if (state.library.groupFilter === id) state.library.groupFilter = "all";
  await Promise.all([
    saveLibraryGroups(),
    saveSettings(),
    db.putWords(updates),
  ]);
  await refreshWordsFromDatabase();
  renderAll();
  toast("分组已删除，单词已保留。");
}

async function applyBulkGroupOperation(mode) {
  const keys = [...state.library.selectedKeys];
  if (!keys.length) return;
  const selected = elements.bulkGroupSelect.value;
  if (!selected) {
    toast("请选择目标分组。", "error");
    return;
  }
  const targetId = selected === "ungrouped" ? "" : selected;
  if (mode === "remove" && !targetId) {
    toast("请选择要移出的分组。", "error");
    return;
  }
  const now = Date.now();
  const updates = keys
    .map((key) => state.wordMap.get(key))
    .filter(Boolean)
    .map((word) => {
      const current = wordGroupIds(word);
      let groupIds = current;
      if (mode === "add") {
        groupIds = targetId ? [...new Set([...current, targetId])] : current;
      } else if (mode === "remove") {
        groupIds = current.filter((id) => id !== targetId);
      } else {
        groupIds = targetId ? [targetId] : [];
      }
      return { ...word, groupIds, updatedAt: now };
    });
  await db.putWords(updates);
  state.library.selectedKeys.clear();
  await refreshWordsFromDatabase();
  renderAll();
  toast(`已更新 ${updates.length} 个单词的分组。`);
}

function wordMatchesQuizScope(word) {
  const scope = normalizeGroupIds(state.settings.quizGroupIds);
  return wordMatchesGroupScope(word, scope);
}

function wordMatchesGroupScope(word, scopeValue) {
  const scope = normalizeGroupIds(scopeValue);
  if (!scope.length || scope.includes("all")) return true;
  if (scope.includes("none")) return false;
  const ids = wordGroupIds(word);
  if (!ids.length) return scope.includes("ungrouped");
  return ids.some((id) => scope.includes(id));
}

function selectedQuizScopeLabel() {
  const scope = normalizeGroupIds(state.settings.quizGroupIds);
  if (!scope.length || scope.includes("all")) return "全部分组";
  if (scope.includes("none")) return "未选择";
  return scope
    .map((id) => (id === "ungrouped" ? "未分组" : groupName(id)))
    .filter(Boolean)
    .join("、");
}

function filteredWords() {
  const query = state.library.query.trim().toLocaleLowerCase("zh-CN");
  const marks = state.wordMarks.local || {};
  let words = state.words;
  if (state.library.groupFilter === "ungrouped") {
    words = words.filter((word) => wordGroupIds(word).length === 0);
  } else if (state.library.groupFilter !== "all") {
    words = words.filter((word) =>
      wordGroupIds(word).includes(state.library.groupFilter)
    );
  }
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
  elements.toggleGroupTags.textContent = state.library.showGroups
    ? "隐藏分组"
    : "显示分组";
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
    cell.colSpan = 5;
    row.append(cell);
    elements.wordTableBody.append(row);
  }

  for (const word of pageWords) {
    const row = document.createElement("tr");

    const selectCell = document.createElement("td");
    selectCell.className = "select-column";
    const selectBox = document.createElement("input");
    selectBox.type = "checkbox";
    selectBox.checked = state.library.selectedKeys.has(word.key);
    selectBox.dataset.selectWord = word.key;
    selectBox.setAttribute("aria-label", `选择 ${word.word}`);
    selectCell.append(selectBox);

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
    const groupTags = element("div", "word-group-tags");
    if (state.library.showGroups) {
      for (const id of wordGroupIds(word)) {
        groupTags.append(element("span", "", groupName(id)));
      }
    }
    englishCell.append(wordTitleRow, lower, groupTags);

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

    row.append(selectCell, englishCell, meaningCell, sourceCell, actionCell);
    elements.wordTableBody.append(row);
  }

  const pageKeys = pageWords.map((word) => word.key);
  const selectedOnPage = pageKeys.filter((key) => state.library.selectedKeys.has(key));
  elements.selectAllWords.checked =
    pageKeys.length > 0 && selectedOnPage.length === pageKeys.length;
  elements.selectAllWords.indeterminate =
    selectedOnPage.length > 0 && selectedOnPage.length < pageKeys.length;
  elements.bulkGroupBar.hidden = state.library.selectedKeys.size === 0;
  elements.bulkSelectionCount.textContent = String(state.library.selectedKeys.size);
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
  elements.editWordEnglish.value = word.word;
  elements.editMeanings.value = formatMeanings(word.meanings);
  elements.editPartOfSpeech.value = word.partOfSpeech || "";
  state.groupSelection.edit = wordGroupIds(word);
  renderGroupChoices(
    elements.editGroupPicker,
    "edit",
    state.groupSelection.edit
  );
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
  const english = validateEnglishInput(elements.editWordEnglish.value, state.maxInputChars);
  if (!english) {
    toast("英文格式不正确。", "error");
    elements.editWordEnglish.focus();
    return;
  }
  const nextKey = toWordKey(english);
  if (nextKey !== key && state.wordMap.has(nextKey)) {
    toast("英文单词已存在。", "error");
    elements.editWordEnglish.focus();
    return;
  }
  state.groupSelection.edit = selectedGroupValues(elements.editGroupPicker).filter((id) =>
    validGroupIdSet().has(id)
  );
  const record = {
    ...current,
    key: nextKey,
    word: english,
    meanings,
    partOfSpeech: normalizeSpaces(elements.editPartOfSpeech.value).slice(0, 30),
    recognized: true,
    source: "user",
    manualOverride: true,
    groupIds: state.groupSelection.edit,
    updatedAt: Date.now(),
  };
  if (nextKey !== key) {
    await db.deleteWord(key);
    if (state.learningProgress.local?.[key]) {
      state.learningProgress.local[nextKey] = state.learningProgress.local[key];
      delete state.learningProgress.local[key];
      await persistLearningProgress("local");
    }
    if (state.wordMarks.local?.[key]) {
      state.wordMarks.local[nextKey] = state.wordMarks.local[key];
      delete state.wordMarks.local[key];
      await persistWordMarks("local");
    }
  }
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
  const bookFacts = {
    ielts: ["B2–C1", "IELTS 雅思"],
    dse: ["B2–C1", "DSE 香港中学文凭考试"],
    cet4: ["A2–B2", "CET-4 大学英语四级"],
    cet6: ["B2–C1", "CET-6 大学英语六级"],
    trending: ["A1–C1", "日常与热门主题"],
  };
  const [difficulty, exam] = bookFacts[book.id] || ["—", "综合"];
  elements.sharedDifficulty.textContent = `难度：${difficulty}`;
  elements.sharedExam.textContent = `适用：${exam}`;
  const importedCount = state.words.filter(
    (word) => word.wordbookId === book.id || word.source === book.id
  ).length;
  const learnedCount = Object.keys(state.learningProgress[book.id] || {}).length;
  elements.sharedJoinStatus.textContent = importedCount
    ? `已加入：${importedCount} 词 · 已学 ${learnedCount}`
    : "尚未加入我的词库";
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
      groupIds: [...state.groupSelection.add],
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
    elements.sharedImportAllButton.textContent = "导入";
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
  const phase = state.settings.studyPhase || "learn";
  const localPool =
    wordbookId === "local"
      ? eligibleQuizWords(state.words).filter(
          (word) => !marks[word.key]?.familiar && wordMatchesQuizScope(word)
        )
      : [];
  const count =
    wordbookId === "local"
      ? studyPhaseWords(localPool, phase).length
      : Math.max(0, (sharedBook?.count ?? 0) - familiarCount);
  elements.quizPoolCount.textContent = `可抽背词条：${count}`;
  elements.quizWordbookStatus.textContent =
    wordbookId === "local"
      ? "本地词库"
      : state.shared.loadedBooks[wordbookId]?.manifest
        ? "已缓存"
        : "首次使用需下载";
  elements.startQuizButton.disabled = count === 0;
  elements.quickStartButton.disabled = count === 0;
  elements.startQuizButton.textContent = phase === "review" ? "开始复习" : "开始学习";
  if (wordbookId === "local") {
    const buckets = learningPhaseBuckets(localPool);
    const limit = Math.max(1, Number(elements.quizCount.value) || 10);
    const newCount = phase === "learn" ? Math.min(limit, buckets.newWords.length) : 0;
    const reinforcementCount =
      phase === "learn" ? buckets.reinforcementWords.length : 0;
    const dueCount = phase === "review" ? count : newCount + reinforcementCount;
    elements.learnNewCount.textContent = String(newCount);
    elements.learnReinforcementCount.textContent = String(reinforcementCount);
    elements.learnQueueTotal.textContent = String(dueCount);
    elements.learnMasteredCount.textContent = String(
      localPool.filter(
        (word) =>
          Number(word.correctStreak || 0) >= 2 &&
          word.lastResult !== "wrong"
      ).length
    );
    elements.learningSummary.hidden = false;
  } else {
    elements.learningSummary.hidden = true;
  }
}

function studyPhaseWords(words, phase = state.settings.studyPhase || "learn") {
  const now = Date.now();
  if (phase === "review") {
    return words
      .filter(
        (word) =>
          Number.isFinite(Number(word.nextReviewAt)) &&
          (Number(word.nextReviewAt) <= now ||
            (state.wordMarks.local?.[word.key]?.starred &&
              Boolean(word.lastReviewedAt)))
      )
      .sort((a, b) => Number(a.nextReviewAt) - Number(b.nextReviewAt));
  }
  const buckets = learningPhaseBuckets(words);
  return [...new Set([...buckets.newWords, ...buckets.reinforcementWords])];
}

function learningPhaseBuckets(words) {
  const fresh = words.filter(
    (word) => !word.lastReviewedAt && !Number.isFinite(Number(word.nextReviewAt))
  );
  const newWords = fresh.length ? fresh : words.filter((word) => !word.lastReviewedAt);
  const reinforcementWords = words
    .filter(
      (word) =>
        Number(word.wrongCount || 0) > 0 ||
        word.lastResult === "wrong" ||
        word.lastResult === "hard"
    )
    .sort(
      (a, b) =>
        Number(b.wrongStreak || 0) - Number(a.wrongStreak || 0) ||
        Number(b.wrongCount || 0) - Number(a.wrongCount || 0)
    );
  return { newWords, reinforcementWords };
}

function renderStudyPhase() {
  const phase = state.settings.studyPhase || "learn";
  for (const button of $$("[data-study-phase]")) {
    button.classList.toggle("is-active", button.dataset.studyPhase === phase);
    button.setAttribute(
      "aria-selected",
      button.dataset.studyPhase === phase ? "true" : "false"
    );
  }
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
  if (state.round) renderQuiz();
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
  elements.memorizeStatus.textContent = "读取中…";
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
        ? `${context.title} · ${context.allKeys.length}`
        : `${context.title} · 暂无到期词`;
    elements.startMemorizeButton.disabled = selection.candidates.length === 0;
    elements.quickMemorizeButton.disabled = selection.candidates.length === 0;
  } catch (error) {
    elements.memorizeDueCount.textContent = "0";
    elements.memorizeNewCount.textContent = "0";
    elements.memorizeLearnedCount.textContent = "0";
    elements.memorizeStatus.textContent = `读取失败：${error.message}`;
  }
}

async function persistActiveMemorizeSession() {
  if (!state.memorizeSession) return;
  await db.setSetting("activeMemorize", state.memorizeSession).catch(() => {});
}

function memoryQuickCandidates(session) {
  if (session.source === "local") return state.words;
  const record = state.shared.loadedBooks[session.source];
  if (!record) return Object.values(session.remaining || {}).flat();
  return Object.values(record.shards || {}).flatMap((shard) =>
    (shard.words || []).map(normalizeSharedWord)
  );
}

function renderMemoryQuickChoices(session) {
  const word = session.current;
  const token = `${session.source}:${word.key}`;
  if (state.memoryQuick?.token !== token) {
    const options = buildChoiceOptions(word, "choice-en-zh", {
      primaryCandidates: memoryQuickCandidates(session),
      fallbackCandidates: state.words,
    });
    const labels = ["以上都不对", "暂无匹配释义", "不在这组选项中"];
    for (const label of labels) {
      if (options.length >= 4) break;
      options.push({ key: `none-${options.length}`, label, correct: false });
    }
    state.memoryQuick = { token, options, selectedKey: "" };
  }
  clearElement(elements.memoryQuickChoices);
  for (const [index, option] of state.memoryQuick.options.entries()) {
    const button = element("button", "answer-choice");
    button.type = "button";
    button.dataset.memoryChoiceKey = option.key;
    button.disabled = session.revealed === true;
    if (session.revealed) {
      if (option.correct) {
        button.classList.add("is-correct");
      } else if (option.key === state.memoryQuick.selectedKey) {
        button.classList.add("is-wrong");
      }
    }
    button.append(
      element("span", "answer-choice-index", String.fromCharCode(65 + index)),
      element("span", "answer-choice-label", option.label)
    );
    elements.memoryQuickChoices.append(button);
  }
  const selected = state.memoryQuick.options.find(
    (option) => option.key === state.memoryQuick.selectedKey
  );
  elements.memoryQuickFeedback.textContent =
    session.revealed && selected
      ? selected.correct
        ? "选择正确，请继续完成记忆评分。"
        : "选择错误，正确释义已在下方展开。"
      : "先快速判断，再显示完整释义。";
}

async function answerMemoryQuickChoice(optionKey) {
  const session = state.memorizeSession;
  if (!session?.current || session.revealed) return;
  const option = state.memoryQuick?.options?.find((item) => item.key === optionKey);
  if (!option) return;
  state.memoryQuick.selectedKey = option.key;
  session.revealed = true;
  await persistActiveMemorizeSession();
  renderMemorize();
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
  renderMemoryQuickChoices(session);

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
  elements.memoryHint.textContent = word.derivatives?.length
    ? `记忆线索：先记 ${word.word}，再关联衍生词 ${word.derivatives.slice(0, 4).join("、")}。`
    : "暂无可靠词根或联想记忆，建议结合例句和搭配记忆。";
  elements.memoryDifference.textContent = word.synonyms?.length
    ? `相近词辨析：${word.synonyms.slice(0, 4).join("、")}。请结合词性、搭配和例句区分。`
    : "暂无相近词辨析。";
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
    elements.memorizeStatus.textContent = `准备 ${keys.length} 张…`;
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
      previous: [],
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

function startMemoryBatchTest() {
  const result = state.lastMemorizeResult;
  if (!result?.keys?.length) {
    toast("当前没有可测试的记背组。");
    return;
  }
  const source = result.source || "local";
  const sourceWords =
    source === "local"
      ? state.words
      : Object.values(state.shared.loadedBooks[source]?.shards || {}).flatMap(
          (shard) => (shard.words || []).map(normalizeSharedWord)
        );
  const keys = new Set(result.keys);
  const wordPool = sourceWords.filter((word) => keys.has(word.key));
  if (!wordPool.length) {
    toast("这组单词已经不在当前词库中。", "error");
    return;
  }
  createRound({
    wordPool,
    wordbookId: source,
    poolKeys: [...keys],
    count: "all",
    label: "memory-batch-test",
    mode: "choice",
  });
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
  session.previous = Array.isArray(session.previous) ? session.previous : [];
  session.previous.push(word);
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

async function previousMemoryCard() {
  const session = state.memorizeSession;
  if (!session?.current || !Array.isArray(session.previous) || !session.previous.length) {
    toast("这已经是本组第一个词。");
    return;
  }
  session.remaining.unshift(session.current);
  session.current = session.previous.pop();
  session.revealed = true;
  await persistActiveMemorizeSession();
  renderMemorize();
}

async function nextMemoryCard() {
  const session = state.memorizeSession;
  if (!session?.current) return;
  const next = session.remaining.shift();
  if (!next) {
    toast("这已经是本组最后一个词。");
    return;
  }
  session.previous = Array.isArray(session.previous) ? session.previous : [];
  session.previous.push(session.current);
  session.current = next;
  session.revealed = false;
  await persistActiveMemorizeSession();
  renderMemorize();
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
    keys: session.results.map((item) => item.key),
    source: session.source,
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
  applyPendingThemeIfIdle();
}

async function endMemorizeSessionEarly() {
  const session = state.memorizeSession;
  if (!session) return;
  if (!session.results.length) {
    await db.deleteSetting("activeMemorize").catch(() => {});
    state.memorizeSession = null;
    renderMemorize();
    applyPendingThemeIfIdle();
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
    saved.previous = Array.isArray(saved.previous) ? saved.previous : [];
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
  mode = state.settings.mode,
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
  })).filter(
    (word) =>
      !state.wordMarks[wordbookId]?.[word.key]?.familiar &&
      (wordbookId !== "local" || wordMatchesQuizScope(word))
  );
  const queue = buildRoundQueue(normalizedPool, {
    mode,
    count,
    poolKeys,
    prioritizeDue: wordbookId === "local" && !poolKeys,
  });
  if (!queue.keys.length) {
    toast(
      poolKeys
        ? "没有可复习的错题，词条可能已被删除或缺少释义。"
        : wordbookId === "local" && selectedQuizScopeLabel() !== "全部分组"
          ? "当前分组没有可抽背词条。"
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
    mode,
    targetCount,
    allMode: count === "all",
    poolKeys: poolKeys ? [...poolKeys] : null,
    wordbookId,
    wordbookTitle: WORDBOOK_LABELS[wordbookId] || wordbookId,
    scopeLabel:
      wordbookId === "local"
        ? selectedQuizScopeLabel()
        : WORDBOOK_LABELS[wordbookId] || wordbookId,
    scopeGroupIds:
      wordbookId === "local"
        ? [...normalizeGroupIds(state.settings.quizGroupIds)]
        : ["all"],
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
    reinforcement: {
      entries: {},
      requiredStreak: {},
      correctStreak: {},
      lastWrongOption: {},
    },
    startedAt: Date.now(),
    label,
  };
  state.lastResult = null;
  state.renderedQuestionToken = "";
  state.autoSpokenToken = "";
  elements.resultWrongList.hidden = true;
  persistActiveRound();
  switchView("quiz");
  renderQuiz();
  return true;
}

async function startRegularRound() {
  // Freeze the submitted choice before loading a shared shard. Background sync
  // may update settings while the request is in flight and must not silently
  // replace the mode or phase the user just selected.
  const wordbookId = elements.quizWordbook.value || state.settings.wordbook || "local";
  const phase = state.settings.studyPhase || "learn";
  const requestedMode = elements.quizMode.value || state.settings.mode || "choice";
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
  let countOverride = elements.quizCount.value;
  if (wordbookId === "local") {
    const scopedPool = eligibleQuizWords(wordPool).filter(
      (word) =>
        !state.wordMarks.local?.[word.key]?.familiar && wordMatchesQuizScope(word)
    );
    if (phase === "review") {
      wordPool = studyPhaseWords(scopedPool, "review");
    } else {
      const buckets = learningPhaseBuckets(scopedPool);
      const limit = Math.max(1, Number(elements.quizCount.value) || 10);
      const newWords = buckets.newWords.slice(0, limit);
      const newKeys = new Set(newWords.map((word) => word.key));
      const reinforcementWords = buckets.reinforcementWords
        .filter((word) => !newKeys.has(word.key))
        .slice(0, Math.min(5, limit));
      wordPool = [...newWords, ...reinforcementWords].map((word) => ({
        ...word,
        sessionErrorCount: 0,
        reinforcementCorrectStreak: 0,
      }));
      countOverride = "all";
    }
    if (!wordPool.length) {
      toast(
        phase === "review"
          ? "今天没有到期复习的单词。"
          : "当前分组没有待学习或待强化的单词。"
      );
      return;
    }
  }
  const roundMode =
    phase === "review"
      ? "review"
      : phase === "learn" && requestedMode === "choice"
      ? "choice"
      : requestedMode;
  const label = phase === "learn" ? "new-learn" : "due-review";
  const created = createRound({
    wordPool,
    wordbookId,
    count: countOverride,
    label,
    mode: roundMode,
  });
  if (created && phase === "learn" && state.round) {
    const snapshot = state.round.wordSnapshot;
    state.learningBatch = {
      id: state.round.id,
      stage: "learn",
      wordbookId,
      wordbookTitle: state.round.wordbookTitle,
      scopeLabel: state.round.scopeLabel,
      keys: [
        state.round.current?.key,
        ...state.round.pending.map((item) => item.key),
      ].filter(Boolean),
      wordSnapshot: snapshot,
      createdAt: Date.now(),
    };
    await db.setSetting("learningBatch", state.learningBatch).catch(() => {});
  }
}

async function startBatchTest() {
  const batch = state.learningBatch;
  if (!batch || batch.stage !== "learn" || !batch.keys?.length) {
    toast("当前没有可测试的学习组。");
    return;
  }
  const sourceWords =
    batch.wordbookId === "local"
      ? state.words
      : Object.values(batch.wordSnapshot || {});
  const poolByKey = new Map(sourceWords.map((word) => [word.key, word]));
  const wordPool = batch.keys.map((key) => poolByKey.get(key)).filter(Boolean);
  if (!wordPool.length) {
    toast("本组单词已被删除，请重新开始一组。", "error");
    return;
  }
  const created = createRound({
    wordPool,
    wordbookId: batch.wordbookId,
    poolKeys: batch.keys,
    count: "all",
    label: "batch-test",
    mode: "choice",
  });
  if (created) {
    batch.stage = "test";
    await db.setSetting("learningBatch", batch).catch(() => {});
  }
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
    state.round.wordSnapshot?.[state.round.current.key] ||
    (state.round.wordbookId === "local"
      ? state.wordMap.get(state.round.current.key)
      : null);
  return current && current.recognized ? current : null;
}

function isChoiceQuestion(type) {
  return String(type || "").startsWith("choice-");
}

function isAudioQuestion(type) {
  return type === "audio" || type.startsWith("choice-audio-");
}

function updateQuizWordTools(round, word) {
  const key = round?.feedback?.word?.key || word?.key || "";
  const source = round?.wordbookId || "local";
  const marks = state.wordMarks[source]?.[key] || {};
  elements.quizUndoButton.disabled = !round?.history?.length;
  elements.quizStarButton.classList.toggle("is-active", Boolean(marks.starred));
  elements.quizStarButton.textContent = marks.starred ? "★ 已星标" : "☆ 星标";
  elements.quizFamiliarButton.classList.toggle("is-active", Boolean(marks.familiar));
  elements.quizFamiliarButton.textContent = marks.familiar ? "熟 已熟悉" : "熟 熟悉";
  elements.quizSpellingButton.disabled = !word;
  elements.quizReplayMenuButton.disabled = !word;
  elements.quizReportButton.disabled = !word;
  elements.quizSkipMenuButton.disabled = Boolean(round?.feedback);
}

async function undoQuizAnswer() {
  const round = state.round;
  if (!round?.history?.length) return;
  const previous = round.history.pop();
  if (!round.feedback && round.current) {
    round.pending.unshift(round.current);
  }
  round.current = {
    key: previous.key,
    type: previous.type,
    ...(Array.isArray(previous.options) ? { options: previous.options } : {}),
  };
  round.feedback = null;
  if (round.wordbookId === "local") {
    const updated = await db.reverseLastWordAnswer(previous.key);
    if (updated) {
      state.wordMap.set(updated.key, updated);
      round.wordSnapshot[updated.key] = updated;
      const index = state.words.findIndex((item) => item.key === updated.key);
      if (index >= 0) state.words[index] = updated;
    }
  }
  state.renderedQuestionToken = "";
  await persistActiveRound();
  renderQuiz();
}

async function toggleQuizSpellingMode() {
  const round = state.round;
  const currentType = round?.current?.type;
  if (!currentType) return;
  const map = {
    "choice-en-zh": "en-zh",
    "choice-zh-en": "zh-en",
    "choice-audio-zh": "audio",
    "choice-audio-spelling": "audio",
  };
  round.current.type = map[currentType] || currentType;
  round.feedback = null;
  await persistActiveRound();
  renderQuiz();
  elements.answerInput.focus();
}

async function reportCurrentWord() {
  const word = state.round?.feedback?.word || currentRoundWord();
  if (!word) return;
  const reports = await db.getSetting("wordReports", []);
  const next = [
    ...(Array.isArray(reports) ? reports : []),
    {
      key: word.key,
      word: word.word,
      meanings: word.meanings,
      reportedAt: Date.now(),
    },
  ].slice(-100);
  await db.setSetting("wordReports", next);
  toast("问题已记录在本机，可从备份中保留。");
}

function choicePrimaryCandidates(round, word) {
  if (round.wordbookId !== "local") {
    return Object.values(round.wordSnapshot || {});
  }
  return state.words.filter((candidate) =>
    wordMatchesGroupScope(candidate, round.scopeGroupIds || state.settings.quizGroupIds)
  );
}

function ensureChoiceOptions(round, word) {
  if (!round?.current || !isChoiceQuestion(round.current.type)) return [];
  if (Array.isArray(round.current.options) && round.current.options.length) {
    return round.current.options;
  }
  const primary = choicePrimaryCandidates(round, word);
  const fallback = [...state.words, ...Object.values(round.wordSnapshot || {})];
  const options = buildChoiceOptions(word, round.current.type, {
    primaryCandidates: primary,
    fallbackCandidates: fallback,
  });
  const fallbackLabels = ["以上都不对", "暂无匹配释义", "不在这组选项中"];
  for (const label of fallbackLabels) {
    if (options.length >= 4) break;
    options.push({
      key: `none-${options.length}`,
      label,
      correct: false,
    });
  }
  round.current.options = options;
  persistActiveRound();
  return options;
}

function renderAnswerChoices(round, word) {
  clearElement(elements.answerChoices);
  if (!isChoiceQuestion(round.current.type)) {
    elements.answerChoices.hidden = true;
    elements.choiceSkipRow.hidden = true;
    return;
  }
  const options = ensureChoiceOptions(round, word);
  const feedback = round.feedback;
  for (const [index, option] of options.entries()) {
    const button = element("button", "answer-choice");
    button.type = "button";
    button.dataset.choiceKey = option.key;
    button.disabled = Boolean(feedback);
    const stateLabel = element("span", "answer-choice-state", "");
    if (feedback) {
      const selected = feedback.selectedKey === option.key;
      if (option.correct) {
        button.classList.add("is-correct");
        stateLabel.textContent = "正确答案 ✓";
      } else if (selected) {
        button.classList.add("is-wrong");
        stateLabel.textContent = "你的选择 ×";
      }
    }
    button.append(
      element("span", "answer-choice-index", String.fromCharCode(65 + index)),
      element("span", "answer-choice-label", option.label),
      stateLabel
    );
    elements.answerChoices.append(button);
  }
  elements.answerChoices.hidden = false;
  elements.choiceSkipRow.hidden = Boolean(feedback);
}

function scheduleLearningReinforcement(round, word, isCorrect, selectedKey = "") {
  if (
    !round ||
    !word ||
    !["new-learn", "batch-test"].includes(round.label)
  ) {
    return null;
  }
  const reinforcement = round.reinforcement || {
    entries: {},
    requiredStreak: {},
    correctStreak: {},
    lastWrongOption: {},
  };
  round.reinforcement = reinforcement;
  const key = word.key;
  const wrongCount = round.history.filter(
    (item) => item.key === key && item.correct === false
  ).length;
  const entries = Number(reinforcement.entries[key] || 0);
  const required = wrongCount >= 2 ? 2 : 1;
  reinforcement.requiredStreak[key] = Math.max(
    Number(reinforcement.requiredStreak[key] || 0),
    required
  );

  if (isCorrect) {
    const currentStreak = Number(reinforcement.correctStreak[key] || 0) + 1;
    reinforcement.correctStreak[key] = currentStreak;
    if (
      entries > 0 &&
      currentStreak < reinforcement.requiredStreak[key] &&
      entries < 5
    ) {
      scheduleReinforcementAtGap(round, key, 2, "继续强化");
    }
    return {
      sessionErrorCount: wrongCount,
      reinforcementCorrectStreak: currentStreak,
      repeatWrongOptionCount: Math.max(
        0,
        Number(word.repeatWrongOptionCount || 0)
      ),
      consecutiveErrors: 0,
    };
  }

  if (entries >= 5) {
    return {
      sessionErrorCount: wrongCount,
      reinforcementCorrectStreak: 0,
      repeatWrongOptionCount: Math.max(
        0,
        Number(word.repeatWrongOptionCount || 0)
      ),
      consecutiveErrors: wrongCount,
    };
  }
  reinforcement.correctStreak[key] = 0;
  reinforcement.entries[key] = entries + 1;
  const repeated =
    selectedKey &&
    reinforcement.lastWrongOption[key] &&
    reinforcement.lastWrongOption[key] === selectedKey;
  if (selectedKey) reinforcement.lastWrongOption[key] = selectedKey;
  const gap = wrongCount >= 3 ? 2 : wrongCount === 2 ? 2 : 4;
  scheduleReinforcementAtGap(
    round,
    key,
    gap,
    repeated ? "易混项强化" : "答错强化"
  );
  return {
    sessionErrorCount: wrongCount,
    reinforcementCorrectStreak: 0,
    repeatWrongOptionCount:
      Number(word.repeatWrongOptionCount || 0) + (repeated ? 1 : 0),
    consecutiveErrors: wrongCount,
  };
}

function scheduleReinforcementAtGap(round, key, gap, reason) {
  round.pending = round.pending.filter((item) => item.key !== key);
  if (!round.pending.length) return;
  const index = Math.min(round.pending.length, Math.max(1, gap));
  round.pending.splice(index, 0, {
    key,
    type: reason === "易混项强化" ? "choice-en-zh" : chooseQuestionType(round.mode),
    reinforcement: true,
    reason,
  });
}

async function submitChoiceAnswer(option) {
  const round = state.round;
  if (!round?.current || round.feedback || !option) return;
  const word = currentRoundWord();
  if (!word) {
    await reconcileActiveRound();
    return;
  }
  const correct = option.correct === true;
  const feedback = {
    correct,
    skipped: false,
    matchType: correct ? "choice" : "none",
    matchedMeaning: option.label,
    type: round.current.type,
    selectedKey: option.key,
    userAnswer: option.label,
    word: {
      key: word.key,
      word: word.word,
      meanings: [...word.meanings],
      partOfSpeech: word.partOfSpeech || "",
      phonetic: word.phonetic || "",
      synonyms: [...(word.synonyms || [])],
      derivatives: [...(word.derivatives || [])],
      example: word.example ? { ...word.example } : null,
    },
  };
  round.feedback = feedback;
  round.history.push({
    ...feedback.word,
    type: round.current.type,
    options: round.current.options.map((item) => ({ ...item })),
    selectedKey: option.key,
    correct,
    skipped: false,
    matchType: feedback.matchType,
    userAnswer: option.label,
    answeredAt: Date.now(),
  });
  const reinforcementMetadata = scheduleLearningReinforcement(
    round,
    word,
    correct,
    option.key
  );
  if (round.wordbookId === "local") {
    const updated = await db.updateWordAfterAnswer(word.key, correct, {
      reinforcement: reinforcementMetadata,
    });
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

async function submitReviewRating(rating) {
  const round = state.round;
  if (!round?.current || round.feedback) return;
  const word = currentRoundWord();
  if (!word) {
    await reconcileActiveRound();
    return;
  }
  const normalizedRating = [0, 1, 2].includes(Number(rating)) ? Number(rating) : 0;
  const correct = normalizedRating > 0;
  const feedback = {
    correct,
    skipped: false,
    matchType: "review",
    reviewRating: normalizedRating,
    matchedMeaning: "",
    type: round.current.type,
    userAnswer: ["忘记了", "模糊", "认识"][normalizedRating],
    word: {
      key: word.key,
      word: word.word,
      meanings: [...word.meanings],
      partOfSpeech: word.partOfSpeech || "",
      phonetic: word.phonetic || "",
      synonyms: [...(word.synonyms || [])],
      derivatives: [...(word.derivatives || [])],
      example: word.example ? { ...word.example } : null,
    },
  };
  round.feedback = feedback;
  round.history.push({
    ...feedback.word,
    type: round.current.type,
    reviewRating: normalizedRating,
    correct,
    skipped: false,
    matchType: "review",
    userAnswer: feedback.userAnswer,
    answeredAt: Date.now(),
  });
  if (round.wordbookId === "local") {
    const updated = await db.updateWordAfterReview(word.key, normalizedRating);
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

async function markCurrentWordForgottenAgain() {
  const round = state.round;
  const word = round?.feedback?.word || currentRoundWord();
  if (!round || !word) return;
  if (!round.pending.some((item) => item.key === word.key)) {
    round.pending.push({
      key: word.key,
      type: chooseQuestionType(round.mode),
    });
  }
  if (round.wordbookId === "local") {
    const updated = await db.updateWordAfterReview(word.key, 0);
    if (updated) {
      state.wordMap.set(updated.key, updated);
      round.wordSnapshot[updated.key] = updated;
    }
  }
  await persistActiveRound();
  toast("已记为记错，本轮后半段会再次出现。");
}

function renderFeedbackDetails(feedback) {
  clearElement(elements.feedbackDetails);
  const word = feedback.word || {};
  if (word.phonetic) {
    elements.feedbackDetails.append(
      element("p", "", `读音：${word.phonetic}`)
    );
  }
  if (word.example?.en) {
    const example = element("p", "");
    example.append(
      element("strong", "", "例句："),
      document.createTextNode(
        `${word.example.en}${word.example.zh ? ` ${word.example.zh}` : ""}`
      )
    );
    elements.feedbackDetails.append(example);
  }
  if (word.derivatives?.length) {
    elements.feedbackDetails.append(
      element("p", "", `记忆线索：关联衍生词 ${word.derivatives.slice(0, 4).join("、")}。`)
    );
  }
  if (word.synonyms?.length) {
    elements.feedbackDetails.append(
      element(
        "p",
        "",
        `相近词：${word.synonyms.slice(0, 4).join("、")}。请结合词性、搭配和例句区分。`
      )
    );
  }
  if (!word.derivatives?.length && !word.example?.en && !word.synonyms?.length) {
    elements.feedbackDetails.append(
      element("p", "", "暂无可靠记忆法，请结合当前释义复习。")
    );
  }
  const speak = element("button", "button button-small button-secondary", "播放读音");
  speak.type = "button";
  speak.dataset.feedbackSpeak = word.word || "";
  elements.feedbackDetails.append(speak);
  elements.feedbackDetails.hidden = false;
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
  updateQuizWordTools(round, word);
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
    round.scopeLabel || "全部分组"
  } · ${MODE_LABELS[round.mode]} · ${QUESTION_LABELS[questionType]}`;
  const answeredCorrect = round.history.filter((item) => item.correct).length;
  const liveAccuracy = answeredCount
    ? formatPercent(answeredCorrect, answeredCount)
    : "—";
  elements.quizProgressLabel.textContent = `${
    round.feedback
      ? `已作答 ${answeredCount} / ${totalQuestions}`
      : `第 ${currentNumber} / ${totalQuestions} 题`
  } · 正确率 ${liveAccuracy}`;
  const progress = totalQuestions ? (currentNumber / totalQuestions) * 100 : 0;
  elements.quizStepProgress.style.width = `${Math.min(100, progress)}%`;

  clearElement(elements.questionPrompt);
  elements.audioControls.hidden = true;
  elements.quizSpeedControls.hidden = true;
  elements.reviewRatingControls.hidden = true;
  elements.answerChoices.hidden = true;
  elements.choiceSkipRow.hidden = true;
  elements.questionKicker.textContent = round.current.reason
    ? `${QUESTION_LABELS[questionType]} · ${round.current.reason}`
    : QUESTION_LABELS[questionType];
  const choiceQuestion = isChoiceQuestion(questionType);
  const audioQuestion = isAudioQuestion(questionType);

  if (
    questionType === "zh-en" ||
    questionType === "choice-zh-en"
  ) {
    if (word.partOfSpeech) {
      elements.questionPrompt.append(element("span", "pos", word.partOfSpeech));
    }
    elements.questionPrompt.append(document.createTextNode(formatMeanings(word.meanings)));
    elements.audioControls.hidden = false;
    elements.quizSpeedControls.hidden = false;
  } else if (
    questionType === "en-zh" ||
    questionType === "choice-en-zh" ||
    questionType === "review-recall"
  ) {
    if (word.partOfSpeech) {
      elements.questionPrompt.append(element("span", "pos", word.partOfSpeech));
    }
    elements.questionPrompt.append(document.createTextNode(word.word));
    if (questionType === "review-recall") {
      elements.audioControls.hidden = false;
      elements.quizSpeedControls.hidden = false;
    }
  } else {
    elements.questionPrompt.classList.add("audio-prompt");
    elements.questionPrompt.append(element("span", "sound-glyph", "♪"));
    elements.audioControls.hidden = false;
    elements.quizSpeedControls.hidden = false;
  }
  if (questionType === "choice-zh-en") {
    elements.audioControls.hidden = true;
    elements.quizSpeedControls.hidden = true;
  }
  if (!audioQuestion) elements.questionPrompt.classList.remove("audio-prompt");

  const questionToken = `${round.id}:${round.current.key}:${answeredCount}:${questionType}`;
  if (state.renderedQuestionToken !== questionToken && !round.feedback) {
    elements.answerInput.value = "";
  }
  state.renderedQuestionToken = questionToken;

  elements.answerForm.hidden =
    Boolean(round.feedback) || choiceQuestion || questionType === "review-recall";
  elements.reviewRatingControls.hidden =
    Boolean(round.feedback) || questionType !== "review-recall";
  renderAnswerChoices(round, word);
  elements.answerFeedback.hidden = !round.feedback;
  elements.feedbackDetails.hidden = !round.feedback;
  if (round.feedback) {
    renderFeedback(round.feedback);
  } else if (!choiceQuestion) {
    elements.answerInput.disabled = false;
    elements.submitAnswerButton.disabled = false;
    elements.skipQuestionButton.disabled = false;
    elements.answerInput.placeholder =
      questionType === "en-zh" ? "中文意思" : "英文拼写";
    elements.answerHint.textContent = "Enter 提交";
  }
  elements.nextQuestionButton.textContent = round.pending.length ? "下一题" : "查看本轮结果";

  if (audioQuestion && !round.feedback && state.autoSpokenToken !== questionToken) {
    state.autoSpokenToken = questionToken;
    setTimeout(() => speakWord(word.word, { quiet: true }), 120);
  }
}

function renderFeedback(feedback) {
  const wrong = !feedback.correct;
  elements.answerFeedback.classList.toggle("is-wrong", wrong);
  elements.feedbackIcon.textContent = wrong ? "×" : "✓";
  elements.feedbackTitle.textContent =
    feedback.reviewRating !== undefined
      ? ["忘记了，将尽快再次复习", "已标记模糊，明天再复习", "认识，已延长复习间隔"][
          feedback.reviewRating
        ]
      : feedback.skipped
        ? "本题已跳过"
        : feedback.correct
      ? feedback.matchType === "choice"
        ? "选择正确"
        : feedback.matchType === "synonym"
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
  renderFeedbackDetails(feedback);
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
      phonetic: word.phonetic || "",
      synonyms: [...(word.synonyms || [])],
      derivatives: [...(word.derivatives || [])],
      example: word.example ? { ...word.example } : null,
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
  const reinforcementMetadata = scheduleLearningReinforcement(
    round,
    word,
    correct,
    answer
  );

  if (round.wordbookId === "local") {
    const updated = await db.updateWordAfterAnswer(word.key, correct, {
      reinforcement: reinforcementMetadata,
    });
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
    if (state.round !== round || round.feedback) return;
    if (isChoiceQuestion(round.current?.type)) {
      elements.answerChoices.querySelector("button")?.focus();
    } else {
      elements.answerInput.focus();
    }
  }, 40);
}

async function finishActiveRound() {
  const round = state.round;
  if (!round) return;
  state.round = null;
  await db.deleteSetting("activeRound").catch(() => {});
  if (round.label === "batch-test" && state.learningBatch) {
    state.learningBatch = null;
    await db.deleteSetting("learningBatch").catch(() => {});
  }
  if (!round.history.length) {
    state.lastResult = null;
    renderQuiz();
    toast("本轮还没有作答记录。");
    applyPendingThemeIfIdle();
    return;
  }
  const total = round.history.length;
  const correct = round.history.filter((item) => item.correct).length;
  const wrongItems = round.history.filter((item) => !item.correct);
  const learningByKey = new Map();
  for (const item of round.history) {
    const entries = learningByKey.get(item.key) || [];
    entries.push(item);
    learningByKey.set(item.key, entries);
  }
  const learningStats = {
    learned: learningByKey.size,
    firstCorrect: [...learningByKey.values()].filter(
      (entries) => entries[0]?.correct
    ).length,
    reinforcedCorrect: [...learningByKey.values()].filter(
      (entries) =>
        entries.length > 1 &&
        entries[0]?.correct === false &&
        entries.at(-1)?.correct === true
    ).length,
    stillWrong: [...learningByKey.values()].filter(
      (entries) => entries.at(-1)?.correct === false
    ).length,
  };
  const session = {
    completedAt: Date.now(),
    mode: round.mode,
    wordbookId: round.wordbookId || "local",
    wordbookTitle: round.wordbookTitle || WORDBOOK_LABELS.local,
    scopeLabel: round.scopeLabel || "全部分组",
    label: round.label,
    total,
    correct,
    wrong: wrongItems.length,
    learningStats,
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
  applyPendingThemeIfIdle();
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
  const learningStats = session.learningStats;
  elements.resultLearningSummary.hidden = !learningStats;
  if (learningStats) {
    elements.resultLearningSummary.textContent =
      `本组新学 ${learningStats.learned} · 首次答对 ${learningStats.firstCorrect} · ` +
      `强化后答对 ${learningStats.reinforcedCorrect} · 仍需复习 ${learningStats.stillWrong}`;
  }
  elements.resultScope.textContent = `抽背范围：${session.scopeLabel || "全部分组"}`;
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
  const canStartBatchTest =
    session.label === "new-learn" &&
    state.learningBatch?.stage === "learn" &&
    state.learningBatch?.keys?.length > 0;
  elements.startBatchTestButton.hidden = !canStartBatchTest;
  elements.restartRoundButton.textContent =
    session.label === "batch-test" ? "开始下一组" : "重新开始一轮";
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
      (!historyKeys.has(pending.key) || pending.reinforcement === true) &&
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
  saved.reinforcement = saved.reinforcement || {
    entries: {},
    requiredStreak: {},
    correctStreak: {},
    lastWrongOption: {},
  };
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
    groups: state.groups,
    learningProgress: state.learningProgress,
    wordMarks: state.wordMarks,
    settings: {
      mode: state.settings.mode,
      count: state.settings.count,
      wordbook: state.settings.wordbook,
      memorizeCount: state.settings.memorizeCount,
      memorizeWordbook: state.settings.memorizeWordbook,
      quizGroupIds: state.settings.quizGroupIds,
      autoSyncEnabled: state.settings.autoSyncEnabled,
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
    "correctStreak",
    "wrongStreak",
    "lastReviewedAt",
    "nextReviewAt",
    "reviewIntervalDays",
    "lastResult",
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
    "groups",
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
        Number(word.correctStreak || 0),
        Number(word.wrongStreak || 0),
        word.lastReviewedAt || "",
        word.nextReviewAt || "",
        Number(word.reviewIntervalDays || 0),
        word.lastResult || "",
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
        wordGroupIds(word).map(groupName).join("；"),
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
  const groupNames = listValue(raw.groups ?? raw["分组"]);
  const groupIdsFromNames = groupNames
    .map(
      (name) =>
        state.groups.find(
          (group) =>
            group.name.toLocaleLowerCase("zh-CN") ===
            name.toLocaleLowerCase("zh-CN")
        )?.id
    )
    .filter(Boolean);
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
    correctStreak: Math.max(0, Number(raw.correctStreak || 0)),
    wrongStreak: Math.max(0, Number(raw.wrongStreak || 0)),
    lastReviewedAt: Number(raw.lastReviewedAt || 0) || null,
    nextReviewAt: Number(raw.nextReviewAt || 0) || null,
    reviewIntervalDays: Math.max(0, Number(raw.reviewIntervalDays || 0)),
    lastResult:
      raw.lastResult === "correct" ||
      raw.lastResult === "wrong" ||
      raw.lastResult === "hard"
        ? raw.lastResult
        : "",
    answerHistory: Array.isArray(raw.answerHistory)
      ? raw.answerHistory.slice(-40)
      : [],
    reviewSchemaVersion: 2,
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
    groupIds: [
      ...new Set([...normalizeGroupIds(raw.groupIds), ...groupIdsFromNames]),
    ],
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
    let importedGroups = null;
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
      importedGroups = Array.isArray(payload?.groups) ? payload.groups : null;
    }
    if (!Array.isArray(rawWords)) throw new Error("备份中缺少 words 数组。");

    if (importedGroups) {
      state.groups = normalizeGroups([...state.groups, ...importedGroups]);
      await saveLibraryGroups();
    }

    const importedWords = rawWords.map(normalizeImportedWord).filter(Boolean);
    let added = 0;
    let updated = 0;
    let keptManual = 0;
    const updates = [];
    for (const incoming of importedWords) {
      const existing = state.wordMap.get(incoming.key);
      if (existing) {
        incoming.groupIds = [
          ...new Set([...normalizeGroupIds(existing.groupIds), ...incoming.groupIds]),
        ];
      }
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
      state.settings.quizGroupIds = normalizeGroupIds(importedSettings.quizGroupIds);
      if (!state.settings.quizGroupIds.length) state.settings.quizGroupIds = ["all"];
      if (typeof importedSettings.autoSyncEnabled === "boolean") {
        state.settings.autoSyncEnabled = importedSettings.autoSyncEnabled;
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
    if (button.dataset.view) {
      button.addEventListener("click", () => {
        const view = button.dataset.view;
        switchView(view);
        if (view === "memorize" && !state.memorizeSession) {
          startMemorizeSession();
        }
      });
    }
  }
  elements.myLibraryButton.addEventListener("click", () => switchView("library"));
  elements.myGroupsButton.addEventListener("click", () => {
    renderGroupManager();
    elements.groupsDialog.showModal();
  });
  elements.myStatsButton.addEventListener("click", () => switchView("stats"));
  elements.myDataButton.addEventListener("click", () => switchView("data"));
  elements.myThemeButton.addEventListener("click", () => {
    renderThemeDialog();
    elements.themeDialog.showModal();
  });
  elements.mySyncButton.addEventListener("click", handleCloudSync);
  elements.startLearningButton.addEventListener("click", () => {
    if (state.round) {
      switchView("quiz");
      return;
    }
    if (state.memorizeSession) {
      switchView("memorize");
      return;
    }
    switchView("study");
  });
  elements.chooseGroupButton.addEventListener("click", () => switchView("study"));
  elements.homeLearnCard.addEventListener("click", async () => {
    if (state.round) {
      switchView("quiz");
      return;
    }
    if (state.memorizeSession) {
      switchView("memorize");
      return;
    }
    state.settings.studyPhase = "learn";
    await saveSettings();
    switchView("study");
  });
  elements.homeReviewCard.addEventListener("click", async () => {
    state.settings.studyPhase = "review";
    await saveSettings();
    switchView("study");
  });
  elements.homeLibraryButton.addEventListener("click", () => switchView("library"));
  elements.resumeLearningButton.addEventListener("click", () => {
    if (state.round) switchView("quiz");
    else if (state.memorizeSession) switchView("memorize");
    else if (state.lastResult?.wrongWords?.length) startWrongReview();
    else switchView("stats");
  });
  elements.classifyBackHomeButton.addEventListener("click", () => switchView("home"));
  elements.classifyLibraryButton.addEventListener("click", () => switchView("library"));
  elements.classificationGroupList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-classify-group]");
    if (!button) return;
    const id = button.dataset.classifyGroup;
    if (id === "all") {
      state.settings.quizGroupIds = ["all"];
    } else {
      const selected = new Set(
        normalizeGroupIds(state.settings.quizGroupIds).filter((value) => value !== "all")
      );
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      state.settings.quizGroupIds = selected.size ? [...selected] : ["none"];
    }
    await saveSettings();
    renderGroupControls();
    updateQuizPoolCount();
  });
  for (const button of [
    elements.quizBackClassifyButton,
    elements.quizTopClassifyButton,
  ]) {
    button.addEventListener("click", () => switchView("study"));
  }
  for (const button of [
    elements.quizBackHomeButton,
    elements.quizTopHomeButton,
    elements.resultHomeButton,
  ]) {
    button.addEventListener("click", () => switchView("home"));
  }
  elements.themeButton.addEventListener("click", () => {
    renderThemeDialog();
    elements.themeDialog.showModal();
  });
  elements.themePreviewGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-id]");
    if (!button) return;
    const theme = themeById(button.dataset.themeId);
    if (theme) applyTheme(theme, { manual: true });
  });
  elements.shuffleThemeButton.addEventListener("click", () => {
    const current = themeById(state.theme.activeId) || DAILY_THEMES[0];
    applyTheme(themeAfter(current.id), { manual: true });
  });
  elements.restoreThemeButton.addEventListener("click", () => {
    try {
      localStorage.removeItem(`${THEME_STORAGE_PREFIX}${state.theme.dateKey}`);
    } catch {
      // Ignore storage restrictions.
    }
    applyTheme(themeForDate(state.theme.dateKey), { manual: false });
  });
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
  elements.conflictKeepLocal.addEventListener("click", () =>
    handleConflictChoice("local")
  );
  elements.conflictUseCloud.addEventListener("click", () =>
    handleConflictChoice("cloud")
  );
  elements.conflictMerge.addEventListener("click", () =>
    handleConflictChoice("merge")
  );
  elements.autoSyncToggle.addEventListener("change", async () => {
    state.settings.autoSyncEnabled = elements.autoSyncToggle.checked;
    state.cloud.setAutoSyncEnabled(state.settings.autoSyncEnabled);
    await saveSettings();
    if (state.settings.autoSyncEnabled && state.cloud.signedIn) {
      state.cloud.syncNow({ reason: "auto-enabled" }).catch(() => {});
    }
  });
  elements.serviceState.addEventListener("click", () => {
    if (state.cloud.signedIn && state.cloud.getState().status === "error") {
      handleCloudSync();
    }
  });
  elements.logoutButton.addEventListener("click", handleCloudLogout);
  elements.changePasswordForm.addEventListener("submit", handlePasswordChange);
  window.addEventListener("vocab-cloud-applied", async () => {
    if (!state.initialized) return;
    try {
      await reloadAfterCloudChange();
    } catch (error) {
      toast(`应用云端更新失败：${error.message}`, "error", 5500);
    }
  });
  window.addEventListener("hashchange", () => {
    const view = window.location.hash.replace(/^#/, "");
    switchView(view, { updateHash: false });
  });
  window.addEventListener("popstate", () => {
    const view = window.location.hash.replace(/^#/, "") || "home";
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
  for (const [container, mode] of [
    [elements.addGroupPicker, "add"],
    [elements.editGroupPicker, "edit"],
    [elements.quizGroupPicker, "quiz"],
  ]) {
    container.addEventListener("change", async (event) => {
      const input = event.target.closest("[data-group-choice]");
      if (!input) return;
      if (mode === "quiz") {
        if (input.value === "all" && input.checked) {
          state.settings.quizGroupIds = ["all"];
        } else {
          const selected = selectedGroupValues(elements.quizGroupPicker).filter(
            (value) => value !== "all"
          );
          state.settings.quizGroupIds = selected.length ? selected : ["none"];
        }
        await saveSettings();
        renderGroupControls();
        updateQuizPoolCount();
      } else {
        state.groupSelection[mode] = selectedGroupValues(container);
      }
    });
  }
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
    if (state.aiConfigured !== true) {
      elements.aiToggle.checked = false;
      toast(state.aiHealthError || "AI 服务当前不可用。", "error");
      return;
    }
    state.settings.aiEnabled = elements.aiToggle.checked;
    await saveSettings();
    updateAIAccessUI();
    toast(
      state.settings.aiEnabled
        ? "已开启当前账号的 AI 辅助；登录失效时会自动刷新令牌。"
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
  elements.libraryGroupFilter.addEventListener("change", () => {
    state.library.groupFilter = elements.libraryGroupFilter.value;
    state.library.page = 1;
    renderLibrary();
  });
  elements.clearLibraryFilters.addEventListener("click", () => {
    state.library.groupFilter = "all";
    state.library.markFilter = "all";
    state.library.query = "";
    state.library.page = 1;
    elements.librarySearch.value = "";
    renderGroupControls();
    renderLibrary();
  });
  elements.manageGroupsButton.addEventListener("click", () => {
    renderGroupManager();
    elements.groupsDialog.showModal();
  });
  elements.toggleGroupTags.addEventListener("click", () => {
    state.library.showGroups = !state.library.showGroups;
    renderLibrary();
  });
  elements.createGroupForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const created = await createGroup(elements.newGroupName.value);
    if (created) {
      elements.newGroupName.value = "";
      elements.newGroupName.focus();
    }
  });
  elements.groupManageList.addEventListener("click", async (event) => {
    const rename = event.target.closest("[data-rename-group]");
    if (rename) {
      await renameGroup(rename.dataset.renameGroup);
      return;
    }
    const remove = event.target.closest("[data-delete-group]");
    if (remove) await deleteGroup(remove.dataset.deleteGroup);
  });
  elements.libraryFilterBar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-library-filter]");
    if (!button) return;
    state.library.markFilter = button.dataset.libraryFilter;
    state.library.page = 1;
    renderLibrary();
  });
  elements.bulkAddGroupButton.addEventListener("click", () => applyBulkGroupOperation("add"));
  elements.bulkRemoveGroupButton.addEventListener("click", () =>
    applyBulkGroupOperation("remove")
  );
  elements.bulkMoveGroupButton.addEventListener("click", () =>
    applyBulkGroupOperation("move")
  );
  elements.bulkClearSelectionButton.addEventListener("click", () => {
    state.library.selectedKeys.clear();
    renderLibrary();
  });
  elements.selectAllWords.addEventListener("change", () => {
    for (const word of filteredWords().slice(
      (state.library.page - 1) * state.library.pageSize,
      state.library.page * state.library.pageSize
    )) {
      if (elements.selectAllWords.checked) state.library.selectedKeys.add(word.key);
      else state.library.selectedKeys.delete(word.key);
    }
    renderLibrary();
  });
  elements.wordTableBody.addEventListener("change", (event) => {
    const checkbox = event.target.closest("[data-select-word]");
    if (!checkbox) return;
    if (checkbox.checked) state.library.selectedKeys.add(checkbox.dataset.selectWord);
    else state.library.selectedKeys.delete(checkbox.dataset.selectWord);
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
    renderGroupControls();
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
  elements.memoryQuickChoices.addEventListener("click", (event) => {
    const button = event.target.closest("[data-memory-choice-key]");
    if (button) answerMemoryQuickChoice(button.dataset.memoryChoiceKey);
  });
  elements.prevMemoryButton.addEventListener("click", previousMemoryCard);
  elements.nextMemoryButton.addEventListener("click", nextMemoryCard);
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
  elements.memoryTestButton.addEventListener("click", startMemoryBatchTest);
  elements.startQuizButton.addEventListener("click", startRegularRound);
  elements.quickStartButton.addEventListener("click", () => {
    elements.quizMode.value = "choice";
    elements.quizCount.value = "10";
    state.settings.mode = "choice";
    state.settings.count = "10";
    saveSettings();
    startRegularRound();
  });

  elements.answerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitCurrentAnswer(false);
  });
  elements.answerChoices.addEventListener("click", (event) => {
    const button = event.target.closest("[data-choice-key]");
    const option = state.round?.current?.options?.find(
      (item) => item.key === button?.dataset.choiceKey
    );
    if (option) submitChoiceAnswer(option);
  });
  elements.reviewRatingControls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-review-rating]");
    if (button) submitReviewRating(Number(button.dataset.reviewRating));
  });
  elements.choiceSkipButton.addEventListener("click", () => submitCurrentAnswer(true));
  elements.quizUndoButton.addEventListener("click", undoQuizAnswer);
  elements.quizStarButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) toggleWordMark(state.round?.wordbookId || "local", word.key, "starred");
  });
  elements.quizFamiliarButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) toggleWordMark(state.round?.wordbookId || "local", word.key, "familiar");
  });
  elements.quizSpellingButton.addEventListener("click", toggleQuizSpellingMode);
  elements.quizReplayMenuButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word);
  });
  elements.quizReportButton.addEventListener("click", reportCurrentWord);
  elements.quizSkipMenuButton.addEventListener("click", () => submitCurrentAnswer(true));
  elements.quizBackGroupMenuButton.addEventListener("click", () => switchView("study"));
  elements.skipQuestionButton.addEventListener("click", () => submitCurrentAnswer(true));
  elements.nextQuestionButton.addEventListener("click", advanceQuestion);
  elements.feedbackAgainButton.addEventListener("click", markCurrentWordForgottenAgain);
  elements.feedbackDetails.addEventListener("click", (event) => {
    const button = event.target.closest("[data-feedback-speak]");
    if (button?.dataset.feedbackSpeak) speakWord(button.dataset.feedbackSpeak);
  });
  elements.speechRate.addEventListener("input", () => {
    elements.speechRateValue.textContent = Number(elements.speechRate.value).toFixed(2);
  });
  elements.speechRate.addEventListener("change", async () => {
    state.settings.rate = Number(elements.speechRate.value);
    elements.quizSpeechRate.value = String(state.settings.rate);
    await saveSettings();
  });
  elements.quizSpeechRate.addEventListener("input", () => {
    elements.speechRate.value = elements.quizSpeechRate.value;
    elements.speechRateValue.textContent = Number(elements.quizSpeechRate.value).toFixed(2);
  });
  elements.quizSpeechRate.addEventListener("change", async () => {
    state.settings.rate = Number(elements.quizSpeechRate.value);
    elements.speechRate.value = String(state.settings.rate);
    elements.speechRateValue.textContent = Number(state.settings.rate).toFixed(2);
    applySettingsToForm();
    await saveSettings();
  });
  for (const button of $$("[data-quiz-rate]")) {
    button.addEventListener("click", async () => {
      state.settings.rate = Number(button.dataset.quizRate);
      applySettingsToForm();
      await saveSettings();
    });
  }
  elements.voiceSelect.addEventListener("change", async () => {
    state.settings.voiceURI = elements.voiceSelect.value;
    await saveSettings();
  });
  for (const [button, locale] of [
    [elements.voiceUsButton, "en-US"],
    [elements.voiceUkButton, "en-GB"],
  ]) {
    button.addEventListener("click", async () => {
      const voice =
        state.speech.voices.find((item) => item.lang.toLowerCase() === locale.toLowerCase()) ||
        state.speech.voices.find((item) =>
          item.lang.toLowerCase().startsWith(locale.slice(0, 2).toLowerCase())
        );
      if (!voice) {
        toast(
          locale === "en-US"
            ? "设备未提供美式英文语音。"
            : "设备未提供英式英文语音。",
          "error"
        );
        return;
      }
      state.settings.voiceURI = voice.voiceURI;
      elements.voiceSelect.value = voice.voiceURI;
      await saveSettings();
      speakWord("Hello", { quiet: true });
    });
  }
  elements.playAudioButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word);
  });
  elements.replayAudioButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word);
  });
  elements.slowReplayButton.addEventListener("click", () => {
    const word = currentRoundWord();
    if (word) speakWord(word.word, { rate: 0.6 });
  });
  elements.endRoundButton.addEventListener("click", async () => {
    if (!state.round) return;
    if (window.confirm("提前结束本轮并保存目前已作答的成绩吗？")) {
      await finishActiveRound();
    }
  });
  elements.restartRoundButton.addEventListener("click", startRegularRound);
  elements.startBatchTestButton.addEventListener("click", startBatchTest);
  elements.reviewWrongButton.addEventListener("click", startWrongReview);
  elements.studyPhaseTabs.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-study-phase]");
    if (!button) return;
    state.settings.studyPhase = button.dataset.studyPhase;
    await saveSettings();
    renderStudyPhase();
    updateQuizPoolCount();
  });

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

function mountQuizStage() {
  const stage = $(".quiz-stage");
  if (stage && elements.quizStageMount && stage.parentElement !== elements.quizStageMount) {
    elements.quizStageMount.append(stage);
  }
}

async function initialize() {
  bindEvents();
  mountQuizStage();
  initializePWA().catch(() => {});
  try {
    await db.openDatabase();
    await loadAllData();
  } catch (error) {
    setFatal(`IndexedDB 初始化失败：${error.message}。请检查浏览器隐私设置或存储空间。`);
    return;
  }
  applySettingsToForm();
  initializeDailyTheme();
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
  const requestedView = window.location.hash.replace(/^#/, "") || "home";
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
