# Receipts: the algorithm

Version 1. This describes what an implementation must return, precisely enough to write a new one.
`spec/cases.json` holds the shared cases. Where this text and the cases seem to disagree, that is a bug: please report it.

All arithmetic is on integers. Offsets count Unicode code points of the original text and ranges are half open, `[start, end)`.

## 1. Input and output

Input: a `source` string, a list of claims, and options.

A claim is an object with `claim` (string), `quote` (string) and `values` (optional list of `{type, value}`). A missing or non-string `quote` counts as no quote. A missing or non-string `claim` is returned as `""`. If `values` is not a list it is treated as empty.

| option | default | meaning |
|---|---|---|
| `near` | 750 | similarity, in permille, from which a passage counts as close |
| `max_gap` | 600 | most code points between two parts of a stitched quote |
| `min_words` | 3 | quotes with fewer words are flagged |
| `dayfirst` | false | read `3/12/2026` as 3 December |

(The JavaScript option names are `near`, `maxGap`, `minWords`, `dayfirst`.)

Output for each claim, in input order:

| field | content |
|---|---|
| `claim`, `quote` | as given; `quote` is null when there was none |
| `verdict` | `backed`, `value_missing`, `misquoted`, `not_found` or `no_quote` |
| `spans` | list of `[start, end]` in the source |
| `similarity` | 0 to 1000 |
| `diff` | list of `{op, quote, source}`, only for `misquoted` |
| `values` | list of `{type, value, found}` |
| `flags` | sorted list of strings |
| `occurrences` | how many times the quote was found, 0 when it was not |
| `reason` | one sentence for people; its wording is not part of the spec |

The report also has `ok` (every verdict is `backed`; true for an empty list) and `counts` (all five verdicts, zeros included).

## 2. Normalization

Quote and source are normalized the same way before anything is compared. Every normalized character keeps the original range it came from.

**Character map.**

- To `'`: U+0060, 00B4, 02B9, 02BB, 02BC, 2018 to 201B, 2032, 2035, 2039, 203A.
- To `"`: U+00AB, 00BB, 02BA, 201C to 201F, 2033, 2036, 301D, 301E, 301F.
- To `-`: U+02D7, 058A, 05BE, 2010 to 2015, 2043, 2212, 2E3A, 2E3B.
- To space: U+0009 to 000D, 001C to 0020, 0085, 00A0, 1680, 2000 to 200A, 2028, 2029, 202F, 205F, 3000.
- U+03C2 (final sigma) to U+03C3.

**Removed characters.** U+00AD, 034F, 180E, 200B to 200F, 202A to 202E, 2060 to 2064, 2066 to 2069, FE00 to FE0F, FEFF.

**Steps.**

1. Drop the removed characters.
2. Cut what is left into chunks. A chunk is one character and all characters after it that continue it. A character continues the one before when its general category is M (any mark), or it is in U+1160 to 11FF (Hangul vowels and finals), or it is U+FF9E or U+FF9F. The chunk's original range runs from its first character to the end of its last one. Removed characters inside that range are covered by it.
3. For each chunk: apply the character map to each character, apply Unicode NFKC to the chunk, apply the map to each resulting character, lowercase each character on its own (full case mapping, no locale), and apply the map once more.
4. Append the characters, each with the chunk's range. A space right after a space is not appended; instead the end of the earlier space's range moves to the end of the new one.
5. Remove one leading and one trailing space if present.

NFKC and categories depend on the Unicode version of the platform. Two implementations can differ on characters that one of them does not know yet.

## 3. Words

A word character has general category L, N or M. Words are found left to right, longest match first:

- a number: ASCII digits, then any number of groups made of one `.` or `,` and digits, then any word characters, then any number of groups made of `'` and word characters. Examples: `2.4`, `1,200`, `2.4m`, `12th`;
- otherwise: word characters, then any number of groups made of `'` and word characters. Example: `didn't`.

Everything else (punctuation, currency signs, symbols) separates words and is not a word.

Words are compared by their **key**: the matched text, changed as follows for words that start with an ASCII digit.

