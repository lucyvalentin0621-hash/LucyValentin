import http from "node:http";
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleRecognize, handleHealth } from "./lib/api.js";
import { getConfig, isAIConfigured } from "./lib/config.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");

function loadLocalEnv() {
  const envPath = path.join(rootDir, ".env");
  try {
    const content = readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match || process.env[match[1]] !== undefined) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn("[env] 无法读取 .env，将仅使用系统环境变量。");
    }
  }
}

loadLocalEnv();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const securityHeaders = {
  "Content-Security-Policy":
    `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://*.supabase.co${
      process.env.VOCAB_ALLOW_LOCAL_CLOUD === "1" ? " http://127.0.0.1:*" : ""
    }; media-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

async function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    res.end("Method Not Allowed");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400, securityHeaders);
    res.end("Bad Request");
    return;
  }
  if (pathname === "/") pathname = "/index.html";

  const requestedPath = path.resolve(publicDir, `.${pathname}`);
  if (requestedPath !== publicDir && !requestedPath.startsWith(`${publicDir}${path.sep}`)) {
    res.writeHead(403, securityHeaders);
    res.end("Forbidden");
    return;
  }

  try {
    const info = await stat(requestedPath);
    if (!info.isFile()) throw new Error("Not a file");
    const body = await readFile(requestedPath);
    const extension = path.extname(requestedPath).toLowerCase();
    const isHtml = extension === ".html";
    res.writeHead(200, {
      ...securityHeaders,
      "Content-Type": MIME_TYPES[extension] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": isHtml ? "no-cache" : "public, max-age=300",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404, {
      ...securityHeaders,
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end("Not Found");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname === "/api/health") {
      for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
      await handleHealth(req, res);
      return;
    }
    if (pathname === "/api/recognize") {
      for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
      await handleRecognize(req, res);
      return;
    }
    if (pathname.startsWith("/api/")) {
      res.writeHead(404, {
        ...securityHeaders,
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "接口不存在。" } }));
      return;
    }
    await serveStatic(req, res);
  } catch (error) {
    console.error("[server] request failed:", error?.name || "UnknownError");
    if (!res.headersSent) {
      res.writeHead(500, {
        ...securityHeaders,
        "Content-Type": "text/plain; charset=utf-8",
      });
    }
    res.end("Internal Server Error");
  }
});

const port = Number.parseInt(process.env.PORT, 10) || 3000;
server.listen(port, () => {
  console.log(`词迹已启动：http://localhost:${port}`);
  if (!isAIConfigured(getConfig())) {
    console.warn("AI 环境变量未完整配置；词库和抽背可用，但自动识别不可用。");
  }
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
