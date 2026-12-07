import path from "node:path";
import { pathToFileURL } from "node:url";

const defaultPlaywright =
  "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const { chromium } = await import(
  pathToFileURL(path.join(defaultPlaywright, "index.mjs")).href
);
const browser = await chromium.launch({
  executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
const auditPage = process.env.PHOTO_AUDIT_MOBILE
  ? "art-source/photo-audit-mobile.html"
  : "art-source/photo-audit.html";
const outputPath = process.env.PHOTO_AUDIT_MOBILE
  ? "test-results/photo-audit-mobile.png"
  : "test-results/photo-audit.png";
await page.goto(
  pathToFileURL(
    path.resolve(auditPage)
  ).href,
  { waitUntil: "networkidle" }
);
await page.screenshot({
  path: outputPath,
  fullPage: true,
});
await browser.close();