1. If it starts with 1 to 3 digits and one or more groups of a comma and exactly 3 digits, and no digit or comma follows, those commas are removed. `1,200.5` becomes `1200.5`.
2. *Leading point.* If the character before the word is `.`, the key starts with digits not followed by a digit, `.` or `,`, and the point is in an opening position (or follows a `-` that is), the word starts at the point and the key gets `0.` in front. `.5` becomes `0.5`.
3. *Minus sign.* If the character before the word is `-` in an opening position, the word starts there and the key gets `-` in front. The same when the character before is a currency sign and the one before that is `-` in an opening position: `-$5` becomes `-5`.

A position is *opening* when it is the start of the text or the character before it is a space, one of `( [ { " '`, or a currency sign. A currency sign is a character of category Sc in the Basic Multilingual Plane.

**Screen range.** For display, a word's start is moved left over any of `( [ { " ' #` and currency signs, and its end is moved right over one `%`. Used in sections 5 and 6.

If the quote has no words, the verdict is `no_quote`, similarity 0, no spans, no flags, and every value is not found.

## 4. Finding the quote

An **occurrence** of a word list is a source word index where the same keys follow one another. An occurrence is **verbatim** when the punctuation agrees too: align the first word of the quote text with the first word of the occurrence, and the whole normalized quote text, including what stands before its first word and after its last, equals the source text there.

1. Find all occurrences of the complete quote. If any is verbatim, take the first verbatim one. The quote is found.
2. Otherwise cut the normalized quote at every match of `[` optional space, three or more dots, optional space `]`; or three or more dots; or `. . .`. (NFKC has already turned `…` into three dots.) Trim spaces from the parts and drop parts without words.
3. If one part is left: take its first verbatim occurrence, or else its first occurrence. If there is one, the quote is found.
4. If two or more parts are left, the quote is **stitched** (flag `stitched`, whatever the verdict). Find the occurrences of each part. A placement picks one occurrence for each part so that each starts at or after the word that follows the previous one, and the gap is at most `max_gap`. The gap is the original start of the part's first word minus the original end of the previous part's last word. For each occurrence, only the first usable occurrence of the next part is considered, where usable means that the rest can be placed too. Take the placement with the leftmost first part. If there is one, the quote is found.

When found, `occurrences` is the number of occurrences in cases 1 and 3, and the number of usable occurrences of the first part in case 4. The similarity is 1000 and `diff` is empty.

## 5. A found quote

One span for each part (one in all for a quote that is not stitched). A verbatim part's span is the original range of the matched normalized text. Otherwise the span is the screen range from the first word to the last, and the flag `punctuation_differs` is set.

Flag `repeated` is set when `occurrences` is more than 1.

Values are looked up in the source text of the spans, each span on its own. The verdict is `backed` when every value is found, otherwise `value_missing`.

## 6. A quote that is not found

Values are looked up in the quote as the model wrote it. They do not affect the verdict.

**Parts found but not placeable.** When every part of a stitched quote has an occurrence but there is no placement, the verdict is `misquoted`, similarity 1000, with the first occurrence of each part as its span and one `equal` run for each part.

**Otherwise** each part (or the whole quote) is aligned with its closest window in the source.

Let the part have `m` words and the source `n`. `D[0][j] = 0`, `D[i][0] = i`, and
`D[i][j] = min(D[i-1][j-1] + (0 if the keys are equal else 1), D[i-1][j] + 1, D[i][j-1] + 1)`.

1. `best` is the minimum of `D[m][1..n]`. If `n` is 0 or `best` is `m`, the part has no window.
2. The window ends at the first `j` with `D[m][j] = best`, moved right for as long as the next `j` has the same value. (So a changed last word is shown as replaced, not as missing.)
3. Go back from `(m, j)` until `i` is 0. At each cell take the first of these that explains its value: the diagonal (equal or replaced word), then `D[i-1][j] + 1` (a word only in the quote), then `D[i][j-1] + 1` (a word only in the source).

Implementations may compute this any way that gives the same path. For example, only the last `m + best` columns are needed for step 3.

For each part let `L = max(m, words in the window)` and `d = best`, or `L = d = m` without a window. With sums over all parts, `similarity = floor(1000 * (L - d) / L)`.

If at least one part has a window and the similarity is at least `near`, the verdict is `misquoted`. Otherwise it is `not_found`, with no spans and an empty diff. The similarity is reported either way.

**Spans and diff of a misquoted claim.** Each part with a window gives one span, in quote order: the screen range from the window's first word to its last.

