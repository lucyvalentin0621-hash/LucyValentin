import test from "node:test";
import assert from "node:assert/strict";
import {
  buildChoiceOptions,
  buildRoundQueue,
  chooseQuestionType,
  formatMeanings,
  judgeAnswer,
  judgeChineseMeaning,
  LEARNING_INTERVALS,
  mergeInputEntries,
  parseBilingualInput,
  parseInputText,
  parseMeaningList,
  nextLearningProgress,
  nextQuizReview,
  shuffle,
  toWordKey,
} from "../public/js/core.js";
import {
  chatCompletionsUrl,
  getConfig,
} from "../lib/config.js";
import {
  dedupeWords,
  validateAIResponse,
  validateRecognitionInput,
  wordKey,
} from "../lib/validation.js";

test("input parsing trims, deduplicates case-insensitively, and rejects non-English lines", () => {
  const parsed = parseInputText(
    "\uFEFF apple \r\nAPPLE\r\n\r\ntake   off\r\nlook forward to\r\n苹果\r\ntest 2"
  );
  assert.deepEqual(parsed.valid, [
    { word: "apple", key: "apple" },
    { word: "take off", key: "take off" },
    { word: "look forward to", key: "look forward to" },
  ]);
  assert.deepEqual(parsed.invalid, ["苹果", "test 2"]);
});

test("input merging preserves first spelling while removing duplicates", () => {
  const merged = mergeInputEntries([
    { word: "Take off", key: "take off" },
    { word: "take off", key: "take off" },
    { word: "Apple", key: "apple" },
  ]);
  assert.deepEqual(merged, [
    { word: "Take off", key: "take off" },
    { word: "Apple", key: "apple" },
  ]);
});

test("bilingual input accepts English-first and Chinese-first pairs without AI", () => {
  const parsed = parseBilingualInput(
    [
      "apple 苹果；苹果公司",
      "environment - 环境",
      "take n. 起飞；脱下",
      "苹果 look forward to",
      "beautiful（美丽的）",
      "computer 计算机",
      "health",
      "APPLE 重复",
      "缺少英文 苹果",
      "123",
    ].join("\n")
  );
  assert.deepEqual(
    parsed.local.map((item) => ({
      word: item.word,
      meanings: item.meanings,
      partOfSpeech: item.partOfSpeech,
    })),
    [
      { word: "apple", meanings: ["苹果", "苹果公司"], partOfSpeech: "" },
      { word: "environment", meanings: ["环境"], partOfSpeech: "" },
      { word: "take", meanings: ["起飞", "脱下"], partOfSpeech: "n." },
      { word: "look forward to", meanings: ["苹果"], partOfSpeech: "" },
      { word: "beautiful", meanings: ["美丽的"], partOfSpeech: "" },
      { word: "computer", meanings: ["计算机"], partOfSpeech: "" },
    ]
  );
  assert.equal(parsed.englishOnly.length, 1);
  assert.equal(parsed.englishOnly[0].word, "health");
  assert.equal(parsed.invalid.length, 2);
  assert.equal(parsed.duplicates.length, 1);
});

test("bilingual parser supports common separators and part-of-speech markers", () => {
  const parsed = parseBilingualInput(
    "well-known adj. 著名的\ndon't：不要\n苹果 (apple)\ntake   off = 起飞、脱下"
  );
  assert.deepEqual(
    parsed.local.map((item) => ({
      word: item.word,
      meanings: item.meanings,
      partOfSpeech: item.partOfSpeech,
    })),
    [
      { word: "well-known", meanings: ["著名的"], partOfSpeech: "adj." },
      { word: "don't", meanings: ["不要"], partOfSpeech: "" },
      { word: "apple", meanings: ["苹果"], partOfSpeech: "" },
      { word: "take off", meanings: ["起飞", "脱下"], partOfSpeech: "" },
    ]
  );
});

test("shuffle keeps every item exactly once", () => {
  const source = Array.from({ length: 100 }, (_, index) => index);
  const shuffled = shuffle(source, () => 0.42);
  assert.equal(shuffled.length, source.length);
  assert.deepEqual([...shuffled].sort((a, b) => a - b), source);
});

test("English answers ignore case and edge spaces but keep hyphen and apostrophe spelling", () => {
  assert.equal(
    judgeAnswer({
      type: "zh-en",
      word: "look forward to",
      meanings: ["期待"],
      answer: "  LOOK FORWARD TO ",
    }),
    true
  );
  assert.equal(
    judgeAnswer({
      type: "audio",
      word: "well-known",
      meanings: ["著名的"],
      answer: "well known",
    }),
    false
  );
  assert.equal(
    judgeAnswer({
      type: "audio",
      word: "don't",
      meanings: ["不要"],
      answer: "dont",
    }),
    false
  );
});

test("Chinese answers accept any saved meaning and both semicolon styles", () => {
  const word = { meanings: ["苹果；苹果公司", "苹果树"] };
  assert.equal(
    judgeAnswer({ type: "en-zh", word: "apple", meanings: word.meanings, answer: "苹果公司" }),
    true
  );
  assert.equal(
    judgeAnswer({ type: "en-zh", word: "apple", meanings: word.meanings, answer: "错误；苹果树" }),
    true
  );
  assert.equal(
    judgeAnswer({ type: "en-zh", word: "apple", meanings: word.meanings, answer: "水果" }),
    false
  );
});

