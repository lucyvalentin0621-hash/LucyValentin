import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildDir = path.join(rootDir, "data-build");
const outputDir = path.join(rootDir, "public", "data", "wordbooks");
const dataRequire = createRequire(path.join(buildDir, "package.json"));
const wordnet = dataRequire("wordnet");
const OpenCC = dataRequire("opencc-js");
const toSimplified = OpenCC.Converter({ from: "hk", to: "cn" });

const atlasWords = JSON.parse(
  fs.readFileSync(path.join(buildDir, "word-atlas.json"), "utf8")
);
const tatotebaSentences = JSON.parse(
  fs.readFileSync(
    path.join(
      buildDir,
      "node_modules",
      "tatoeba-sentence-pairs-in-mandarin-chinese-english",
      "sentences.json"
    ),
    "utf8"
  )
);
const cetSource = fs.readFileSync(
  path.join(buildDir, "node_modules", "dsh-cet-vocab", "client.js"),
  "utf8"
);
const cetMatch = cetSource.match(/const CET_WORDS = (\{.*?\});\s*\n/s);
if (!cetMatch) throw new Error("Could not parse CET_WORDS from dsh-cet-vocab.");
const cetWords = JSON.parse(cetMatch[1]).words;

const POS_MAP = {
  n: "n.",
  v: "v.",
  vt: "v.",
  vi: "v.",
  a: "adj.",
  adj: "adj.",
  ad: "adv.",
  adv: "adv.",
  prep: "prep.",
  conj: "conj.",
  pron: "pron.",
  num: "num.",
  interj: "interj.",
  aux: "aux.",
};

const CET_BOOKS = {
  cet4: {
    title: "大学英语四级",
    shortTitle: "CET-4",
    description:
      "ECDICT MIT 标签词表，四级 3849 个高级学习词条，包含中文释义和开放词典补全信息。",
    sourceLabel: "ECDICT CET-4 标签词表 · 非官方完整大纲转载",
    sourceNote:
      "词目来自 ECDICT 的 CET-4/CET-6 标签集合，不是对 NEEA 官方 PDF 的逐字转载；如官方文档更新，请以 NEEA 最新大纲为准。",
    filter: (word) => word.b === 1 || word.b === 2,
  },
  cet6: {
    title: "大学英语六级",
    shortTitle: "CET-6",
    description:
      "ECDICT MIT 标签词表，六级 5407 个进阶词条，重点覆盖抽象表达、阅读和写作词汇。",
    sourceLabel: "ECDICT CET-6 标签词表 · 非官方完整大纲转载",
    sourceNote:
      "词目来自 ECDICT 的 CET-4/CET-6 标签集合，不是对 NEEA 官方 PDF 的逐字转载；如官方文档更新，请以 NEEA 最新大纲为准。",
    filter: (word) => word.b === 2 || word.b === 3,
  },
};

const cleanWord = (value) => String(value || "").replace(/\s+/g, " ").trim();
const unique = (values, limit = 8) => [
  ...new Set(values.map(cleanWord).filter(Boolean)),
].slice(0, limit);

