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
  if (mode === "review") return "review-recall";
  if (mode === "choice") {
    const types = [
      "choice-en-zh",
      "choice-zh-en",
      "choice-audio-zh",
      "choice-audio-spelling",
    ];
    return types[Math.floor(randomFn() * types.length)] || "choice-en-zh";
  }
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

const CHINESE_SYNONYM_GROUPS = [
  ["美丽", "漂亮", "好看"],
  ["高兴", "开心", "快乐", "愉快", "喜悦"],
  ["购买", "买", "采购"],
  ["汽车", "轿车", "小汽车"],
  ["计算机", "电脑"],
  ["著名", "有名", "闻名"],
  ["帮助", "帮忙", "协助"],
  ["开始", "启动", "着手"],
  ["结束", "终止", "完毕"],
  ["完成", "做完"],
  ["困难", "难题"],
  ["错误", "不正确", "错"],
  ["快速", "迅速", "快捷"],
  ["安静", "寂静", "宁静"],
  ["选择", "挑选", "选取"],
  ["需要", "必需"],
  ["允许", "准许", "许可"],
  ["使用", "利用", "运用"],
  ["保存", "储存", "存储"],
  ["显示", "展示", "呈现"],
  ["增加", "添加"],
  ["提高", "提升", "改善", "改进"],
  ["减少", "降低", "削减"],
  ["认为", "觉得", "以为"],
  ["告诉", "告知"],
  ["寻找", "找", "寻求"],
  ["旅行", "旅游", "游历"],
  ["疾病", "病"],
  ["孩子", "儿童", "小孩"],
  ["建立", "创建", "设立"],
  ["删除", "移除"],
  ["改变", "更改", "变更"],
  ["准时", "按时"],
  ["突然", "忽然"],
  ["经常", "常常", "时常"],
  ["也许", "或许", "可能"],
  ["非常", "十分", "很"],
  ["巨大", "庞大"],
  ["安全", "平安"],
  ["价格", "价钱"],
  ["速度", "速率"],
  ["得到", "获得", "取得"],
  ["保持", "维持"],
  ["解释", "说明"],
  ["描述", "描绘"],
  ["生产", "制造"],
  ["收到", "接收"],
  ["发送", "寄出"],
  ["记得", "记住"],
  ["忘记", "忘掉"],
  ["返回", "回来", "回去"],
  ["到达", "抵达"],
  ["离开", "离去"],
  ["认识", "了解"],
  ["知道", "明白"],
  ["感激", "感谢"],
  ["抱歉", "对不起"],
  ["好", "好的", "不错"],
];

function normalizeChineseMeaning(value) {
  let text = String(value ?? "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("zh-CN");
  text = text.replace(
    /[（(](?:n|v|vt|vi|adj|adv|prep|pron|conj|num|phr|正式|口语|书面|英式|美式|常用|复数|单数|比较级|最高级|尤指|通常)[^）)]*[）)]/giu,
    ""
  );
  text = text.replace(/^(?:这个词|这个单词|该词|该单词|单词|它)(?:的)?/u, "");
  text = text.replace(
    /^(?:中文)?(?:意思|含义|释义)(?:是|为|指|表示)?[:：]?/u,
    ""
  );
  text = text.replace(/^(?:意思是|含义是|中文是|指的是|指|表示|即|也就是)[:：]?/u, "");
  text = text.replace(/(?:的意思|的含义)$/u, "");
  text = text.replace(/[……⋯]+/gu, "");
  text = text.replace(/某人|某物|某事|某地|某时/gu, "");
  text = text.replace(/[\s\p{P}\p{S}]+/gu, "");
  text = text.replace(/^(?:一种|一个|某个|某种|一项)/u, "");
  text = text.replace(/(?:等等|等)$/u, "");
  return text;
}

function chineseMeaningVariants(value) {
  const normalized = normalizeChineseMeaning(value);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  const withoutParticle = normalized.replace(/的$/u, "");
  if (withoutParticle.length >= 2) variants.add(withoutParticle);
  for (const variant of [...variants]) {
    const withoutMake = variant.replace(/^(?:使|让|令)/u, "");
    if (withoutMake.length >= 2) variants.add(withoutMake);
  }
  return [...variants];
}

const CHINESE_SYNONYM_INDEX = new Map();
for (const [index, group] of CHINESE_SYNONYM_GROUPS.entries()) {
  for (const phrase of group) {
    for (const variant of chineseMeaningVariants(phrase)) {
      CHINESE_SYNONYM_INDEX.set(variant, `synonym-group-${index}`);
    }
  }
}

