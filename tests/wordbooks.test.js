import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const booksDir = path.join(rootDir, "data", "wordbooks-full");
const shardsDir = path.join(rootDir, "public", "data", "wordbooks", "shards");

test("large wordbooks contain thousands of usable entries", () => {
  const expected = {
    ielts: 7298,
    dse: 3000,
    cet4: 3849,
    cet6: 5407,
  };
  for (const [id, count] of Object.entries(expected)) {
    const data = JSON.parse(fs.readFileSync(path.join(booksDir, `${id}.json`), "utf8"));
    assert.equal(data.id, id);
    assert.equal(data.count, count);
    assert.equal(data.words.length, count);
    assert.equal(new Set(data.words.map((word) => word.key)).size, count);
    assert.ok(data.words.every((word) => word.word && word.meanings?.length));
    assert.ok(data.words.every((word) => /[\u3400-\u9fff]/.test(word.meanings.join(""))));
  }
});

test("open wordbooks provide substantial synonym, derivative and bilingual example coverage", () => {
  const minimumCoverage = {
    ielts: { synonyms: 0.7, derivatives: 0.75, examples: 0.95 },
    dse: { synonyms: 0.7, derivatives: 0.75, examples: 0.95 },
    cet4: { synonyms: 0.7, derivatives: 0.75, examples: 0.8 },
    cet6: { synonyms: 0.7, derivatives: 0.75, examples: 0.8 },
  };
  for (const [id, coverage] of Object.entries(minimumCoverage)) {
    const { words } = JSON.parse(
      fs.readFileSync(path.join(booksDir, `${id}.json`), "utf8")
    );
    const ratio = (predicate) => words.filter(predicate).length / words.length;
    assert.ok(ratio((word) => word.synonyms?.length) >= coverage.synonyms);
    assert.ok(ratio((word) => word.derivatives?.length) >= coverage.derivatives);
    assert.ok(
      ratio((word) => word.example?.en && word.example?.zh) >= coverage.examples
    );
  }
});

test("production wordbook directory exposes only lazy 100-word shards", () => {
  const expectedShards = { ielts: 73, dse: 30, cet4: 39, cet6: 55 };
  for (const [id, shardCount] of Object.entries(expectedShards)) {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(shardsDir, id, "manifest.json"), "utf8")
    );
    assert.equal(manifest.id, id);
    assert.equal(manifest.shardSize, 100);
    assert.equal(manifest.shards.length, shardCount);
    assert.equal(Object.keys(manifest.wordShards).length, manifest.count);
    assert.equal(fs.existsSync(path.join(booksDir, `${id}.json`)), true);
  }
});
