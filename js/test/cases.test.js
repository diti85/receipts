// The shared conformance suite. tests/test_cases.py runs the same file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { check, toUtf16 } from "../receipts.js";
import { camel } from "./helpers.js";

const cases = JSON.parse(readFileSync(new URL("../../spec/cases.json", import.meta.url), "utf8"));

test("there are enough cases", () => assert.ok(cases.length >= 70));

for (const c of cases) {
  test(c.name, () => {
    const result = check(c.source, [c.claim], camel(c.options)).results[0];
    result.found = result.values.map((v) => v.found);
    const got = Object.fromEntries(Object.keys(c.expect).map((key) => [key, result[key]]));
    assert.deepEqual(got, c.expect);
    assert.ok(result.reason);
    if (result.diff.length) {
      const passages = toUtf16(c.source, result.spans).map(([a, b]) => c.source.slice(a, b));
      assert.equal(result.diff.map((d) => d.quote).join(""), result.quote);
      assert.equal(result.diff.map((d) => d.source).join(""), passages.join(""));
    }
  });
}
