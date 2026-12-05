import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const sourceDir = path.resolve("art-source");
const outputDir = path.resolve("public/art/daily");
const images = [
  ["pixabay-1959227.jpg", "golden-dawn.webp"],
  ["pixabay-5299607.jpg", "alpine-mist.webp"],
  ["pixabay-7543273.jpg", "rose-summit.webp"],
  ["unsplash-4ReskwNsh68.jpg", "blue-ice.webp"],
  ["unsplash-5P_9s7TIyGU.jpg", "green-botany.webp"],
  ["unsplash-7S21XSxKxVk.jpg", "quiet-glacier.webp"],
  ["unsplash-CAHxx7c4H4Q.jpg", "snow-branch.webp"],
];

const server = http.createServer((request, response) => {
  const requested = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (requested === "/") {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<!doctype html><title>Art</title>");
    return;
  }
  const file = path.resolve(sourceDir, `.${requested}`);
  if (!file.startsWith(sourceDir + path.sep) || !fs.existsSync(file)) {
    response.writeHead(404);
    response.end();
    return;
  }
  response.writeHead(200, { "Content-Type": "image/jpeg" });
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

fs.mkdirSync(outputDir, { recursive: true });
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`);
  for (const [input, output] of images) {
    const dataUrl = await page.evaluate(async ({ input }) => {
      const image = new Image();
      image.src = `/${input}`;
      await image.decode();
      const width = 1600;
      const height = 900;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const sourceWidth = width / scale;
      const sourceHeight = height / scale;
      context.drawImage(
        image,
        (image.naturalWidth - sourceWidth) / 2,
        (image.naturalHeight - sourceHeight) / 2,
        sourceWidth,
        sourceHeight,
        0,
        0,
        width,
        height
      );
      return canvas.toDataURL("image/webp", 0.82);
    }, { input });
    const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
    fs.writeFileSync(path.join(outputDir, output), bytes);
    console.log(`${output}: ${(bytes.length / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
  server.close();
}
