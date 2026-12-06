import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DAILY_THEMES,
  themeAfter,
  themeById,
  themeForDate,
} from "../public/js/themes.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("daily themes are unique, complete and use bundled licensed backgrounds", () => {
  assert.ok(DAILY_THEMES.length >= 14);
  assert.equal(new Set(DAILY_THEMES.map((theme) => theme.id)).size, DAILY_THEMES.length);
  for (const theme of DAILY_THEMES) {
    assert.ok(theme.name);
    assert.ok(theme.cardColor);
    assert.ok(theme.titleColor);
    assert.ok(theme.textColor);
    assert.ok(theme.accentColor);
    assert.ok(theme.backgroundDesktop);
    assert.ok(theme.backgroundMobile);
    assert.ok(theme.attribution.author);
    assert.match(theme.attribution.source, /^https:\/\//);
    assert.equal(existsSync(path.join(rootDir, "public", theme.background)), true);
  }
});

test("theme selection is stable on the same date and changes on adjacent dates", () => {
  assert.equal(themeForDate("2026-12-06").id, themeForDate("2026-12-06").id);
  assert.notEqual(themeForDate("2026-12-06").id, themeForDate("2026-12-07").id);
  assert.notEqual(themeForDate("2026-12-07").id, themeForDate("2026-12-08").id);
  assert.notEqual(
    themeForDate("2026-12-06").backgroundDesktop,
    themeForDate("2026-12-07").backgroundDesktop
  );
  assert.equal(themeById(themeForDate("2026-12-06").id)?.id, themeForDate("2026-12-06").id);
});

test("theme rotation visits every theme without repeating consecutively", () => {
  const visited = new Set();
  let current = DAILY_THEMES[0];
  for (let index = 0; index < DAILY_THEMES.length; index += 1) {
    visited.add(current.id);
    const next = themeAfter(current.id);
    assert.notEqual(next.id, current.id);
    current = next;
  }
  assert.equal(visited.size, DAILY_THEMES.length);
});
