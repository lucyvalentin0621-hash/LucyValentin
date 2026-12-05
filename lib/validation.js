const ENGLISH_INPUT_PATTERN = /^[A-Za-z][A-Za-z\s'’\-]*$/;
const CHINESE_CHARACTER_PATTERN = /[\u3400-\u9fff]/;

export class ValidationError extends Error {
  constructor(message, code = "INVALID_INPUT") {
    super(message);
    this.name = "ValidationError";
    this.code = code;
  }
}

export function normalizeSpaces(value) {
  return String(value ?? "")
    .replace(/\uFEFF/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export function wordKey(value) {
  return normalizeSpaces(value).normalize("NFC").toLocaleLowerCase("en-US");
}

export function validateEnglishWord(value, maxLength = 80) {
  const normalized = normalizeSpaces(value);
  if (!normalized) {
    throw new ValidationError("英文内容不能为空。");
  }
  if (normalized.length > maxLength) {
    throw new ValidationError(`单个单词或短语不能超过 ${maxLength} 个字符。`);
  }
  if (!ENGLISH_INPUT_PATTERN.test(normalized)) {
    throw new ValidationError("只接受英文单词或短语，不能包含中文、数字或控制字符。");
  }
  if (!/[A-Za-z]/.test(normalized)) {
    throw new ValidationError("请输入有效的英文单词或短语。");
  }
  return normalized;
}

export function dedupeWords(values, maxLength = 80) {
  const seen = new Set();
  const words = [];
  for (const rawValue of values) {
    const value = validateEnglishWord(rawValue, maxLength);
    const key = wordKey(value);
    if (!seen.has(key)) {
      seen.add(key);
      words.push({ word: value, key });
    }
  }
  if (words.length === 0) {
    throw new ValidationError("请至少提供一个英文单词或短语。");
  }
  return words;
}

export function validateRecognitionInput(body, { batchSize, maxInputChars } = {}) {
  const maxBatch = batchSize || 8;
  const maxLength = maxInputChars || 80;
  const source = Array.isArray(body) ? body : body?.items;
  if (!Array.isArray(source)) {
    throw new ValidationError("请求必须包含 items 数组。");
  }
  if (source.length === 0) {
    throw new ValidationError("items 不能为空。");
  }
  if (source.length > maxBatch) {
    throw new ValidationError(`单次最多识别 ${maxBatch} 个单词。`);
  }
  for (const item of source) {
    if (typeof item !== "string") {
      throw new ValidationError("items 中每一项都必须是英文字符串。");
    }
  }
  return dedupeWords(source, maxLength);
}

function cleanMeaning(value) {
  const meaning = normalizeSpaces(value).replace(/[；;]+$/g, "").trim();
  if (!meaning) return "";
  if (meaning.length > 80) return "";
  if (!CHINESE_CHARACTER_PATTERN.test(meaning)) return "";
  return meaning;
}

export function validateAIResponse(content, requestedWords) {
  if (typeof content !== "string" || !content.trim()) {
    throw new ValidationError("AI 返回了空内容。", "INVALID_AI_JSON");
  }

  let parsed;
  try {
    parsed = JSON.parse(content.trim());
  } catch {
    throw new ValidationError("AI 返回的不是严格 JSON。", "INVALID_AI_JSON");
  }

  if (!parsed || !Array.isArray(parsed.items)) {
    throw new ValidationError("AI JSON 缺少 items 数组。", "INVALID_AI_JSON");
  }
  if (parsed.items.length !== requestedWords.length) {
    throw new ValidationError("AI 返回的单词数量不匹配。", "INVALID_AI_JSON");
  }

  const requestedByKey = new Map(requestedWords.map((item) => [item.key, item]));
  const returnedKeys = new Set();
  const items = parsed.items.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new ValidationError("AI 返回的 item 格式错误。", "INVALID_AI_JSON");
    }
    if (typeof item.word !== "string") {
      throw new ValidationError("AI 返回的 word 必须是字符串。", "INVALID_AI_JSON");
    }
    const key = wordKey(item.word);
    const requested = requestedByKey.get(key);
    if (!requested || returnedKeys.has(key)) {
      throw new ValidationError("AI 返回了未请求或重复的单词。", "INVALID_AI_JSON");
    }
    returnedKeys.add(key);

    if (typeof item.recognized !== "boolean") {
      throw new ValidationError("AI 返回的 recognized 必须是布尔值。", "INVALID_AI_JSON");
    }
    if (!Array.isArray(item.meanings) || item.meanings.length > 6) {
      throw new ValidationError("AI 返回的 meanings 格式错误。", "INVALID_AI_JSON");
    }
    if (typeof item.partOfSpeech !== "string" || item.partOfSpeech.length > 30) {
      throw new ValidationError("AI 返回的 partOfSpeech 格式错误。", "INVALID_AI_JSON");
    }

    const meanings = [...new Set(item.meanings.map(cleanMeaning).filter(Boolean))];
    if (item.recognized && meanings.length === 0) {
      throw new ValidationError("已识别单词必须至少包含一个中文义项。", "INVALID_AI_JSON");
    }

    return {
      word: requested.word,
      meanings: item.recognized ? meanings : [],
      partOfSpeech: normalizeSpaces(item.partOfSpeech),
      recognized: item.recognized,
    };
  });

  return { items };
}

