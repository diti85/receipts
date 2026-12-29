import assert from "node:assert/strict";
import test from "node:test";
import { check, datesIn, normalize, numbersIn, tokenize, toUtf16 } from "../receipts.js";

const keys = (text) => tokenize(normalize(text).text).map((t) => t.key);

test("tokens", () => {
  assert.deepEqual(keys("$2.4 million"), ["2.4", "million"]);
  assert.deepEqual(keys("1,200 units"), ["1200", "units"]);
  assert.deepEqual(keys("It didn\u2019t, did it?"), ["it", "didn't", "did", "it"]);
  assert.deepEqual(keys("a well-known 12th item"), ["a", "well", "known", "12th", "item"]);
  assert.deepEqual(keys("-5 and 10-20"), ["-5", "and", "10", "20"]);
  assert.deepEqual(keys("-$5, -.5 and .5"), ["-5", "-0.5", "and", "0.5"]);
  assert.deepEqual(keys("the end.5 people"), ["the", "end", "5", "people"]);
  assert.deepEqual(keys("3,4 and 1.2.3"), ["3,4", "and", "1.2.3"]);
  assert.deepEqual(keys("... - !"), []);
});

test("offset map", () => {
  const n = normalize("A \u00a0\u201c\ufb01\u201d e\u0301\u00ad!");
  assert.equal(n.text, 'a "fi" \u00e9!');
  assert.deepEqual(n.starts, [0, 1, 3, 4, 4, 5, 6, 7, 10]);
  assert.deepEqual(n.ends, [1, 3, 4, 5, 5, 6, 7, 9, 11]);
  assert.deepEqual(normalize("  a  "), { text: "a", starts: [2], ends: [3] });
});

test("numbers", () => {
  const numbers = (text) => [...numbersIn(text)].sort();
  assert.deepEqual(numbers("$2.4 million"), ["24e5"]);
  assert.deepEqual(numbers("$2.4M or 3k"), ["24e5", "3e3"]);
  assert.deepEqual(numbers("1,200.50"), ["12005e-1"]);
  assert.deepEqual(numbers("three hundred thousand"), ["3e5"]);
  assert.deepEqual(numbers("twelve"), ["12e0"]);
  for (const none of ["twenty-five", "one hundred and five", "two thirds", "two and a half", "5th, 1.2.3, 3,4", "2\u00bd"]) {
    assert.deepEqual(numbers(none), [], none);
  }
  assert.deepEqual(numbers("10 m\u00b2 and 10m\u00b2"), ["1e1"]);
});

test("dates", () => {
  const first = (text) => Object.values(datesIn(text).mentions[0] ?? {});
  assert.deepEqual(first("March 12, 2026"), [2026, 3, 12]);
  assert.deepEqual(first("12 March 2026"), [2026, 3, 12]);
  assert.deepEqual(first("the 12th of March"), [null, 3, 12]);
  assert.deepEqual(first("Mar. 12"), [null, 3, 12]);
  assert.deepEqual(first("March 12,2026"), [2026, 3, 12]);
  assert.deepEqual(first("3/12/2026"), [2026, 3, 12]);
  assert.deepEqual(first("2026-03-12"), [2026, 3, 12]);
  assert.deepEqual(first("May 2026"), [2026, 5, null]);
  for (const none of ["25/12/2026", "March 40", "3/12", "12.03.2026", "maybe 12"]) {
    assert.deepEqual(first(none), [], none);
  }
});

test("code points to UTF-16", () => {
  const text = "\u{1F6A2}\u{1F6A2} The ferry left";
  const { spans } = check(text, [{ quote: "The ferry left" }]).results[0];
  assert.deepEqual(spans, [[3, 17]]);
  const [[a, b]] = toUtf16(text, spans);
  assert.deepEqual([a, b], [5, 19]);
  assert.equal(text.slice(a, b), "The ferry left");
});

test("report", () => {
  const report = check("We found the lid may crack.", [{ quote: "the lid may crack" }, {}]);
  assert.equal(report.ok, false);
  assert.deepEqual(report.counts, { backed: 1, value_missing: 0, misquoted: 0, not_found: 0, no_quote: 1 });
});

test("bad input", () => {
  assert.throws(() => check(null, []), TypeError);
  assert.throws(() => check("a", {}), TypeError);
  assert.throws(() => check("a", ["a"]), TypeError);
});
