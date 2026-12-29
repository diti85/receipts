"""Time a 60-word quote against a 200,000-character source."""

import json
import platform
import random
import sys
import time

from receipts import check

rng = random.Random(1)
words = ["".join(rng.choice("aeioulmnrst") for _ in range(rng.randint(2, 7))) for _ in range(50000)]
source = " ".join(words)[:200000]
quote = words[30000:30060]
changed = quote[:30] + ["changed"] + quote[31:]
invented = ["x" + w for w in quote[:58]] + quote[58:]
quotes = {"exact": quote, "one word changed": changed, "invented": invented}

if "--data" in sys.argv:
    print(json.dumps({"source": source, "quotes": {k: " ".join(q) for k, q in quotes.items()}}))
else:
    print("Python %s, %d characters" % (platform.python_version(), len(source)))
    for name, q in quotes.items():
        times = []
        for _ in range(5):
            start = time.perf_counter()
            verdict = check(source, [{"quote": " ".join(q)}])[0].verdict
            times.append(time.perf_counter() - start)
        print("  %-18s %-10s median %d ms" % (name, verdict, sorted(times)[2] * 1000))
