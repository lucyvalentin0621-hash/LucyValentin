import path from "node:path";
import { pathToFileURL } from "node:url";

const url = process.argv[2];
if (!url) throw new Error("Usage: node scripts/public-smoke.mjs <public-url>");

const defaultPlaywright =
  "C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright";
const playwrightRoot = process.env.PLAYWRIGHT_MODULE || defaultPlaywright;
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  ({ chromium } = await import(pathToFileURL(path.join(playwrightRoot, "index.mjs")).href));
}

const browser = await chromium.launch({
  executablePath:
    process.env.BROWSER_EXECUTABLE ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
});
const viewportWidth = Number(process.env.VIEWPORT_WIDTH || 390);
const viewportHeight = Number(process.env.VIEWPORT_HEIGHT || 844);
const page = await browser.newPage({
  viewport: { width: viewportWidth, height: viewportHeight },
});
const errors = [];
page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
page.on("console", (message) => {
  if (
    message.type() === "error" &&
    !message.text().startsWith("Failed to load resource:")
  ) {
    errors.push(`console: ${message.text()}`);
  }
});

try {
  await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
  if (process.env.HOME_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.HOME_SCREENSHOT_PATH, fullPage: true });
  }
  if (process.env.VIEWPORT_SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.VIEWPORT_SCREENSHOT_PATH });
  }
  await page.locator('.main-nav [data-view="shared"]').click();
  const books = await page.locator(".shared-book-tab").allTextContents();
  if (process.env.SCREENSHOT_PATH) {
    await page.screenshot({ path: process.env.SCREENSHOT_PATH, fullPage: true });
  }
  if (process.env.SECOND_VIEW) {
    const direct = page.locator(`.main-nav [data-view="${process.env.SECOND_VIEW}"]`);
    if (await direct.isVisible().catch(() => false)) {
      await direct.click();
    } else {
      await page.locator('.main-nav [data-view="my"]').click();
      await page.locator(`#my${process.env.SECOND_VIEW[0].toUpperCase()}${process.env.SECOND_VIEW.slice(1)}Button`).click();
    }
    await page.waitForTimeout(450);
    if (process.env.SECOND_SCREENSHOT_PATH) {
      await page.screenshot({
        path: process.env.SECOND_SCREENSHOT_PATH,
        fullPage: true,
      });
    }
  }
  const aiDisabledBeforeLogin = await page.locator("#aiToggle").isDisabled();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const accountButton = await page.locator("#accountButton").isVisible()
    ? page.locator("#accountButton")
    : page.locator("#profileNavButton");
  const accountBox = await accountButton.boundingBox();
  const navBox = await page.locator(".main-nav").boundingBox();
  let loginEnabled = true;
  if (process.env.SKIP_LOGIN !== "1") {
    if (await page.locator("#accountButton").isVisible()) {
      await page.locator("#accountButton").click();
    } else {
      await page.locator("#profileNavButton").click();
      await page.locator("#accountButton").click();
    }
    loginEnabled = !(await page.locator("#loginButton").isDisabled());
  }
  const scripts = await page.evaluate(() =>
    [...document.scripts].map((script) => ({
      src: script.src || "",
      type: script.type || "",
      textLength: script.textContent?.length || 0,
    }))
  );
  const anonymousAi = await page.evaluate(async () => {
    const config = globalThis.VOCAB_CLOUD_CONFIG;
    const response = await fetch(`${config.supabaseUrl}/functions/v1/recognize`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ items: ["apple"] }),
    });
    return {
      status: response.status,
      data: await response.json().catch(() => null),
    };
  });
  const result = {
    url,
    title: await page.title(),
    sharedBooks: books,
    aiDisabledBeforeLogin,
    accountBox,
    navBox,
    loginEnabled,
    anonymousAi,
    scripts,
    consoleErrors: errors,
    mobileOverflow: await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    ),
  };
  console.log(JSON.stringify(result, null, 2));
  if (
    errors.length ||
    !loginEnabled ||
    books.length !== 5 ||
    !aiDisabledBeforeLogin ||
    anonymousAi.status !== 401
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
