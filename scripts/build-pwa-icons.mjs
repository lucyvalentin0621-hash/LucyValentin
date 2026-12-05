import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = path.resolve(process.cwd());
const favicon = path.join(rootDir, "public", "favicon.svg");
const outputDir = path.join(rootDir, "public", "icons");

const server = http.createServer((request, response) => {
  if (request.url === "/favicon.svg") {
    response.writeHead(200, { "Content-Type": "image/svg+xml" });
    fs.createReadStream(favicon).pipe(response);
    return;
  }
  response.writeHead(200, { "Content-Type": "text/html" });
  response.end("<!doctype html><title>icons</title>");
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

fs.mkdirSync(outputDir, { recursive: true });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`);
  for (const size of [180, 192, 512]) {
    const dataUrl = await page.evaluate(async (size) => {
      const image = new Image();
      image.src = "/favicon.svg";
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, size, size);
      return canvas.toDataURL("image/png");
    }, size);
    fs.writeFileSync(
      path.join(outputDir, `icon-${size}.png`),
      Buffer.from(dataUrl.split(",")[1], "base64")
    );
  }
} finally {
  await browser.close();
  server.close();
}
