import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(rootDir, "public");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

const server = http.createServer((request, response) => {
  const requested = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (!requested.startsWith("/repo/")) {
    response.writeHead(404);
    response.end();
    return;
  }
  const relative = requested.slice("/repo/".length) || "index.html";
  const file = path.resolve(publicDir, relative);
  if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    response.writeHead(404);
    response.end();
    return;
  }
  response.writeHead(200, {
    "Content-Type": mime[path.extname(file)] || "application/octet-stream",
  });
  fs.createReadStream(file).pipe(response);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
const defaultPlaywright =
  "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const { chromium } = await import(
  pathToFileURL(path.join(defaultPlaywright, "index.mjs")).href
);
const browser = await chromium.launch({
  executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !message.text().startsWith("Failed to load resource:")
    ) {
      errors.push(message.text());
    }
  });
  await page.goto(`http://127.0.0.1:${port}/repo/`, { waitUntil: "networkidle" });
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.locator('[data-view="shared"]').click();
  await page.locator('[data-book-id="cet4"]').click();
  await page.waitForFunction(() =>
    document.querySelector("#sharedPageInfo")?.textContent.includes("第 1 / 77 页")
  );
  const result = {
    title: await page.title(),
    dailyImage: await page.locator(".hero-art").getAttribute("src"),
    sheetCount: await page.evaluate(() => document.styleSheets.length),
    hasCheckin: await page.locator("#checkInButton").count(),
    sharedPage: await page.locator("#sharedPageInfo").textContent(),
    manifestHref: await page.locator('link[rel="manifest"]').getAttribute("href"),
    serviceWorkerControlled: await page.evaluate(
      () => Boolean(navigator.serviceWorker.controller)
    ),
    errors,
  };
  await page.context().setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  result.offlineReloadTitle = await page.title();
  result.offlineHeading = await page.locator("#libraryHeading").count();
  await page.context().setOffline(false);
  console.log(JSON.stringify(result, null, 2));
  if (
    errors.length ||
    !result.dailyImage?.includes("/repo/assets/themes/") ||
    !result.serviceWorkerControlled ||
    !result.offlineReloadTitle.includes("词迹") ||
    result.offlineHeading !== 1
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.close();
}
