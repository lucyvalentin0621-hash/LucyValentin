const DEFAULT_BATCH_SIZE = 8;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_INPUT_CHARS = 80;
const DEFAULT_REQUESTS_PER_MINUTE = 20;

function boundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function getConfig(env = process.env) {
  return {
    baseUrl: String(env.AI_BASE_URL || "").trim(),
    apiKey: String(env.AI_API_KEY || "").trim(),
    model: String(env.AI_MODEL || "").trim(),
    batchSize: boundedInteger(env.AI_BATCH_SIZE, DEFAULT_BATCH_SIZE, 1, 20),
    timeoutMs: boundedInteger(env.AI_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 5_000, 60_000),
    maxInputChars: boundedInteger(env.AI_MAX_INPUT_CHARS, DEFAULT_MAX_INPUT_CHARS, 20, 160),
    requestsPerMinute: boundedInteger(
      env.AI_REQUESTS_PER_MINUTE,
      DEFAULT_REQUESTS_PER_MINUTE,
      1,
      120
    ),
  };
}

export function isAIConfigured(config) {
  const keyLooksUnset =
    !config.apiKey ||
    /^(?:replace|your|example|demo|test|填写|请填写|你的)/i.test(config.apiKey) ||
    /api[_-]?key[_-]?here/i.test(config.apiKey);
  return Boolean(config.baseUrl && config.model && !keyLooksUnset);
}

export function chatCompletionsUrl(baseUrl) {
  const trimmed = String(baseUrl || "").trim().replace(/\/+$/, "");
  return /\/chat\/completions$/i.test(trimmed)
    ? trimmed
    : `${trimmed}/chat/completions`;
}
