const ENGLISH_INPUT_PATTERN = /^[A-Za-z][A-Za-z\s'’\-]*$/;
const CHINESE_CHARACTER_PATTERN = /[\u3400-\u9fff]/;

export function normalizeSpaces(value) {
  return String(value ?? "")
    .replace(/\uFEFF/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export function toWordKey(value) {
  return normalizeSpaces(value).normalize("NFC").toLocaleLowerCase("en-US");
}

export function validateEnglishInput(value, maxLength = 80) {
  const word = normalizeSpaces(value);
  if (!word) return "";
  if (word.length > maxLength) return "";
  if (!ENGLISH_INPUT_PATTERN.test(word)) return "";
  return word;
}

export function parseInputText(text, maxLength = 80) {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  const lines = String(text ?? "").split(/\r?\n/);

  for (const rawLine of lines) {
    const line = normalizeSpaces(rawLine);
    if (!line) continue;
    const word = validateEnglishInput(line, maxLength);
    if (!word) {
      invalid.push(line.slice(0, 120));
      continue;
    }
    const key = toWordKey(word);
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push({ word, key });
  }

  return { valid, invalid };
}

function cleanPairDelimiter(value) {
  return String(value ?? "")
    .trim()
    .replace(/^[\s\-—–=:：,，、|/()（）]+/, "")
    .replace(/[\s\-—–=:：,，、|/()（）]+$/, "")
    .trim();
}

export function parseBilingualLine(rawLine, maxLength = 80) {
  const line = normalizeSpaces(rawLine);
  if (!line) return null;

  if (!CHINESE_CHARACTER_PATTERN.test(line)) {
    const word = validateEnglishInput(line, maxLength);
    return word
      ? { kind: "english", word, key: toWordKey(word), rawLine: line }
      : { kind: "invalid", rawLine: line, message: "这一行既不是有效英文，也没有中文释义。" };
  }

  const firstChineseIndex = line.search(CHINESE_CHARACTER_PATTERN);
  let englishPart = "";
  let chinesePart = "";

  if (firstChineseIndex > 0 && /[A-Za-z]/.test(line.slice(0, firstChineseIndex))) {
    englishPart = cleanPairDelimiter(line.slice(0, firstChineseIndex));
    chinesePart = cleanPairDelimiter(line.slice(firstChineseIndex));
  } else {
    const trailingEnglish = line.match(/([A-Za-z][A-Za-z\s'’\-]*)\s*[)）]?\s*$/);
    if (trailingEnglish) {
      englishPart = cleanPairDelimiter(trailingEnglish[1]);
      chinesePart = cleanPairDelimiter(line.slice(0, trailingEnglish.index));
    }
  }

  let partOfSpeech = "";
  const posMatch = englishPart.match(
    /^(.*?)\s+((?:n|v|vt|vi|adj|adv|prep|pron|conj|num|phr)\.?)$/i
  );
  if (posMatch) {
    englishPart = cleanPairDelimiter(posMatch[1]);
    partOfSpeech = posMatch[2].replace(/\.$/, "") + ".";
  }

  const word = validateEnglishInput(englishPart, maxLength);
  if (!word || !chinesePart) {
    return {
      kind: "invalid",
      rawLine: line,
      message: "中英词对格式无法识别，请使用“apple 苹果”或“take off 起飞；脱下”。",
    };
  }

  const normalizedMeanings = chinesePart.replace(/[、，,]/g, "；");
  const meanings = parseMeaningList(normalizedMeanings);
  if (!meanings.length) {
    return {
      kind: "invalid",
      rawLine: line,
      message: "中文释义不能为空。",
    };
  }

  return {
    kind: "local",
    word,
    key: toWordKey(word),
    meanings,
    partOfSpeech,
    rawLine: line,
  };
}

export function parseBilingualInput(text, maxLength = 80) {
  const local = [];
  const englishOnly = [];
  const invalid = [];
  const duplicates = [];
  const seen = new Set();

  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    const parsed = parseBilingualLine(rawLine, maxLength);
    if (!parsed) continue;
    if (parsed.kind === "invalid") {
      invalid.push(parsed);
      continue;
    }
    if (seen.has(parsed.key)) {
      duplicates.push(parsed);
      continue;
    }
    seen.add(parsed.key);
    if (parsed.kind === "local") local.push(parsed);
    else englishOnly.push(parsed);
  }

  return { local, englishOnly, invalid, duplicates };
}

export function mergeInputEntries(entries) {
  const output = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!entry?.key || seen.has(entry.key)) continue;
    seen.add(entry.key);
    output.push(entry);
  }
  return output;
}

export function shuffle(items, randomFn = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(randomFn() * (index + 1));
    [result[index], result[randomIndex]] = [result[randomIndex], result[index]];
  }
  return result;
}

export function secureRandom() {
  const array = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(array);
    return array[0] / 2 ** 32;
  }
  return Math.random();
}

export function chooseQuestionType(mode, randomFn = secureRandom) {
  if (mode !== "mixed") return mode;
  const types = ["zh-en", "audio", "en-zh"];
  return types[Math.floor(randomFn() * types.length)] || "zh-en";
}

export function parseMeaningList(value) {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .map((item) => normalizeSpaces(item))
          .filter(Boolean)
          .flatMap((item) => item.split(/[；;]/))
          .map((item) => item.trim())
          .filter(Boolean)
      ),
    ];
  }
  return [
    ...new Set(
      String(value ?? "")
        .split(/[；;]/)
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ];
}

