// The same timing as timing.py: python3 scripts/timing.py --data | node scripts/timing.js
import { readFileSync } from "node:fs";
import { check } from "../js/receipts.js";

const { source, quotes } = JSON.parse(readFileSync(0, "utf8"));
console.log(`Node ${process.version}, ${source.length} characters`);
for (const [name, quote] of Object.entries(quotes)) {
  const times = [];
  let verdict;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    verdict = check(source, [{ quote }]).results[0].verdict;
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(`  ${name.padEnd(18)} ${verdict.padEnd(10)} median ${Math.round(times[2])} ms`);
}