test("Chinese answers accept normalized wording and common synonyms without substring false positives", () => {
  assert.deepEqual(judgeChineseMeaning(["美丽的"], "漂亮"), {
    correct: true,
    matchType: "synonym",
    matchedMeaning: "美丽的",
  });
  assert.equal(judgeChineseMeaning(["高兴"], "它的意思是开心").correct, true);
  assert.equal(judgeChineseMeaning(["购买"], "买").correct, true);
  assert.equal(judgeChineseMeaning(["起飞", "脱下"], "错误、脱下").correct, true);
  assert.equal(judgeChineseMeaning(["使……感动"], "使感动").correct, true);
  assert.equal(judgeChineseMeaning(["目的"], "目").correct, false);
  assert.equal(judgeChineseMeaning(["目的地"], "目的").correct, false);
  assert.equal(judgeChineseMeaning(["苹果"], "苹果公司").correct, false);
  assert.equal(judgeChineseMeaning(["苹果树"], "苹果").correct, false);
  assert.equal(judgeChineseMeaning(["环境"], "环境问题").correct, false);
});

test("meaning helpers normalize separators and semicolon arrays", () => {
  assert.deepEqual(parseMeaningList(["苹果；公司", "苹果树;苹果园"]), [
    "苹果",
    "公司",
    "苹果树",
    "苹果园",
  ]);
  assert.equal(formatMeanings(["苹果", "公司"]), "苹果；公司");
});

test("round queue never repeats a word and respects selected count", () => {
  const words = Array.from({ length: 30 }, (_, index) => ({
    key: `word${index}`,
    word: `word${index}`,
    meanings: [`词${index}`],
    recognized: true,
  }));
  const queue = buildRoundQueue(words, {
    mode: "mixed",
    count: 20,
    randomFn: () => 0.37,
  });
  assert.equal(queue.keys.length, 20);
  assert.equal(new Set(queue.keys).size, 20);
  assert.ok(queue.types.every((type) => ["zh-en", "audio", "en-zh"].includes(type)));
});

test("choice mode creates four options with one unambiguous answer", () => {
  const target = {
    key: "happy",
    word: "happy",
    meanings: ["高兴的", "快乐的"],
    partOfSpeech: "adj.",
    synonyms: ["glad"],
    topic: "emotion",
  };
  const candidates = [
    target,
    {
      key: "glad",
      word: "glad",
      meanings: ["高兴的", "乐意的"],
      partOfSpeech: "adj.",
      synonyms: ["happy"],
      topic: "emotion",
    },
    {
      key: "angry",
      word: "angry",
      meanings: ["生气的"],
      partOfSpeech: "adj.",
      topic: "emotion",
    },
    {
      key: "quiet",
      word: "quiet",
      meanings: ["安静的"],
      partOfSpeech: "adj.",
      topic: "emotion",
    },
    {
      key: "happy",
      word: "happy",
      meanings: ["高兴的", "快乐的"],
      partOfSpeech: "adj.",
      synonyms: ["glad"],
      topic: "emotion",
    },
  ];
  const chinese = buildChoiceOptions(target, "choice-en-zh", {
    primaryCandidates: candidates,
    randomFn: () => 0.42,
  });
  assert.ok(chinese.length >= 3);
  assert.equal(chinese.filter((option) => option.correct).length, 1);
  assert.equal(
    chinese.filter((option) =>
      judgeChineseMeaning(target.meanings, option.label).correct
    ).length,
    1,
  );
  assert.equal(chooseQuestionType("choice", () => 0.1), "choice-en-zh");
  assert.equal(chooseQuestionType("review", () => 0.1), "review-recall");
});

test("quiz review intervals follow wrong and correct streaks", () => {
  const now = Date.UTC(2026, 11, 7, 12);
  assert.equal(nextQuizReview(null, false, now).intervalDays, 2);
  assert.equal(
    nextQuizReview({ wrongStreak: 1 }, false, now).intervalDays,
    1
  );
  assert.equal(
    nextQuizReview({ wrongStreak: 2 }, false, now).nextReviewAt,
    now
  );
  assert.equal(nextQuizReview(null, true, now).intervalDays, 1);
  assert.equal(
    nextQuizReview({ correctStreak: 1 }, true, now).intervalDays,
    7
  );
  assert.equal(
    nextQuizReview({ correctStreak: 2 }, true, now).intervalDays,
    15
  );
  assert.equal(
    nextQuizReview({ correctStreak: 3 }, true, now).intervalDays,
    30
  );
});

