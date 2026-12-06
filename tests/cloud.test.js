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
