import { getConfig, isAIConfigured } from "./config.js";
import { recognizeWithAI, AIServiceError } from "./ai-service.js";
import { validateRecognitionInput, ValidationError } from "./validation.js";
import { readJsonBody, sendJson, RequestError } from "./request.js";

const rateWindows = new Map();

function clientAddress(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) return forwarded.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function allowRequest(req, requestsPerMinute) {
  const now = Date.now();
  const windowStart = now - 60_000;
  const key = clientAddress(req);
  const entries = (rateWindows.get(key) || []).filter((time) => time > windowStart);
  if (entries.length >= requestsPerMinute) {
    rateWindows.set(key, entries);
    return false;
  }
  entries.push(now);
  rateWindows.set(key, entries);
  if (rateWindows.size > 2_000) {
    for (const [address, times] of rateWindows) {
      if (!times.some((time) => time > windowStart)) rateWindows.delete(address);
    }
  }
  return true;
}

export function publicHealthPayload(env = process.env) {
  const config = getConfig(env);
  return {
    ok: true,
    aiConfigured: isAIConfigured(config),
    batchSize: config.batchSize,
    maxInputChars: config.maxInputChars,
  };
}

export async function handleHealth(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "只支持 GET。" } });
    return;
  }
  sendJson(res, 200, publicHealthPayload());
}

export async function handleRecognize(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, {
      error: { code: "METHOD_NOT_ALLOWED", message: "只支持 POST。" },
    });
    return;
  }

  const config = getConfig();
  if (!allowRequest(req, config.requestsPerMinute)) {
    sendJson(res, 429, {
      error: {
        code: "SERVER_RATE_LIMITED",
        message: "请求过于频繁，请稍后再试。",
        retryable: true,
      },
    });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const words = validateRecognitionInput(body, {
      batchSize: config.batchSize,
      maxInputChars: config.maxInputChars,
    });
    const result = await recognizeWithAI(words, config);
    sendJson(res, 200, result);
  } catch (error) {
    if (error instanceof RequestError || error instanceof ValidationError) {
      sendJson(res, error.status || 400, {
        error: {
          code: error.code || "INVALID_REQUEST",
          message: error.message,
          retryable: false,
        },
      });
      return;
    }
    if (error instanceof AIServiceError) {
      sendJson(res, error.status, {
        error: {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
        },
      });
      return;
    }

    console.error("[recognize] unexpected error:", error?.name || "UnknownError");
    sendJson(res, 500, {
      error: {
        code: "INTERNAL_ERROR",
        message: "服务器内部错误，请稍后重试。",
        retryable: true,
      },
    });
  }
}
