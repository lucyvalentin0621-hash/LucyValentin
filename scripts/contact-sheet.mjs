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
const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
await page.goto(
  pathToFileURL(
    path.resolve("art-source/contact.html")
  ).href,
  { waitUntil: "networkidle" }
);
await page.screenshot({
  path: "test-results/art-contact.png",
  fullPage: true,
});
await browser.close();
