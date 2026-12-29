# Receipts

[![CI](https://github.com/diti85/receipts/actions/workflows/ci.yml/badge.svg)](https://github.com/diti85/receipts/actions/workflows/ci.yml)

Receipts checks what an AI says about a document. It keeps a claim only if the document really says it.

<p>
<a href="https://llm-receipts.vercel.app">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/img/banner-m.svg">
    <img src="docs/img/banner.svg" width="100%" alt="Receipts. Keep an AI's claim only if the source says it. Every quote is looked up in the document, word for word, and the numbers and dates are checked against it. Try it in your browser.">
  </picture>
</a>
</p>

**[Try it in your browser](https://llm-receipts.vercel.app)**. The page opens with a sample already checked, and you can paste your own document and claims. It runs on your device and sends nothing anywhere.

## The problem

You ask a model to pull facts out of a document. Most of them are right. Some are not, and they look the same.

Asking for a quote with each fact helps, but models change quotes too. The document says "approved an operating budget of $2.4 million". The model returns the quote "approved an operating budget of $2.5 million". It looks like proof, and nobody opens the document to compare.

Receipts does the comparing. It looks for the quote in the document, word for word. If a word was changed, it shows which one. It also checks that the numbers and dates in the claim are in the quote.

It is plain text checking. There are no model calls and no network, so it gives the same answer every time and is cheap enough to run on every extraction.

## Python

```
pip install git+https://github.com/diti85/receipts
```

```python
from receipts import check

source = "After a short debate, the board approved an operating budget of $2.4 million."
claims = [
    {"claim": "The board approved the budget.", "quote": "the board approved an operating budget"},
    {"claim": "The budget is $2.5 million.", "quote": "an operating budget of $2.5 million",
     "values": [{"type": "number", "value": 2500000}]},
]
report = check(source, claims)
for r in report:
    print(r.verdict, "|", r.reason)
print(report.ok, len(report.kept()))
```

```
backed | The source says exactly this.
misquoted | Close, but the source says "$2.4" where the quote says "$2.5".
False 1
```

`report.kept()` returns the claims that are backed. `report.counts` counts each verdict. Each result has `verdict`, `spans`, `similarity`, `diff`, `values`, `flags`, `occurrences` and `reason`. `report.to_dict()` gives plain data for JSON.

Options: `check(source, claims, near=750, max_gap=600, min_words=3, dayfirst=False)`. [SPEC.md](SPEC.md) explains them.

## JavaScript

Copy [`js/receipts.js`](js/receipts.js) into your project. It is one file and needs nothing else.

```js
import { check } from "./receipts.js";

const source = "After a short debate, the board approved an operating budget of $2.4 million.";
const report = check(source, [
  { claim: "The budget is $2.5 million.", quote: "an operating budget of $2.5 million" },
]);
const [r] = report.results;
console.log(r.verdict, r.similarity, r.spans);
console.log(r.diff);
```

```
misquoted 833 [ [ 41, 76 ] ]
[
  {
    op: 'equal',
    quote: 'an operating budget of ',
    source: 'an operating budget of '
  },
  { op: 'replace', quote: '$2.5 ', source: '$2.4 ' },
  { op: 'equal', quote: 'million', source: 'million' }
]
```

Spans count Unicode code points in both languages. In JavaScript, call `toUtf16(source, spans)` before you slice a string with them.

## Command line

```
receipts check examples/notice.txt examples/claims.json
```

```
BACKED         About 41,000 kettles are being recalled.
               The source says exactly this.

MISQUOTED      There were 12 reports of cracked lids.
               Close, but the source says "eleven" where the quote says "twelve".

VALUE MISSING  Refunds of $38.50 are paid by June 30, 2026.
               The quote is in the source, but it does not contain 2026-06-30.

NOT FOUND      The kettles were made in one factory.
               Nothing in the source reads like this quote.

backed ................ 1
value missing ......... 1
misquoted ............. 1
not found ............. 1
claims ................ 4
```

The exit code is 0 when every claim is backed, 1 when one is not, and 2 when a file cannot be read. That makes it usable in CI and in evals. Add `--json` for the full report. `python -m receipts` works too.

## Asking a model for quotes

Put something like this in your prompt:

```
Return a JSON list. For each fact, give:
- "claim": the fact in one sentence.
- "quote": the words of the document that state it, copied exactly.
  Do not fix, shorten or reword them. If you must skip words, write ... in
  their place.
- "values": the numbers, dates and names in your claim, as
  {"type": "number", "value": 2400000},
  {"type": "date", "value": "2026-03-12"} or
  {"type": "text", "value": "..."}.
  Every one of them must appear in the quote.
If no words in the document state a fact, leave the fact out.
```

Then drop what is not backed, or send it back to the model with the reason.

## The five verdicts

Say the document reads "The board approved a budget of $2.4 million. It did not approve the night bus."

| Verdict | Meaning | Example quote |
|---|---|---|
| `backed` | The words are there, and so are the values. | "approved a budget of $2.4 million" |
| `value_missing` | The words are there, but a value in the claim is not in them. | the same quote, for a claim that adds "on March 12" |
| `misquoted` | A close passage exists, but words were changed. You get the passage and a word diff. | "It did approve the night bus" |
| `not_found` | Nothing in the document reads like it. | "ridership doubled last winter" |
| `no_quote` | The claim came without a quote. | |

Flags add detail to a verdict: `stitched` (parts joined with dots), `punctuation_differs`, `short_quote`, `repeated` and `year_not_in_quote`.

## What counts as the same words

Ignored: upper and lower case, line breaks and kinds of spaces, curly or straight quotation marks, kinds of dashes, invisible characters, ligatures and full-width letters, and how an accent is encoded. Different punctuation is accepted and flagged.

Not ignored: any changed, missing or added word. `$2` is not `$2.4`, `didn't` is not `did`, and `-5` is not `5`.

A quote with `...` or `[...]` in it is checked part by part. The parts must be in the document in that order, at most 600 characters apart.

## What it checks in values

- **Numbers:** `2400000` is found in `$2.4 million`, `$2.4M`, `2.4m` and `2,400,000`. Also `k`, `bn`, `thousand`, `billion`, percentages, and `zero` to `twelve` in words. The match is exact: `$2.4 million` does not support 2,412,345.
- **Dates:** `2026-03-12` is found in `March 12, 2026`, `12 March 2026`, `Mar. 12`, `March 12th`, `3/12/2026` and `2026-03-12`. `2026-03` and `2026` work too. If the quote gives no year, the date passes with a flag.
- **Text:** a name or phrase, as whole words.

## Limits

- It proves the document contains the words. It does not prove that the claim follows from them.
- A real quote can still mislead. It can be cut before "not", cut right before "million", taken out of context, or contradicted on the next page. "It did ... approve the night bus" passes, because both parts are there. It is flagged `short_quote` and `stitched`, so look at the flags.
- Values are only checked if the model declares them. A claim with a wrong number in its text and no `values` can be backed.
- Paraphrased evidence is rejected on purpose, even when it is right.
- Punctuation is not compared strictly. A lost percent or currency sign gives a flag, not a failure.
- Numbers and dates cover the formats above and nothing more. Month names and number words are English only. `1.200` is read as 1.2, never as 1200.
- A quote that ends in the middle of a word split by a line-end hyphen in a PDF will not match.

## How it is tested

- `spec/cases.json` has 127 cases, each with the reason it is there. Python and JavaScript both run all of them.
- A differential fuzz test damages real quotes at random, then compares the two implementations field by field. The last run covered 60,000 cases (20,000 each for seeds 1, 2 and 3) with no mismatches. To make sure it can catch a difference, five small bugs were put into copies of the JavaScript checker, one at a time. It caught all five.
- Unit tests cover the tokenizer, the offset map, and the number and date readers in both languages.
- Speed: a 60-word quote against a 200,000-character document takes about 0.1 seconds or less in Python and about 0.02 seconds in Node on an Apple silicon laptop. Run `scripts/timing.py` to measure yours.
- Tested with Python 3.9, 3.13 and 3.14, and Node 20, 22 and 25.

```
uv run --with pytest pytest -q
node --test js/test/*.test.js
scripts/fuzz.sh 20000 1
```

[SPEC.md](SPEC.md) describes the algorithm in enough detail to write it again in another language. The playground is in `site/`. It is a static page, and `scripts/sync-site.sh` copies the checker into it.

## Where this comes from

I use this rule in [AIP Signals](https://github.com/diti85/diti85/blob/main/work/aip-signals.md), a product of mine that reads web pages with a model. There, a fact is kept only if its supporting quote is on the page word for word and passes a code check for its type.

The rule is useful anywhere a model pulls facts out of text, so I wrote it again from scratch as a small library. None of the product's code, prompts or data is in here.

The picture at the top is made with [Plates](https://github.com/diti85/plates), using the visual in [`docs/receipt_visual.py`](docs/receipt_visual.py).

## License

MIT. Copyright 2026 Endrit Basha.
