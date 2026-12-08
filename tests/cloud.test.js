import test from "node:test";
import assert from "node:assert/strict";
import { CloudService } from "../public/js/cloud.js";

test("cloud configuration accepts a public Supabase key", () => {
  const cloud = new CloudService({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "sb_publishable_example",
  });
  assert.equal(cloud.configured, true);
  assert.equal(cloud.configError, "");
});

test("cloud configuration rejects a secret service key in the browser", () => {
  const cloud = new CloudService({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "sb_secret_do-not-expose",
  });
  assert.equal(cloud.configured, false);
  assert.match(cloud.configError, /secret key/i);
});

test("cloud auto sync can be disabled without disabling manual sync configuration", () => {
  const cloud = new CloudService({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "sb_publishable_example",
  });
  cloud.setAutoSyncEnabled(false);
  assert.equal(cloud.getState().autoSyncEnabled, false);
  cloud.setAutoSyncEnabled(true);
  assert.equal(cloud.getState().autoSyncEnabled, true);
});

test("word conflict merge keeps both meanings and group memberships", () => {
  const cloud = new CloudService({
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "sb_publishable_example",
  });
  const merged = cloud.mergeConflictPayload(
    {
      key: "apple",
      word: "apple",
      meanings: ["苹果", "苹果公司"],
      groupIds: ["group-a"],
      correctCount: 3,
      wrongCount: 2,
      updatedAt: 100,
    },
    {
      key: "apple",
      word: "apple",
      meanings: ["苹果", "苹果树"],
      groupIds: ["group-b"],
      correctCount: 5,
      wrongCount: 1,
      updatedAt: 200,
    }
  );
  assert.deepEqual(new Set(merged.meanings), new Set(["苹果", "苹果树", "苹果公司"]));
  assert.deepEqual(new Set(merged.groupIds), new Set(["group-a", "group-b"]));
  assert.equal(merged.correctCount, 5);
  assert.equal(merged.wrongCount, 2);
});

test("AI health check uses the public HTTPS function endpoint", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let requestedMethod = "";
  globalThis.fetch = async (url, options = {}) => {
    requestedUrl = String(url);
    requestedMethod = options.method || "GET";
    return new Response(
      JSON.stringify({
        status: "ok",
        aiConfigured: true,
        authRequired: false,
        guestAiEnabled: false,
        batchSize: 8,
        guestBatchSize: 0,
        maxInputChars: 80,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const cloud = new CloudService({
      supabaseUrl: "https://example.supabase.co",
      supabaseAnonKey: "sb_publishable_example",
    });
    const health = await cloud.healthCheck();
    assert.equal(
      requestedUrl,
      "https://example.supabase.co/functions/v1/recognize"
    );
    assert.equal(requestedMethod, "GET");
    assert.equal(health.guestAiEnabled, false);
    assert.equal(health.guestBatchSize, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("expired AI sessions refresh the login token before retrying", async () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const storage = new Map();
  const requests = [];
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  globalThis.fetch = async (url, options = {}) => {
    requests.push({
      url: String(url),
      authorization: options.headers?.Authorization || options.headers?.authorization || "",
      apikey: options.headers?.apikey || "",
    });
    if (String(url).includes("grant_type=refresh_token")) {
      return new Response(
        JSON.stringify({
          access_token: "refreshed-token",
          refresh_token: "refresh-token",
          expires_in: 3600,
          user: { id: "user-1", email: "owner@example.com" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({
        items: [
          {
            word: "apple",
            meanings: ["苹果"],
            partOfSpeech: "n.",
            recognized: true,
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const cloud = new CloudService({
      supabaseUrl: "https://example.supabase.co",
      supabaseAnonKey: "sb_publishable_example",
    });
    cloud.user = { id: "user-1", email: "owner@example.com" };
    cloud.session = {
      access_token: "expired-token",
      refresh_token: "refresh-token",
      expires_at: 0,
      user: cloud.user,
    };
    const result = await cloud.recognizeWords(["apple"]);
    assert.equal(result.items[0].meanings[0], "苹果");
    assert.match(requests[0].url, /grant_type=refresh_token/);
    assert.equal(requests[1].authorization, "Bearer refreshed-token");
    assert.equal(requests[1].apikey, "sb_publishable_example");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
});