Neighboring steps of the path that are all equal, or all not equal, form a run. Runs do not cross parts. The op is `equal`; or for changed runs `replace` (words on both sides), `insert` (only in the quote: the model added them) or `delete` (only in the source: the model left them out). A part without a window is one `insert` run.

The texts of the runs are slices of the originals that leave nothing out:

- on the quote side, a run starts at the original screen start of its first quote word and ends where the next run with quote words starts. The first starts at 0 and the last ends at the end of the quote;
- on the source side the same holds inside each part's span;
- a side without words is `""`.

Joined together, the `quote` texts give the quote and the `source` texts give the text of the spans.

## 7. Values

For numbers and dates the passage is normalized as in section 2 with one change: a chunk whose first character has category No is written as markers. Each character of its NFKC form becomes U+2044 if that form contains U+2044 (fractions such as ½), else `^` (superscripts and the like). So a footnote mark never becomes a digit of a number.

Two words are *joined* when exactly one space or one `-` stands between them.

### number

The passage's words are read as follows. The value is found when it equals one of the numbers exactly, as a decimal.

- *Digits.* The key must be an optional `-`, digits with at most one `.` and digits after it, and an optional suffix. (Keys such as `3,4` or `1.2.3` are not numbers.) A word that touches U+2044 is not a number. Suffix `k`: thousand; `m`, `mn`: million; `b`, `bn`: billion; `tn`: trillion. When `^` follows the word, the suffix is taken as a unit instead. Suffixes `st nd rd th`, or any with an ASCII digit or `'`, make it no number. Any other suffix is a unit and is ignored.
- *Words.* `zero` to `twelve`.
- *Magnitudes.* For a number without a suffix, every following joined word among `hundred thousand million billion trillion mn bn tn` multiplies it. The number without its magnitude is not stated: `2.4 million` is not 2.4.
- *Longer number words are not read, and neither are their parts.* A number word is skipped when it is joined to a word before it that is one of `twenty` to `ninety` or a magnitude, or to `and` joined to `hundred` or `thousand`; or when it is joined to a following fraction word (`half`, `third`, `quarter`, `fourth`, `fifth`, `tenth` and their plurals). A number with a magnitude is skipped when a number word (`zero` to `nineteen`, `twenty` to `ninety`) is joined after it. A number written in words that is or ends in `hundred` or `thousand` is skipped when `and` and a number word are joined after it. Any number is skipped when `and a half` or `and a quarter` is joined after it.

Percent and currency signs are ignored. A declared value may be a JSON number or a string; a string is read by these same rules and must hold exactly one distinct number.

### date

The value must be `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. A *year* is a word of exactly four digits starting with 1 or 2, with no currency sign before it. A *month* is an English month name, its first three letters, or `sept`. A *day* is one or two digits, optionally with `st nd rd th`. The passage states these dates (quoted strings are what stands between the words):

- month, `" "` or `". "`, day, and optionally `" "` or `", "` and a year. Also month and a word like `12,2026`;
- month, one of `" "`, `". "`, `", "`, `"., "`, and a year (no day);
- day, `" "`, optionally `of` and `" "`, month, and optionally one of `" "`, `", "`, `". "`, `"., "` and a year;
- `N/N/YYYY`, month first unless `dayfirst`;
- `YYYY-MM-DD`, with an optional `t` and digits glued to the day.

Months outside 1 to 12 and days outside 1 to 31 are ignored.

- `YYYY` is found when that year stands anywhere in a passage.
- `YYYY-MM` is found when a stated date has that month and that year.
- `YYYY-MM-DD` is found when a stated date has that month, day and year. It is also found when a stated date has that month and day and no year of its own; if the year then does not stand elsewhere in the passages, the flag `year_not_in_quote` is set.

### text

Found when the value's words follow one another in a passage (sections 2 and 3). A value without words is not found.

Any other type, or a value of the wrong kind, is not found.

## 8. Flags

| flag | set when |
|---|---|
| `punctuation_differs` | a found quote has a part that is not verbatim |
| `repeated` | a found quote has more than one occurrence |
| `short_quote` | the quote, or any part of a stitched one, has fewer than `min_words` words |
| `stitched` | the quote was treated as several parts |
| `year_not_in_quote` | a date was accepted without its year |

`short_quote`, `stitched` and `year_not_in_quote` do not depend on the verdict.
