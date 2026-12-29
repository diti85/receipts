// Recompute the cases written by fuzz_generate.py and stop on any difference.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { check } from "../js/receipts.js";
import { camel } from "../js/test/helpers.js";

const lines = readFileSync(process.argv[2], "utf8").trimEnd().split("\n");
const verdicts = {};
const flags = {};
let mismatches = 0;
for (const line of lines) {
  const { source, claim, options, result: python } = JSON.parse(line);
  const js = check(source, [claim], camel(options)).results[0];
  verdicts[js.verdict] = (verdicts[js.verdict] ?? 0) + 1;
  for (const flag of js.flags) flags[flag] = (flags[flag] ?? 0) + 1;
  const differ = Object.keys(python).filter(
    (key) => key !== "reason" && !isDeepStrictEqual(python[key], js[key]),
  );
  if (differ.length && ++mismatches <= 5) {
    console.log(`MISMATCH in ${differ.join(", ")}`);
    console.log(JSON.stringify({ source, claim, options }));
    for (const key of differ) {
      console.log(`  python ${JSON.stringify(python[key])}\n  js     ${JSON.stringify(js[key])}`);
    }
  }
}
console.log(`${lines.length} cases, ${mismatches} mismatches`);
console.log("verdicts", JSON.stringify(verdicts));
console.log("flags", JSON.stringify(flags));
process.exit(mismatches ? 1 : 0);
