import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, child) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("App server exited before becoming ready");
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Keep waiting while the child starts.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out waiting for app server");
}

test("Node server proxies strict JSON through an OpenAI-compatible endpoint", async (t) => {
  let aiCalls = 0;
  const aiServer = http.createServer(async (req, res) => {
    aiCalls += 1;
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(body.model, "mock-model");
    const userMessage = body.messages.at(-1).content;
    const words = JSON.parse(userMessage.split("\n").at(-1)).words;
    const meanings = { apple: ["苹果"], environment: ["环境"], "take off": ["起飞；脱下"] };
    const payload = {
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: words.map((word) => ({
                word,
                meanings: meanings[word] || ["测试释义"],
                partOfSpeech: word.includes(" ") ? "phr." : "n.",
                recognized: true,
              })),
            }),
          },
        },
      ],
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  });
  const aiPort = await listen(aiServer);
  t.after(() => close(aiServer));

  const appPort = await freePort();
  const child = spawn(process.execPath, ["server.js"], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(appPort),
      AI_BASE_URL: `http://127.0.0.1:${aiPort}/v1`,
      AI_API_KEY: "super-secret-integration-key",
      AI_MODEL: "mock-model",
      AI_BATCH_SIZE: "8",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  const baseUrl = `http://127.0.0.1:${appPort}`;
  await waitForServer(`${baseUrl}/api/health`, child);

  const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
  assert.equal(health.ok, true);
  assert.equal(health.aiConfigured, true);
  assert.equal(health.batchSize, 8);
  assert.equal(JSON.stringify(health).includes("super-secret"), false);
  assert.equal(JSON.stringify(health).includes("mock-model"), false);

  const first = await fetch(`${baseUrl}/api/recognize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: ["apple", "environment", "take off", "APPLE"] }),
  });
  assert.equal(first.status, 200);
  const firstData = await first.json();
  assert.equal(firstData.items.length, 3);
  assert.equal(new Set(firstData.items.map((item) => item.word.toLowerCase())).size, 3);
  assert.deepEqual(firstData.items[0].meanings, ["苹果"]);

  const bad = await fetch(`${baseUrl}/api/recognize`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items: ["包含中文"] }),
  });
  assert.equal(bad.status, 400);
  const badData = await bad.json();
  assert.equal(badData.error.code, "INVALID_INPUT");
  assert.equal(aiCalls, 1);

  const frontend = await readFile(path.join(rootDir, "public", "app.js"), "utf8");
  assert.equal(frontend.includes("super-secret-integration-key"), false);
  assert.equal(frontend.includes("AI_API_KEY="), false);
});
