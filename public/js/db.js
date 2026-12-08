import { nextQuizReview } from "./core.js";

const DB_NAME = "vocab-trail-db";
const DB_VERSION = 4;
const WORDS = "words";
const SESSIONS = "sessions";
const SETTINGS = "settings";
const TOMBSTONES = "tombstones";
const WORDBOOKS = "wordbook_cache";

let dbPromise;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB 事务已中止"));
  });
}

function emitDataChange(collection, keys = []) {
  if (typeof globalThis.dispatchEvent !== "function") return;
  globalThis.dispatchEvent(
    new CustomEvent("vocab-data-changed", {
      detail: { collection, keys },
    })
  );
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ||
    `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function tombstoneFor(collection, recordKey, deletedAt = Date.now()) {
  return {
    id: `${collection}:${recordKey}`,
    collection,
    recordKey,
    deletedAt,
  };
}

export function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) {
      reject(new Error("当前浏览器不支持 IndexedDB，无法保存词库。"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORDS)) {
        const words = db.createObjectStore(WORDS, { keyPath: "key" });
        words.createIndex("updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains(SESSIONS)) {
        const sessions = db.createObjectStore(SESSIONS, {
          keyPath: "id",
          autoIncrement: true,
        });
        sessions.createIndex("completedAt", "completedAt");
      }
      if (!db.objectStoreNames.contains(SETTINGS)) {
        db.createObjectStore(SETTINGS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(TOMBSTONES)) {
        const tombstones = db.createObjectStore(TOMBSTONES, { keyPath: "id" });
        tombstones.createIndex("deletedAt", "deletedAt");
      }
      if (request.transaction && db.objectStoreNames.contains(WORDBOOKS)) {
        db.deleteObjectStore(WORDBOOKS);
      }
      if (!db.objectStoreNames.contains(WORDBOOKS)) {
        db.createObjectStore(WORDBOOKS, { keyPath: "cacheKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export async function getAllWords() {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readonly");
  const words = await requestToPromise(transaction.objectStore(WORDS).getAll());
  return words.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getWord(key) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readonly");
  return requestToPromise(transaction.objectStore(WORDS).get(key));
}

export async function putWord(word, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readwrite");
  transaction.objectStore(WORDS).put(word);
  await transactionDone(transaction);
  if (!silent) emitDataChange(WORDS, [word.key]);
  return word;
}

export async function putWords(words, { silent = false } = {}) {
  if (!words.length) return;
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readwrite");
  const store = transaction.objectStore(WORDS);
  for (const word of words) store.put(word);
  await transactionDone(transaction);
  if (!silent) emitDataChange(WORDS, words.map((word) => word.key));
}

export async function deleteWord(key, { tombstone = true, silent = false } = {}) {
  const db = await openDatabase();
  const stores = tombstone ? [WORDS, TOMBSTONES] : [WORDS];
  const transaction = db.transaction(stores, "readwrite");
  transaction.objectStore(WORDS).delete(key);
  if (tombstone) {
    transaction.objectStore(TOMBSTONES).put(tombstoneFor(WORDS, key));
  }
  await transactionDone(transaction);
  if (!silent) emitDataChange(WORDS, [key]);
}

export async function deleteAllWords({ silent = false } = {}) {
  const db = await openDatabase();
  const readTransaction = db.transaction(WORDS, "readonly");
  const keys = await requestToPromise(readTransaction.objectStore(WORDS).getAllKeys());
  const transaction = db.transaction([WORDS, TOMBSTONES], "readwrite");
  transaction.objectStore(WORDS).clear();
  const tombstoneStore = transaction.objectStore(TOMBSTONES);
  const deletedAt = Date.now();
  for (const key of keys) {
    tombstoneStore.put(tombstoneFor(WORDS, key, deletedAt));
  }
  await transactionDone(transaction);
  if (!silent) emitDataChange(WORDS, keys);
  return keys;
}

export async function updateWordAfterAnswer(
  key,
  isCorrect,
  { silent = false, reinforcement = null } = {}
) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readwrite");
  const store = transaction.objectStore(WORDS);
  const word = await requestToPromise(store.get(key));
  if (word) {
    const now = Date.now();
    const previousState = {
      correctCount: word.correctCount,
      wrongCount: word.wrongCount,
      correctStreak: word.correctStreak,
      wrongStreak: word.wrongStreak,
      lastReviewedAt: word.lastReviewedAt,
      nextReviewAt: word.nextReviewAt,
      reviewIntervalDays: word.reviewIntervalDays,
      lastResult: word.lastResult,
    };
    word.correctCount = Number(word.correctCount || 0) + (isCorrect ? 1 : 0);
    word.wrongCount = Number(word.wrongCount || 0) + (isCorrect ? 0 : 1);
    const schedule = nextQuizReview(word, isCorrect, now);
    word.correctStreak = schedule.correctStreak;
    word.wrongStreak = schedule.wrongStreak;
    word.lastReviewedAt = now;
    word.lastAnsweredAt = now;
    word.lastResult = isCorrect ? "correct" : "wrong";
    word.nextReviewAt = schedule.nextReviewAt;
    word.reviewIntervalDays = schedule.intervalDays;
    word.errorCount = word.wrongCount;
    word.consecutiveErrors = word.wrongStreak;
    word.sessionErrorCount = isCorrect
      ? 0
      : Number(word.sessionErrorCount || 0) + 1;
    word.reinforcementCorrectStreak = isCorrect
      ? Number(word.reinforcementCorrectStreak || 0) + 1
      : 0;
    if (reinforcement) {
      word.sessionErrorCount = Math.max(
        0,
        Number(reinforcement.sessionErrorCount || 0)
      );
      word.consecutiveErrors = Math.max(
        0,
        Number(reinforcement.consecutiveErrors || 0)
      );
      word.reinforcementCorrectStreak = Math.max(
        0,
        Number(reinforcement.reinforcementCorrectStreak || 0)
      );
      word.repeatWrongOptionCount = Math.max(
        0,
        Number(reinforcement.repeatWrongOptionCount || 0)
      );
    }
    word.answerHistory = [
      ...(Array.isArray(word.answerHistory) ? word.answerHistory : []),
      { correct: Boolean(isCorrect), answeredAt: now, previousState },
    ].slice(-40);
    word.updatedAt = now;
    store.put(word);
  }
  await transactionDone(transaction);
  if (word && !silent) emitDataChange(WORDS, [key]);
  return word;
}

export async function updateWordAfterReview(key, rating, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readwrite");
  const store = transaction.objectStore(WORDS);
  const word = await requestToPromise(store.get(key));
  if (word) {
    const now = Date.now();
    const previousState = {
      correctCount: word.correctCount,
      wrongCount: word.wrongCount,
      correctStreak: word.correctStreak,
      wrongStreak: word.wrongStreak,
      lastReviewedAt: word.lastReviewedAt,
      nextReviewAt: word.nextReviewAt,
      reviewIntervalDays: word.reviewIntervalDays,
      lastResult: word.lastResult,
    };
    const normalizedRating = [0, 1, 2].includes(Number(rating)) ? Number(rating) : 0;
    if (normalizedRating === 2) {
      const schedule = nextQuizReview(word, true, now);
      word.correctCount = Number(word.correctCount || 0) + 1;
      word.correctStreak = schedule.correctStreak;
      word.wrongStreak = 0;
      word.nextReviewAt = schedule.nextReviewAt;
      word.reviewIntervalDays = schedule.intervalDays;
      word.lastResult = "correct";
    } else if (normalizedRating === 1) {
      word.correctStreak = 0;
      word.wrongStreak = 0;
      word.nextReviewAt = now + 86_400_000;
      word.reviewIntervalDays = 1;
      word.lastResult = "hard";
    } else {
      const schedule = nextQuizReview(word, false, now);
      word.wrongCount = Number(word.wrongCount || 0) + 1;
      word.correctStreak = 0;
      word.wrongStreak = schedule.wrongStreak;
      word.nextReviewAt = schedule.nextReviewAt;
      word.reviewIntervalDays = schedule.intervalDays;
      word.lastResult = "wrong";
    }
    word.lastReviewedAt = now;
    word.lastAnsweredAt = now;
    word.answerHistory = [
      ...(Array.isArray(word.answerHistory) ? word.answerHistory : []),
      { reviewRating: normalizedRating, answeredAt: now, previousState },
    ].slice(-40);
    word.updatedAt = now;
    word.errorCount = Number(word.wrongCount || 0);
    word.consecutiveErrors = Number(word.wrongStreak || 0);
    word.reinforcementCorrectStreak =
      normalizedRating === 2
        ? Number(word.reinforcementCorrectStreak || 0) + 1
        : 0;
    store.put(word);
  }
  await transactionDone(transaction);
  if (word && !silent) emitDataChange(WORDS, [key]);
  return word;
}

export async function reverseLastWordAnswer(key, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDS, "readwrite");
  const store = transaction.objectStore(WORDS);
  const word = await requestToPromise(store.get(key));
  if (word && Array.isArray(word.answerHistory) && word.answerHistory.length) {
    const history = [...word.answerHistory];
    const last = history.pop();
    if (last?.previousState) {
      Object.assign(word, last.previousState);
      word.answerHistory = history;
      word.updatedAt = Date.now();
      store.put(word);
    }
  }
  await transactionDone(transaction);
  if (word && !silent) emitDataChange(WORDS, [key]);
  return word;
}

export async function getAllSessions(limit = 20) {
  const db = await openDatabase();
  const transaction = db.transaction(SESSIONS, "readonly");
  const sessions = await requestToPromise(transaction.objectStore(SESSIONS).getAll());
  return sessions
    .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0))
    .slice(0, limit);
}

export async function addSession(session, keep = 20, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(SESSIONS, "readwrite");
  const store = transaction.objectStore(SESSIONS);
  const storedSession = {
    ...session,
    syncId: session.syncId || newId(),
  };
  const request = store.add(storedSession);
  const id = await requestToPromise(request);
  await transactionDone(transaction);

  const sessions = await getAllSessions(1000);
  if (sessions.length > keep) {
    const trim = db.transaction(SESSIONS, "readwrite");
    const trimStore = trim.objectStore(SESSIONS);
    for (const old of sessions.slice(keep)) trimStore.delete(old.id);
    await transactionDone(trim);
  }
  if (!silent) emitDataChange(SESSIONS, [`${storedSession.syncId}`]);
  return { ...storedSession, id };
}

export async function ensureSessionSyncIds({ silent = true } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(SESSIONS, "readwrite");
  const store = transaction.objectStore(SESSIONS);
  const sessions = await requestToPromise(store.getAll());
  const changed = [];
  for (const session of sessions) {
    if (!session.syncId) {
      session.syncId = newId();
      store.put(session);
      changed.push(session.syncId);
    }
  }
  await transactionDone(transaction);
  if (changed.length && !silent) emitDataChange(SESSIONS, changed);
  return sessions;
}

export async function deleteSessionBySyncId(syncId, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(SESSIONS, "readwrite");
  const store = transaction.objectStore(SESSIONS);
  const sessions = await requestToPromise(store.getAll());
  for (const session of sessions) {
    if (session.syncId === syncId) store.delete(session.id);
  }
  await transactionDone(transaction);
  if (!silent) emitDataChange(SESSIONS, [syncId]);
}

export async function getSetting(key, fallback = null) {
  const db = await openDatabase();
  const transaction = db.transaction(SETTINGS, "readonly");
  const result = await requestToPromise(transaction.objectStore(SETTINGS).get(key));
  return result ? result.value : fallback;
}

export async function getSettingRecord(key) {
  const db = await openDatabase();
  const transaction = db.transaction(SETTINGS, "readonly");
  return requestToPromise(transaction.objectStore(SETTINGS).get(key));
}

export async function setSetting(
  key,
  value,
  { updatedAt = Date.now(), silent = false } = {}
) {
  const db = await openDatabase();
  const transaction = db.transaction(SETTINGS, "readwrite");
  transaction.objectStore(SETTINGS).put({ key, value, updatedAt });
  await transactionDone(transaction);
  if (!silent) emitDataChange(SETTINGS, [key]);
}

export async function deleteSetting(key, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(SETTINGS, "readwrite");
  transaction.objectStore(SETTINGS).delete(key);
  await transactionDone(transaction);
  if (!silent) emitDataChange(SETTINGS, [key]);
}

export async function deleteAllUserData() {
  const db = await openDatabase();
  const transaction = db.transaction([WORDS, SESSIONS, SETTINGS, TOMBSTONES], "readwrite");
  transaction.objectStore(WORDS).clear();
  transaction.objectStore(SESSIONS).clear();
  transaction.objectStore(SETTINGS).clear();
  transaction.objectStore(TOMBSTONES).clear();
  await transactionDone(transaction);
}

export async function getAllTombstones() {
  const db = await openDatabase();
  const transaction = db.transaction(TOMBSTONES, "readonly");
  return requestToPromise(transaction.objectStore(TOMBSTONES).getAll());
}

export async function putTombstone(tombstone, { silent = false } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(TOMBSTONES, "readwrite");
  transaction.objectStore(TOMBSTONES).put(tombstone);
  await transactionDone(transaction);
  if (!silent) emitDataChange(tombstone.collection, [tombstone.recordKey]);
}

export async function putTombstones(tombstones, { silent = false } = {}) {
  if (!tombstones.length) return;
  const db = await openDatabase();
  const transaction = db.transaction(TOMBSTONES, "readwrite");
  const store = transaction.objectStore(TOMBSTONES);
  for (const tombstone of tombstones) store.put(tombstone);
  await transactionDone(transaction);
  if (!silent) {
    emitDataChange("tombstones", tombstones.map((tombstone) => tombstone.id));
  }
}

export async function deleteTombstone(id, { silent = true } = {}) {
  const db = await openDatabase();
  const transaction = db.transaction(TOMBSTONES, "readwrite");
  transaction.objectStore(TOMBSTONES).delete(id);
  await transactionDone(transaction);
  if (!silent) emitDataChange("tombstones", [id]);
}

export async function clearTombstones() {
  const db = await openDatabase();
  const transaction = db.transaction(TOMBSTONES, "readwrite");
  transaction.objectStore(TOMBSTONES).clear();
  await transactionDone(transaction);
}

export async function getCachedWordbook(id) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDBOOKS, "readonly");
  return requestToPromise(transaction.objectStore(WORDBOOKS).get(id));
}

export async function getAllCachedWordbooks() {
  const db = await openDatabase();
  const transaction = db.transaction(WORDBOOKS, "readonly");
  return requestToPromise(transaction.objectStore(WORDBOOKS).getAll());
}

export async function putCachedWordbook(book) {
  const db = await openDatabase();
  const transaction = db.transaction(WORDBOOKS, "readwrite");
  transaction.objectStore(WORDBOOKS).put(book);
  await transactionDone(transaction);
}

export { emitDataChange };

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