export function judgeChineseMeaning(meanings, answer) {
  const submittedParts = String(answer ?? "")
    .split(/[；;，,、/|\n]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  if (!submittedParts.length) {
    return { correct: false, matchType: "none", matchedMeaning: "" };
  }

  const savedMeanings = parseMeaningList(meanings);
  const savedVariants = new Map();
  for (const meaning of savedMeanings) {
    for (const variant of chineseMeaningVariants(meaning)) {
      savedVariants.set(variant, meaning);
    }
  }

  const submitted = submittedParts.map((part) => ({
    part,
    variants: chineseMeaningVariants(part),
  }));
  for (const item of submitted) {
    for (const variant of item.variants) {
      if (savedVariants.has(variant)) {
        return {
          correct: true,
          matchType: "exact",
          matchedMeaning: savedVariants.get(variant),
        };
      }
    }
  }

  const savedCanonical = new Map();
  for (const [variant, meaning] of savedVariants) {
    savedCanonical.set(CHINESE_SYNONYM_INDEX.get(variant) || variant, meaning);
  }
  for (const item of submitted) {
    for (const variant of item.variants) {
      const canonical = CHINESE_SYNONYM_INDEX.get(variant) || variant;
      if (savedCanonical.has(canonical)) {
        return {
          correct: true,
          matchType: "synonym",
          matchedMeaning: savedCanonical.get(canonical),
        };
      }
    }
  }

  return { correct: false, matchType: "none", matchedMeaning: "" };
}

export function judgeAnswer({ type, word, meanings, answer }) {
  const rawAnswer = String(answer ?? "").trim();
  if (!rawAnswer) return false;

  if (type === "zh-en" || type === "audio") {
    return normalizeEnglishAnswer(rawAnswer) === normalizeEnglishAnswer(word);
  }

  if (type === "en-zh") {
    return judgeChineseMeaning(meanings, rawAnswer).correct;
  }

  return false;
}

function choiceLabel(word, type) {
  return type === "choice-en-zh" || type === "choice-audio-zh"
    ? formatMeanings(word.meanings)
    : String(word.word || "").trim();
}

export function buildChoiceOptions(
  target,
  type,
  {
    primaryCandidates = [],
    fallbackCandidates = [],
    randomFn = secureRandom,
  } = {}
) {
  if (!target || !type.startsWith("choice-")) return [];
  const chineseOptions = type === "choice-en-zh" || type === "choice-audio-zh";
  const targetKey = target.key || toWordKey(target.word);
  const correctLabel = choiceLabel(target, type);
  const seenLabels = new Set(
    chineseOptions ? chineseMeaningVariants(correctLabel) : [normalizeEnglishAnswer(correctLabel)]
  );
  const targetSynonyms = new Set(
    (target.synonyms || []).map((item) => normalizeEnglishAnswer(item))
  );
  const ranked = [];

  const isEquivalentToCorrect = (word) => {
    if (!chineseOptions) return false;
    const label = choiceLabel(word, type);
    return judgeChineseMeaning(target.meanings, label).correct;
  };

  const addCandidates = (candidates, tier) => {
    for (const word of candidates || []) {
      if (!word || (word.key || toWordKey(word.word)) === targetKey) continue;
      const label = choiceLabel(word, type);
      if (!label || isEquivalentToCorrect(word)) continue;
      const labelKeys = chineseOptions
        ? chineseMeaningVariants(label)
        : [normalizeEnglishAnswer(label)];
      if (labelKeys.some((key) => seenLabels.has(key))) continue;
      const candidateSynonyms = new Set(
        (word.synonyms || []).map((item) => normalizeEnglishAnswer(item))
      );
      const synonymOverlap = [...candidateSynonyms].filter((item) =>
        targetSynonyms.has(item)
      ).length;
      const samePart = word.partOfSpeech && word.partOfSpeech === target.partOfSpeech;
      const sameTopic = word.topic && word.topic === target.topic;
      const lengthDistance = Math.abs(
        String(word.word || "").length - String(target.word || "").length
      );
      ranked.push({
        word,
        label,
        labelKeys,
        tier,
        score:
          tier * 100 +
          synonymOverlap * 8 +
          (samePart ? 4 : 0) +
          (sameTopic ? 3 : 0) -
          Math.min(3, lengthDistance) +
          randomFn(),
      });
      labelKeys.forEach((key) => seenLabels.add(key));
    }
  };

  addCandidates(primaryCandidates, 0);
  addCandidates(fallbackCandidates, 1);
  const distractors = ranked
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  const options = [
    {
      key: targetKey,
      label: correctLabel,
      correct: true,
    },
    ...distractors.map((item) => ({
      key: item.word.key || toWordKey(item.word.word),
      label: item.label,
      correct: false,
    })),
  ];
  for (let index = options.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(randomFn() * (index + 1));
    [options[index], options[swapIndex]] = [options[swapIndex], options[index]];
  }
  return options;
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
  {
    mode = "mixed",
    count = 10,
    poolKeys = null,
    prioritizeDue = false,
    now = Date.now(),
    randomFn = secureRandom,
  } = {}
) {
  const allowedPool = poolKeys ? new Set(poolKeys) : null;
  const pool = eligibleQuizWords(words).filter(
    (word) => !allowedPool || allowedPool.has(word.key)
  );
  let shuffled;
  if (prioritizeDue) {
    const due = [];
    const fresh = [];
    const future = [];
    for (const word of pool) {
      if (Number.isFinite(Number(word.nextReviewAt)) && Number(word.nextReviewAt) <= now) {
        due.push(word);
      } else if (!Number.isFinite(Number(word.nextReviewAt))) {
        fresh.push(word);
      } else {
        future.push(word);
      }
    }
    const weightedDue = due
      .map((word) => {
        const weight =
          1 +
          Math.min(5, Number(word.wrongStreak || 0)) * 3 +
          Math.min(10, Number(word.wrongCount || 0));
        return {
          word,
          order: Math.max(Number.MIN_VALUE, randomFn()) ** (1 / weight),
        };
      })
      .sort((a, b) => b.order - a.order)
      .map((item) => item.word);
    shuffled = [
      ...weightedDue,
      ...shuffle(fresh, randomFn),
      ...shuffle(future, randomFn),
    ];
  } else {
    shuffled = shuffle(pool, randomFn);
  }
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

export const LEARNING_INTERVALS = Object.freeze([1, 3, 7, 14, 30, 60, 120]);

export function nextLearningProgress(previous, rating, now = Date.now()) {
  const value = Number(rating);
  if (![0, 1, 2].includes(value)) {
    throw new Error("记忆评分只能是 0、1 或 2。");
  }
  const oldStage = Math.min(
    LEARNING_INTERVALS.length,
    Math.max(0, Number.parseInt(previous?.stage, 10) || 0)
  );
  const oldInterval = Math.max(0, Number(previous?.intervalDays) || 0);
  let stage;
  let intervalDays;
  if (value === 0) {
    stage = 0;
    intervalDays = 1;
  } else if (value === 1) {
    stage = Math.max(1, Math.min(oldStage, LEARNING_INTERVALS.length - 1));
    intervalDays =
      oldInterval > 1 ? Math.max(1, Math.round(oldInterval / 2)) : 1;
  } else {
    stage = Math.min(oldStage + 1, LEARNING_INTERVALS.length);
    intervalDays = LEARNING_INTERVALS[stage - 1];
  }
  const due = new Date(now);
  due.setHours(0, 0, 0, 0);
  due.setDate(due.getDate() + intervalDays);
  return {
    stage,
    intervalDays,
    dueAt: due.getTime(),
    lastReviewedAt: now,
    updatedAt: now,
    reviews: Math.max(0, Number(previous?.reviews || 0)) + 1,
    lapses: Math.max(0, Number(previous?.lapses || 0)) + (value === 0 ? 1 : 0),
    lastRating: value,
    mastered: stage >= 5,
  };
}

export function nextQuizReview(previous, isCorrect, now = Date.now()) {
  const correctStreak = isCorrect ? Number(previous?.correctStreak || 0) + 1 : 0;
  const wrongStreak = isCorrect ? 0 : Number(previous?.wrongStreak || 0) + 1;
  const intervalDays = isCorrect
    ? correctStreak >= 4
      ? 30
      : correctStreak >= 3
        ? 15
        : correctStreak >= 2
          ? 7
          : 1
    : wrongStreak >= 3
      ? 0
      : wrongStreak >= 2
        ? 1
        : 2;
  return {
    correctStreak,
    wrongStreak,
    intervalDays,
    nextReviewAt:
      intervalDays === 0 ? now : now + intervalDays * 86_400_000,
  };
}

export function safeFileNameDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
}
