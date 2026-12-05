import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(rootDir, "public", "data", "wordbooks");
const shardRoot = path.join(sourceDir, "shards");
const fullCopyDir = path.join(rootDir, "data", "wordbooks-full");
const shardSize = 100;

fs.mkdirSync(fullCopyDir, { recursive: true });

for (const id of ["ielts", "dse", "cet4", "cet6"]) {
  const fullPath = path.join(sourceDir, `${id}.json`);
  const data = JSON.parse(fs.readFileSync(fullPath, "utf8"));
  const outputDir = path.join(shardRoot, id);
  fs.mkdirSync(outputDir, { recursive: true });
  const shards = [];
  const wordShards = {};
  for (let start = 0, index = 0; start < data.words.length; start += shardSize, index += 1) {
    const words = data.words.slice(start, start + shardSize);
    for (const word of words) wordShards[word.key] = index;
    shards.push({ index, start, count: words.length });
    fs.writeFileSync(
      path.join(outputDir, `${String(index).padStart(3, "0")}.json`),
      JSON.stringify({
        id,
        shard: index,
        start,
        words,
      })
    );
  }
  fs.writeFileSync(
    path.join(outputDir, "manifest.json"),
    JSON.stringify({
      id,
      title: data.title,
      shortTitle: data.shortTitle,
      description: data.description,
      sourceLabel: data.sourceLabel,
      sourceNote: data.sourceNote,
      count: data.count,
      shardSize,
      version: "2026-12-05-v2",
      generatedAt: new Date().toISOString(),
      shards,
      wordShards,
    })
  );
  fs.copyFileSync(fullPath, path.join(fullCopyDir, `${id}.json`));
  fs.unlinkSync(fullPath);
  console.log(`${id}: ${data.count} words, ${shards.length} shards`);
}
