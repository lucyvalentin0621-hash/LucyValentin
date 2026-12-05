import test from "node:test";
import assert from "node:assert/strict";
import {
  SHARED_WORDBOOKS,
  SHARED_LIBRARY_SOURCES,
  getSharedWordbook,
} from "../public/js/shared-wordbooks.js";

test("shared library includes IELTS, DSE, CET-4, CET-6 and trending collections", () => {
  assert.deepEqual(
    SHARED_WORDBOOKS.map((book) => book.id),
    ["ielts", "dse", "cet4", "cet6", "trending"]
  );
  for (const book of SHARED_WORDBOOKS) {
    assert.ok(book.words.length >= 20, `${book.id} should contain a useful starter set`);
    const keys = new Set();
    for (const word of book.words) {
      assert.match(word.word, /^[A-Za-z][A-Za-z\s'’\-]*$/);
      assert.ok(word.meanings.length > 0);
      assert.ok(word.meanings.every((meaning) => /[\u3400-\u9fff]/.test(meaning)));
      assert.ok(word.synonyms.length > 0, `${word.key} needs synonyms`);
      assert.ok(word.derivatives.length > 0, `${word.key} needs derivatives`);
      assert.ok(word.example?.en, `${word.key} needs an English example`);
      assert.ok(word.example?.zh, `${word.key} needs a Chinese example`);
      assert.equal(
        new Set(word.synonyms).size,
        word.synonyms.length,
        `${word.key} has duplicate synonyms`
      );
      assert.equal(
        new Set(word.derivatives).size,
        word.derivatives.length,
        `${word.key} has duplicate derivatives`
      );
      assert.equal(
        word.derivatives.some((item) => item.toLowerCase() === word.key),
        false,
        `${word.key} should not list itself as a derivative`
      );
      assert.equal(keys.has(word.key), false, `Duplicate ${word.key} in ${book.id}`);
      keys.add(word.key);
    }
    assert.ok(book.sourceLabel);
  }
  assert.equal(getSharedWordbook("cet6").shortTitle, "CET-6");
  assert.ok(SHARED_LIBRARY_SOURCES.length >= 3);
});
