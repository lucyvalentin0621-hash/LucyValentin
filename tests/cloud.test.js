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
