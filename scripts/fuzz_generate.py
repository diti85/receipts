"""Write random cases, with the Python checker's answers, as JSON lines.

Real spans are taken from three invented documents and then damaged: words
swapped, digits changed, punctuation dropped, Unicode variants put in, parts
stitched together. scripts/fuzz_compare.js runs the same cases in JavaScript.
"""

import argparse
import json
import random
import sys

from receipts import check

DOCUMENTS = [
    """Port Ellery Transit Board, minutes of March 12, 2026. The board approved an operating
budget of $2.4 million for the ferry route, up 5% from 2025. It did not approve the night bus.
Fares rise to $3.25 on July 1, 2026. Chair Dana Whitfield said the crews\u2019 work was \u201cfirst-rate\u201d.
The board approved 1,200 new life vests and three new gangways. The next meeting is on 9 April 2026.
The board approved the minutes of February 3rd. A 12-month pilot costs $1.2bn \u2013 or so one member joked \u2026
the clerk noted the joke. Net change in riders: -4 percent. A dose of .5 or 0.5 made no difference.""",
    """Recall notice: Tamberlin kettles, models K2 and K2\u00bd. Sold between 1/15/2026 and 2026-06-30.
The lid may crack when the kettle is heated above 95 \u00b0C. We know of eleven reports and no injuries.
About forty thousand units are affected; 3k were sold abroad. Stop using the kettle. The lid may crack
without warning. Call us, or write to us, for a free lid. The replace\u00adment lid covers 40 cm\u00b2.
Refunds of \u20ac35 are paid within ten days. The lid may crack when the kettle is dropped.""",
    """\U0001F33F Field note 7\u00b3. We grew cafe\u0301 seedlings in \ufb01ve beds for twelve weeks. Mean height
was 14.25\u00a0cm (range 9.5\u201321.0). Seedlings in shade grew 1.5 times as tall. We didn\u2019t test clay soil.
\u1112\u1161\u11ab\u1100\u1173\u11af labels were used. One hundred and five plants survived; twenty-five did not. \U0001F331\U0001F331
\u039f\u0394\u039f\u03a3 marks the path. The \U0001D41F\U0001D422\U0001D427\U0001D41A\U0001D425 count, 1,234,567 leaves, is an estimate. Results
from Sept. 2025 and Oct 2025 agree. \uff21\uff22\uff11\uff12 is the plot code, and the plot code is AB12.""",
]
DOCUMENTS.append(" \n".join(DOCUMENTS))
DOCUMENTS.append("a b a b a a b c a b a. a, b a b! c b a a a b a b c c a b -1 .5 a -$2 b 1,0 a")

VARIANTS = {
    "-": "\u2010\u2011\u2012\u2013\u2014\u2212\ufe63\uff0d",
    "'": "\u2018\u2019\u2032\u02bc\u0060\u00b4\uff07",
    '"': "\u201c\u201d\u201e\u00ab\u2033",
    " ": "\u00a0\u2009\u202f\u3000\n\t\x85",
}
JUNK = "\u200b\u00ad\ufeff\u2060\ufe0f\u0301\u0327\U0001F6A2\u00b2\u00bd\u3099\uff9e\u0130\u00df\u03c2\u20ac$%#([\"'.,-\u2044^"
WORDS = "the not board lid 7 2.5 million March 2026 $3 approved kettle of and twelve hundred \u00e9 -5".split()
VALUES = [
    ("number", 2400000), ("number", 2412345), ("number", 1200), ("number", 5), ("number", -4),
    ("number", 0.5), ("number", 3.25), ("number", 14.25), ("number", 40000), ("number", 11),
    ("number", 1200000000), ("number", 1234567), ("number", 105), ("number", 1e21), ("number", "$2.4 million"),
    ("number", "x"), ("number", True), ("number", None), ("number", 73), ("number", 7),
    ("date", "2026-03-12"), ("date", "2025-03-12"), ("date", "2026-07-01"), ("date", "2026-04-09"),
    ("date", "2026-02-03"), ("date", "2026-01-15"), ("date", "2026-06-30"), ("date", "2025-09"),
    ("date", "2026-03"), ("date", "2025"), ("date", "2026"), ("date", "March"), ("date", 2026),
    ("text", "Dana Whitfield"), ("text", "K2"), ("text", "caf\u00e9"), ("text", "FINAL"), ("text", ""),
    ("text", "the lid"), ("text", 5), ("other", "x"),
]


