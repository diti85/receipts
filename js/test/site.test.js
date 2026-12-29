// The playground: it runs the current checker, and its samples show what they should.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { VERDICTS, check } from "../receipts.js";
import { samples } from "../../site/samples.js";

test("site/receipts.js is the current checker (run scripts/sync-site.sh when this fails)", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.equal(read("../../site/receipts.js"), read("../receipts.js"));
});

test("the samples show every verdict", () => {
  const verdicts = samples.map((s) => check(s.source, s.claims).results.map((r) => r.verdict));
  assert.deepEqual(verdicts, [
    ["misquoted", "backed", "misquoted", "value_missing", "backed", "not_found"],
    ["backed", "not_found", "misquoted", "value_missing", "backed", "no_quote"],
    ["backed", "misquoted", "value_missing", "not_found", "misquoted"],
  ]);
  assert.deepEqual([...new Set(verdicts.flat())].sort(), [...VERDICTS].sort());
});
