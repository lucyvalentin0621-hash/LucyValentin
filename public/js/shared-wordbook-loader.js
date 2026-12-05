import {
  getAllCachedWordbooks,
  getCachedWordbook,
  putCachedWordbook,
} from "./db.js";

const BOOK_VERSION = "2026-12-05-v2";
const inflight = new Map();
const manifestCache = new Map();
const shardCache = new Map();

function cacheId(kind, bookId, shard = null) {
  return shard === null ? `${kind}:${bookId}` : `${kind}:${bookId}:${shard}`;
}

function validateManifest(data, expectedId) {
  if (
    !data ||
    data.id !== expectedId ||
    !Array.isArray(data.shards) ||
    !data.shards.length ||
    !data.wordShards
  ) {
    throw new Error("词书目录格式错误。");
  }
  return data;
}

function validateShard(data, expectedId, expectedShard) {
  if (
    !data ||
    data.id !== expectedId ||
    data.shard !== expectedShard ||
    !Array.isArray(data.words)
  ) {
    throw new Error("词书分片格式错误。");
  }
  return data;
}

async function fetchWithCache(cacheKey, url, validator) {
  if (inflight.has(cacheKey)) return inflight.get(cacheKey);
  const task = (async () => {
    const cached = await getCachedWordbook(cacheKey).catch(() => null);
    if (cached?.version === BOOK_VERSION) return validator(cached);
    if (!navigator.onLine && cached) return { ...validator(cached), offline: true };
    try {
      const response = await fetch(url, { cache: "no-cache" });
      if (!response.ok) throw new Error(`词书下载失败（HTTP ${response.status}）。`);
      const data = validator(await response.json());
      const record = {
        ...data,
        cacheKey,
        version: BOOK_VERSION,
        downloadedAt: Date.now(),
      };
      putCachedWordbook(record).catch(() => {});
      return record;
    } catch (error) {
      if (cached) return { ...validator(cached), offline: true };
      throw error;
    }
  })();
  inflight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflight.delete(cacheKey);
  }
}

export async function loadSharedManifest(metadata) {
  const id = metadata.id;
  if (manifestCache.has(id)) return manifestCache.get(id);
  const manifest = await fetchWithCache(
    cacheId("manifest", id),
    new URL(
      `data/wordbooks/shards/${encodeURIComponent(id)}/manifest.json?v=${BOOK_VERSION}`,
      document.baseURI
    ).href,
    (data) => validateManifest(data, id)
  );
  manifestCache.set(id, manifest);
  return manifest;
}

export async function loadSharedShard(manifest, index) {
  const id = manifest.id;
  const key = cacheId("shard", id, index);
  if (shardCache.has(key)) return shardCache.get(key);
  const shard = await fetchWithCache(
    key,
    new URL(
      `data/wordbooks/shards/${encodeURIComponent(id)}/${String(index).padStart(
        3,
        "0"
      )}.json?v=${BOOK_VERSION}`,
      document.baseURI
    ).href,
    (data) => validateShard(data, id, index)
  );
  shardCache.set(key, shard);
  return shard;
}

export async function findSharedWord(metadata, wordKey) {
  const key = String(wordKey ?? "").trim().toLocaleLowerCase("en-US");
  if (!key || !metadata?.id) return null;
  const manifest = await loadSharedManifest(metadata);
  const shardIndex = Number(manifest.wordShards?.[key]);
  if (!Number.isInteger(shardIndex) || shardIndex < 0) return null;
  const shard = await loadSharedShard(manifest, shardIndex);
  const word = shard.words.find(
    (item) => String(item.key).toLocaleLowerCase("en-US") === key
  );
  return word
    ? {
        word,
        bookId: metadata.id,
        bookTitle: metadata.title,
      }
    : null;
}

export async function getCachedShardIndexes(bookId) {
  const entries = await getAllCachedWordbooks().catch(() => []);
  const prefix = `shard:${bookId}:`;
  return entries
    .filter((entry) => entry.cacheKey?.startsWith(prefix))
    .map((entry) => Number(entry.shard))
    .filter(Number.isFinite);
}

export async function loadRandomSharedShard(manifest, { preferCached = false } = {}) {
  let indexes = manifest.shards.map((shard) => shard.index);
  if (preferCached || !navigator.onLine) {
    const cached = await getCachedShardIndexes(manifest.id);
    if (!cached.length) {
      throw new Error("当前离线，而且这个词书还没有缓存。请联网一次后再使用。");
    }
    indexes = cached;
  }
  const index = indexes[Math.floor(Math.random() * indexes.length)];
  return loadSharedShard(manifest, index);
}

export async function loadAllSharedShards(manifest, onProgress = () => {}) {
  const results = new Array(manifest.shards.length);
  let cursor = 0;
  let completed = 0;
  async function worker() {
    while (cursor < manifest.shards.length) {
      const position = cursor;
      cursor += 1;
      results[position] = await loadSharedShard(
        manifest,
        manifest.shards[position].index
      );
      completed += 1;
      onProgress(completed, manifest.shards.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, manifest.shards.length) }, () => worker()));
  return results.flatMap((shard) => shard.words);
}