test("due and wrong-heavy words are prioritised before future reviews", () => {
  const now = Date.UTC(2026, 11, 7, 12);
  const words = [
    { key: "future", word: "future", meanings: ["未来"], recognized: true, nextReviewAt: now + 86_400_000 },
    { key: "fresh", word: "fresh", meanings: ["新鲜的"], recognized: true },
    { key: "due", word: "due", meanings: ["到期的"], recognized: true, nextReviewAt: now - 1, wrongCount: 3 },
  ];
  const queue = buildRoundQueue(words, {
    mode: "choice",
    count: 3,
    prioritizeDue: true,
    now,
    randomFn: () => 0.5,
  });
  assert.equal(queue.keys[0], "due");
  assert.equal(queue.keys.at(-1), "future");
});

test("memory ratings update stages and future review dates", () => {
  const now = new Date(2026, 11, 5, 18, 0, 0).getTime();
  const first = nextLearningProgress(null, 2, now);
  assert.equal(first.stage, 1);
  assert.equal(first.intervalDays, LEARNING_INTERVALS[0]);
  assert.ok(first.dueAt > now);

  const third = nextLearningProgress(
    { stage: 2, intervalDays: LEARNING_INTERVALS[1], reviews: 2 },
    2,
    now
  );
  assert.equal(third.stage, 3);
  assert.equal(third.intervalDays, LEARNING_INTERVALS[2]);

  const hard = nextLearningProgress(
    { stage: 4, intervalDays: LEARNING_INTERVALS[3], reviews: 4 },
    1,
    now
  );
  assert.equal(hard.stage, 4);
  assert.ok(hard.intervalDays >= 1 && hard.intervalDays < LEARNING_INTERVALS[3]);

  const again = nextLearningProgress(
    { stage: 5, intervalDays: LEARNING_INTERVALS[4], reviews: 8, lapses: 1 },
    0,
    now
  );
  assert.equal(again.stage, 0);
  assert.equal(again.intervalDays, 1);
  assert.equal(again.lapses, 2);
  assert.equal(again.mastered, false);
});

test("server input validation deduplicates and enforces configured limits", () => {
  const words = validateRecognitionInput(
    { items: ["Apple", "apple", "take off"] },
    { batchSize: 5, maxInputChars: 40 }
  );
  assert.deepEqual(
    words.map((item) => item.word),
    ["Apple", "take off"]
  );
  assert.throws(
    () => dedupeWords(["bad-english!", "ok"], 40),
    /只接受英文/
  );
  assert.throws(
    () => validateRecognitionInput({ items: ["one", "two", "three"] }, { batchSize: 2 }),
    /最多识别 2 个/
  );
  assert.equal(wordKey("  Take   Off "), "take off");
});

test("AI response validator requires exact item count and typed fields", () => {
  const requested = [
    { word: "apple", key: "apple" },
    { word: "take off", key: "take off" },
  ];
  const valid = validateAIResponse(
    JSON.stringify({
      items: [
        {
          word: "apple",
          meanings: ["苹果", "苹果公司"],
          partOfSpeech: "n.",
          recognized: true,
        },
        {
          word: "take off",
          meanings: ["起飞", "脱下"],
          partOfSpeech: "phr.",
          recognized: true,
        },
      ],
    }),
    requested
  );
  assert.equal(valid.items.length, 2);
  assert.deepEqual(valid.items[0].meanings, ["苹果", "苹果公司"]);

  assert.throws(
    () =>
      validateAIResponse(
        JSON.stringify({
          items: [
            {
              word: "apple",
              meanings: ["苹果"],
              partOfSpeech: "n.",
              recognized: true,
            },
          ],
        }),
        requested
      ),
    /数量不匹配/
  );
  assert.throws(
    () =>
      validateAIResponse(
        JSON.stringify({
          items: [
            {
              word: "apple",
              meanings: ["apple fruit"],
              partOfSpeech: "n.",
              recognized: true,
            },
            {
              word: "take off",
              meanings: [],
              partOfSpeech: "",
              recognized: false,
            },
          ],
        }),
        requested
      ),
    /中文义项/
  );
});

test("recognized false is preserved without fake meanings", () => {
  const result = validateAIResponse(
    JSON.stringify({
      items: [
        {
          word: "xqz",
          meanings: [],
          partOfSpeech: "",
          recognized: false,
        },
      ],
    }),
    [{ word: "xqz", key: "xqz" }]
  );
  assert.deepEqual(result.items[0], {
    word: "xqz",
    meanings: [],
    partOfSpeech: "",
    recognized: false,
  });
});

test("config supports base URLs and complete chat completion endpoints", () => {
  assert.equal(
    chatCompletionsUrl("https://api.example.com/v1/"),
    "https://api.example.com/v1/chat/completions"
  );
  assert.equal(
    chatCompletionsUrl("https://api.example.com/v1/chat/completions"),
    "https://api.example.com/v1/chat/completions"
  );
  const config = getConfig({
    AI_BATCH_SIZE: "999",
    AI_TIMEOUT_MS: "1",
    AI_MAX_INPUT_CHARS: "500",
  });
  assert.equal(config.batchSize, 20);
  assert.equal(config.timeoutMs, 5000);
  assert.equal(config.maxInputChars, 160);
});

test("keys are normalized for case-insensitive matching", () => {
  assert.equal(toWordKey("  Don't  "), "don't");
});