def damage(rng, text):
    kind = rng.randrange(13)
    words = text.split(" ")
    at = rng.randrange(len(words))
    if kind == 0:
        words[at] = rng.choice(WORDS)
    elif kind == 1:
        del words[at]
    elif kind == 2:
        words.insert(at, rng.choice(WORDS))
    elif kind == 3:
        other = rng.randrange(len(words))
        words[at], words[other] = words[other], words[at]
    elif kind == 4:
        digits = [i for i, c in enumerate(text) if c in "0123456789"]
        if digits:
            i = rng.choice(digits)
            return text[:i] + rng.choice("0123456789") + text[i + 1 :]
    elif kind == 5:
        return "".join(c for c in text if c not in ".,;:'\"" or rng.random() < 0.4)
    elif kind == 6:
        return "".join(
            rng.choice(VARIANTS[c]) if c in VARIANTS and rng.random() < 0.4 else c for c in text
        )
    elif kind == 7:
        for _ in range(rng.randint(1, 4)):
            i = rng.randint(0, len(text))
            text = text[:i] + rng.choice(JUNK) + text[i:]
        return text
    elif kind == 8:
        return rng.choice([text.upper(), text.lower(), text.title()])
    elif kind == 9:
        words.insert(at, rng.choice(["...", "\u2026", "[...]", "[\u2026]", ". . .", "....", ".."]))
    elif kind == 10:
        i = rng.randint(0, len(text))
        return text[:i] + text[i + rng.randint(1, 3) :]
    elif kind == 12:
        words[at] = rng.choice([" ", "\n", "\u00a0 "]) + words[at]
    return " ".join(words)


def span(rng, document):
    if rng.random() < 0.2:
        start = rng.randrange(len(document))
        return document[start : start + rng.randint(0, 200)]
    words = document.split(" ")
    start = rng.randrange(len(words))
    return " ".join(words[start : start + rng.randint(1, 25)])


DATED = ["is on 9 April", "minutes of February 3rd", "Fares rise to $3.25 on July 1", "between 1/15/2026",
         "minutes of March 12", "between 1/15/2026 and 2026-06-30",
         "from Sept. 2025", "2026-06-30. The lid", "meeting is on 9 April 2026"]


# Number phrases that are easy to misread, put into the source and quoted from it.
NUMBERS = ["two and a half", "3 and a quarter", "twenty-five", "one hundred and five", "two hundred thousand",
           "three thousand and two", "two thirds", "$2.4 million", "5 million two", "10m\u00b2", "2\u00bd", "12\u00b3",
           "-$5", "7th", "1.2.3", "3,4", "1,200.50", "2.4 million and three", "5-million", "12bn", "eleven mn", ".5k"]
NUMBER_VALUES = [2, 3, 2.5, 25, 5, 100, 105, 200, 200000, 3000, 3002, 2400000, 2.4, 5000000, 10, 10000000, 21,
                 12, 123, -5, 7, 1.2, 34, 1200.5, 12000000000, 11000000, 500, 0.5]


def make_quote(rng, document):
    parts = [span(rng, document) for _ in range(rng.choice([1, 1, 1, 1, 2, 2, 3]))]
    if len(parts) > 1 and rng.random() < 0.6:  # parts that really are in order
        words = document.split(" ")
        at = rng.randrange(len(words))
        parts = []
        for _ in range(rng.randint(2, 4)):
            size = rng.randint(1, 8)
            parts.append(" ".join(words[at : at + size]))
            at += size + rng.randint(0, 12)
    quote = parts[0]
    for part in parts[1:]:
        quote += rng.choice([" ... ", " \u2026 ", " [...] ", "\u2026", " [\u2026] ", " .. "]) + part
    for _ in range(rng.choice([0, 0, 0, 1, 1, 2, 5])):
        quote = damage(rng, quote)
    return quote


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cases", type=int, default=6000)
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()
    rng = random.Random(args.seed)
    for number in range(args.cases):
        source = rng.choice(DOCUMENTS)
        quote_from = source if rng.random() < 0.95 else rng.choice(DOCUMENTS)
        if rng.random() < 0.3:
            source = damage(rng, source)
        claim = {"claim": "case %d" % number, "quote": make_quote(rng, quote_from)}
        if rng.random() < 0.08:
            source, claim["quote"] = DOCUMENTS[3], rng.choice(DATED)
        elif rng.random() < 0.08:
            phrase = rng.choice(NUMBERS)
            source = "We counted %s of them in all. " % phrase + source
            claim["quote"] = "counted %s of them" % phrase
            claim["values"] = [{"type": "number", "value": v} for v in NUMBER_VALUES]
        if "values" not in claim:
            chosen = rng.sample(VALUES, rng.choice([0, 0, 0, 1, 4, 12]))
            claim["values"] = [{"type": kind, "value": value} for kind, value in chosen]
        options = {}
        if rng.random() < 0.3:
            options["near"] = rng.choice([0, 1, 300, 500, 900, 1000])
        if rng.random() < 0.3:
            options["max_gap"] = rng.choice([0, 1, 10, 50, 200, 5000])
        if rng.random() < 0.2:
            options["min_words"] = rng.choice([0, 1, 5, 10])
        if rng.random() < 0.2:
            options["dayfirst"] = True
        result = check(source, [claim], **options)[0].to_dict()
        case = {"source": source, "claim": claim, "options": options, "result": result}
        sys.stdout.write(json.dumps(case) + "\n")


if __name__ == "__main__":
    main()
