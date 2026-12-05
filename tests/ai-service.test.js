import test from "node:test";
import assert from "node:assert/strict";
import { recognizeWithAI } from "../lib/ai-service.js";
import { getConfig } from "../lib/config.js";

const config = getConfig({
  AI_BASE_URL: "https://mock.invalid/v1",
  AI_API_KEY: "server-only-test-key",
  AI_MODEL: "mock-model",
  AI_TIMEOUT_MS: "5000",
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("malformed AI JSON is retried exactly once and then accepted", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    calls += 1;
    requests.push(JSON.parse(options.body));
    if (calls === 1) {
      return jsonResponse({
        choices: [{ message: { content: "```json\nnot allowed\n```" } }],
      });
    }
    return jsonResponse({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [
                {
                  word: "apple",
                  meanings: ["苹果"],
                  partOfSpeech: "n.",
                  recognized: true,
                },
              ],
            }),
          },
        },
      ],
    });
  };
  try {
    const result = await recognizeWithAI([{ word: "apple", key: "apple" }], config);
    assert.equal(calls, 2);
    assert.deepEqual(result.items[0].meanings, ["苹果"]);
    assert.match(requests[0].messages[1].content, /"apple"/);
    assert.equal(requests[0].response_format.type, "json_object");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalid AI structure fails clearly after one automatic retry", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return jsonResponse({
      choices: [{ message: { content: '{"items":[]}' } }],
    });
  };
  try {
    await assert.rejects(
      () => recognizeWithAI([{ word: "apple", key: "apple" }], config),
      (error) => error.code === "AI_INVALID_JSON" && /数量不匹配/.test(error.message)
    );
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("request timeout is surfaced as a clear retryable error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  };
  try {
    await assert.rejects(
      () =>
        recognizeWithAI([{ word: "apple", key: "apple" }], {
          ...config,
          timeoutMs: 5,
        }),
      (error) => error.code === "AI_TIMEOUT" && error.status === 504
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
