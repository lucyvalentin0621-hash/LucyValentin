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

function parseColor(value) {
  const hex = String(value).match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    return [
      Number.parseInt(hex[1].slice(0, 2), 16),
      Number.parseInt(hex[1].slice(2, 4), 16),
      Number.parseInt(hex[1].slice(4, 6), 16),
      1,
    ];
  }
  const match = String(value).match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i
  );
  if (!match) throw new Error(`Unsupported color: ${value}`);
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    match[4] === undefined ? 1 : Number(match[4]),
  ];
}

function composite(foreground, background) {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  return [
    fg[0] * fg[3] + bg[0] * (1 - fg[3]),
    fg[1] * fg[3] + bg[1] * (1 - fg[3]),
    fg[2] * fg[3] + bg[2] * (1 - fg[3]),
    1,
  ];
}

function luminance(color) {
  const [r, g, b] = color.slice(0, 3).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const first = luminance(parseColor(a));
  const second = luminance(parseColor(b));
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test("daily themes are 30 complete bundled Pexels photographs", () => {
  assert.ok(DAILY_THEMES.length >= 30);
  assert.equal(new Set(DAILY_THEMES.map((theme) => theme.id)).size, DAILY_THEMES.length);
  assert.equal(
    new Set(DAILY_THEMES.map((theme) => theme.backgroundDesktop)).size,
    DAILY_THEMES.length
  );
  const categories = new Set(DAILY_THEMES.map((theme) => theme.category));
  for (const category of [
    "street-life",
    "city-street",
    "market",
    "daily-life",
    "transport",
    "night-city",
    "nature",
  ]) {
    assert.equal(categories.has(category), true, `missing ${category}`);
  }
  assert.ok(new Set(DAILY_THEMES.map((theme) => theme.photoStyle)).size >= 10);
  for (const theme of DAILY_THEMES) {
    assert.ok(theme.name);
    assert.ok(theme.category);
    assert.ok(theme.photoStyle);
    assert.ok(theme.location);
    assert.ok(theme.cardColor);
    assert.ok(theme.titleColor);
    assert.ok(theme.textColor);
    assert.ok(theme.accentColor);
    assert.ok(theme.backgroundDesktop);
    assert.ok(theme.backgroundMobile);
    assert.ok(theme.attribution.author);
    assert.match(theme.attribution.source, /^https:\/\/www\.pexels\.com\/photo\/\d+\/$/);
    assert.match(theme.attribution.licenseUrl, /^https:\/\/www\.pexels\.com\/license\/$/);
    assert.equal(theme.attribution.downloadedAt, "2026-12-07");
    assert.match(theme.desktopFocus, /^\d{1,3}% \d{1,3}%$/);
    assert.match(theme.mobileFocus, /^\d{1,3}% \d{1,3}%$/);
    assert.equal(existsSync(path.join(rootDir, "public", theme.backgroundDesktop)), true);
    assert.equal(existsSync(path.join(rootDir, "public", theme.backgroundMobile)), true);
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

test("thirty consecutive days use every photograph once and never repeat adjacent days", () => {
  const start = Date.UTC(2026, 0, 1);
  const seen = new Set();
  let previous = "";
  for (let offset = 0; offset < 30; offset += 1) {
    const date = new Date(start + offset * 86_400_000);
    const key = date.toISOString().slice(0, 10);
    const theme = themeForDate(key);
    assert.notEqual(theme.backgroundDesktop, previous, `${key} repeated adjacent photo`);
    assert.equal(seen.has(theme.backgroundDesktop), false, `${key} repeated a photo`);
    seen.add(theme.backgroundDesktop);
    previous = theme.backgroundDesktop;
  }
  assert.equal(seen.size, DAILY_THEMES.length);
  const nextDay = new Date(start + 30 * 86_400_000).toISOString().slice(0, 10);
  assert.notEqual(themeForDate(nextDay).backgroundDesktop, previous);
});

test("every theme keeps title, body and accent text above WCAG AA", () => {
  for (const theme of DAILY_THEMES) {
    const card = composite(theme.cardColor, theme.fallbackColor);
    for (const color of [theme.titleColor, theme.textColor, theme.mutedColor]) {
      assert.ok(
        contrast(
          `rgb(${card[0]},${card[1]},${card[2]})`,
          color
        ) >= 4.5,
        `${theme.id} contrast ${color}`
      );
    }
    assert.ok(
      contrast(theme.accentColor, theme.accentText) >= 4.5,
      `${theme.id} accent contrast`
    );
  }
});