function cleanChinese(value) {
  return String(value || "")
    .replace(/^\[[^\]]+\]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildTatoebaIndex(targetWords) {
  const targets = new Set(
    [...targetWords]
      .map((word) => word.toLowerCase())
      .filter((word) => /^[a-z][a-z'-]*$/.test(word))
  );
  const examples = new Map();
  for (const [, chineseRaw, , english] of tatotebaSentences) {
    if (!english || !chineseRaw) continue;
    const tokens = english.toLowerCase().match(/[a-z]+(?:['-][a-z]+)*/g) || [];
    if (!tokens.length || tokens.length > 28) continue;
    for (const token of new Set(tokens)) {
      if (!targets.has(token) || examples.has(token)) continue;
      const chinese = toSimplified(String(chineseRaw)).replace(/\s+/g, " ").trim();
      if (!chinese) continue;
      examples.set(token, {
        en: cleanWord(english),
        zh: chinese,
      });
    }
  }
  return examples;
}

async function mapConcurrent(items, concurrency, task) {
  const output = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await task(items[index], index);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return output;
}

function parseWordAtlasEntry(entry, sourceBook) {
  const meanings = unique(
    entry.senses.flatMap((sense) =>
      String(sense.zh || "")
        .split(/[；;]/)
        .map(cleanWord)
    ),
    8
  );
  const partOfSpeech = unique(
    entry.senses.map((sense) => sense.pos).filter(Boolean),
    5
  ).join(" / ");
  const derivatives = unique(
    (entry.fam || []).map((item) =>
      String(item)
        .replace(/\s*\([^)]*\)\s*$/, "")
        .trim()
    ),
    6
  ).filter((item) => item.toLowerCase() !== entry.w.toLowerCase());
  return {
    key: entry.w.toLowerCase(),
    word: entry.w,
    meanings: meanings.length ? meanings : ["暂无可靠中文释义"],
    partOfSpeech,
    phonetic: entry.uk || entry.us || "",
    synonyms: unique(entry.syn || [], 6),
    derivatives,
    example: entry.ex?.[0]?.en
      ? { en: cleanWord(entry.ex[0].en), zh: cleanWord(entry.ex[0].zh) }
      : null,
    collocations: unique(entry.col || [], 4),
    recognized: meanings.length > 0,
    source: sourceBook,
    cefr: entry.cefr || "",
    topic: entry.topic || "",
    sourceNote:
      sourceBook === "ielts"
        ? "Word Atlas contributors · CC BY 4.0 · 非官方完整雅思词表"
        : "Word Atlas academic topic selection · CC BY 4.0 · 非官方完整DSE词表",
  };
}

function parseCetEntry(entry, sourceBook) {
  const meanings = [];
  const parts = [];
  for (const rawLine of String(entry.t || "").split("\\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([a-z]{1,7})\.\s*(.*)$/i);
    const posKey = match?.[1]?.toLowerCase();
    if (posKey && POS_MAP[posKey]) parts.push(POS_MAP[posKey]);
    const body = cleanChinese(match ? match[2] : line);
    for (const item of body.split(/[,，]/)) {
      const meaning = item
        .replace(/^\[[^\]]+\]\s*/, "")
        .replace(/\.{3,}/g, "")
        .trim();
      if (meaning && /[\u3400-\u9fff]/.test(meaning) && meanings.length < 8) {
        meanings.push(meaning);
      }
    }
    if (meanings.length >= 8) break;
  }
  return {
    key: entry.w.toLowerCase(),
    word: entry.w,
    meanings: unique(meanings, 8),
    partOfSpeech: unique(parts, 4).join(" / "),
    phonetic: entry.p || "",
    synonyms: [],
    derivatives: [],
    example: null,
    collocations: [],
    recognized: meanings.length > 0,
    source: sourceBook,
    cefr: "",
    topic: "",
    sourceNote:
      "ECDICT CET tag word list · MIT · 词条并非官方 PDF 逐字转载",
  };
}

async function main() {
  await wordnet.init(path.join(buildDir, "node_modules", "wordnet", "db"));

  const academicTopics = new Set([
    "education",
    "society",
    "thinking",
    "work",
    "economy",
    "media",
    "government",
    "science",
    "health",
    "arts",
    "environment",
    "history",
    "technology",
  ]);
  const dsePool = atlasWords
    .filter((entry) => academicTopics.has(entry.topic))
    .sort((a, b) => {
      const level = { A2: 0, B1: 1, B2: 2, C1: 3 };
      const levelDiff = (level[a.cefr] ?? 9) - (level[b.cefr] ?? 9);
      return levelDiff || a.w.localeCompare(b.w);
    });
  const dseSelected = dsePool.filter((entry) => ["B1", "B2"].includes(entry.cefr));
  for (const entry of dsePool.filter((entry) => entry.cefr === "C1")) {
    if (dseSelected.length >= 3000) break;
    dseSelected.push(entry);
  }
  const dseWords = dseSelected.slice(0, 3000).map((entry) =>
    parseWordAtlasEntry(entry, "dse")
  );
  const ieltsWords = atlasWords.map((entry) => parseWordAtlasEntry(entry, "ielts"));

  const cetExamples = buildTatoebaIndex(
    new Set(cetWords.map((entry) => entry.w.toLowerCase()))
  );

  const wordNetWords = [
    ...new Set(
      [
        ...cetWords.map((entry) => entry.w),
        ...atlasWords
          .filter((entry) => !entry.syn?.length || !entry.fam?.length)
          .map((entry) => entry.w),
      ].map((word) => cleanWord(word).toLowerCase())
    ),
  ].filter((word) => /^[a-z][a-z'-]*$/.test(word));

  console.error(`Collecting WordNet data for ${wordNetWords.length} words...`);
  const wordNetMap = new Map(
    await mapConcurrent(wordNetWords, 40, async (word) => {
      try {
        const definitions = await wordnet.lookup(word);
        const synonyms = [];
        const derivatives = [];
        for (const definition of definitions) {
          for (const item of definition.meta?.words || []) {
            if (item.word?.toLowerCase() !== word) synonyms.push(item.word);
          }
          for (const pointer of definition.meta?.pointers || []) {
            if (pointer.pointerSymbol !== "+") continue;
            for (const item of pointer.data?.meta?.words || []) {
              if (item.word?.toLowerCase() !== word) derivatives.push(item.word);
            }
          }
        }
        return [
          word,
          {
            synonyms: unique(synonyms, 6),
            derivatives: unique(derivatives, 5),
          },
        ];
      } catch {
        return [word, { synonyms: [], derivatives: [] }];
      }
    })
  );

  for (const word of [...ieltsWords, ...dseWords]) {
    const extra = wordNetMap.get(word.key);
    if (!word.synonyms.length) word.synonyms = extra?.synonyms || [];
    if (!word.derivatives.length) word.derivatives = extra?.derivatives || [];
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const writeBook = (id, metadata, words) => {
    const output = {
      id,
      ...metadata,
      count: words.length,
      version: "2026-12-05",
      generatedAt: new Date().toISOString(),
      words,
    };
    fs.writeFileSync(path.join(outputDir, `${id}.json`), JSON.stringify(output));
    console.error(`${id}: ${words.length} entries`);
  };

  writeBook(
    "ielts",
    {
      title: "雅思开放词库",
      shortTitle: "IELTS",
      description:
        "7298 条开放雅思学习词条，含中文释义、词性、近义词、词族和中英双语例句。",
      sourceLabel: "Word Atlas · CC BY 4.0 · 非官方完整词表",
      sourceNote:
        "内容由 Word Atlas 项目生成并经结构校验，尚未逐条人工审校；不是官方雅思词表。",
    },
    ieltsWords
  );
  writeBook(
    "dse",
    {
      title: "DSE 学术主题词书",
      shortTitle: "DSE",
      description:
        "从开放雅思学习词库中按 B1/B2/C1 和学术主题精选 3000 条，供 HKDSE 学术阅读与写作拓展。",
      sourceLabel: "EDB / HKEAA 主题方向 + Word Atlas 开放数据精选",
      sourceNote:
        "HKDSE 没有固定完整官方词表；本词书是 B1-C1 学术主题精选，不是官方认定词表。",
    },
    dseWords
  );

  for (const [id, metadata] of Object.entries(CET_BOOKS)) {
    const selected = cetWords
      .filter(metadata.filter)
      .sort((a, b) => (a.f || 0) - (b.f || 0) || a.i - b.i);
    const words = selected.map((entry) => {
      const word = parseCetEntry(entry, id);
      const extra = wordNetMap.get(word.key);
      const atlas = atlasWords.find((item) => item.w.toLowerCase() === word.key);
      const atlasEntry = atlas ? parseWordAtlasEntry(atlas, id) : null;
      word.synonyms = unique(
        atlasEntry?.synonyms?.length ? atlasEntry.synonyms : extra?.synonyms || [],
        6
      );
      word.derivatives = unique(
        atlasEntry?.derivatives?.length
          ? atlasEntry.derivatives
          : extra?.derivatives || [],
        6
      );
      word.example =
        atlasEntry?.example || cetExamples.get(word.key) || null;
      word.collocations = atlasEntry?.collocations || [];
      word.cefr = atlasEntry?.cefr || "";
      word.topic = atlasEntry?.topic || "";
      return word;
    });
    writeBook(
      id,
      {
        title: metadata.title,
        shortTitle: metadata.shortTitle,
        description: metadata.description,
        sourceLabel: metadata.sourceLabel,
        sourceNote: metadata.sourceNote,
      },
      words
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