export function formatMeanings(meanings) {
  return parseMeaningList(meanings).join("；");
}

export function normalizeEnglishAnswer(answer) {
  return String(answer ?? "").trim().toLocaleLowerCase("en-US");
}

export function judgeAnswer({ type, word, meanings, answer }) {
  const rawAnswer = String(answer ?? "").trim();
  if (!rawAnswer) return false;

  if (type === "zh-en" || type === "audio") {
    return normalizeEnglishAnswer(rawAnswer) === normalizeEnglishAnswer(word);
  }

  if (type === "en-zh") {
    const savedMeanings = parseMeaningList(meanings);
    const submittedMeanings = String(rawAnswer)
      .split(/[；;]/)
      .map((item) => item.trim())
      .filter(Boolean);
    return submittedMeanings.some((submitted) => savedMeanings.includes(submitted));
  }

  return false;
}

export function eligibleQuizWords(words) {
  return words.filter(
    (word) =>
      word &&
      word.recognized === true &&
      Array.isArray(word.meanings) &&
      word.meanings.length > 0 &&
      typeof word.word === "string"
  );
}

export function buildRoundQueue(
  words,
  { mode = "mixed", count = 10, poolKeys = null, randomFn = secureRandom } = {}
) {
  const allowedPool = poolKeys ? new Set(poolKeys) : null;
  const pool = eligibleQuizWords(words).filter(
    (word) => !allowedPool || allowedPool.has(word.key)
  );
  const shuffled = shuffle(pool, randomFn);
  const limit = count === "all" ? shuffled.length : Math.min(Number(count) || 10, shuffled.length);
  const selected = shuffled.slice(0, limit);
  return {
    keys: selected.map((word) => word.key),
    types: selected.map(() => chooseQuestionType(mode, randomFn)),
  };
}

export function maskSourceLabel(source) {
  if (source === "local") return "本地录入";
  if (source === "shared") return "共同词库";
  if (source === "user") return "用户修改";
  if (source === "import") return "导入数据";
  if (source === "cache") return "本地缓存";
  return "AI 识别 · 本地缓存";
}

export function formatPercent(correct, total) {
  if (!total) return "0%";
  return `${Math.round((correct / total) * 100)}%`;
}

export function safeFileNameDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
}
