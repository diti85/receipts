/**
 * Receipts: keep an AI's claim only if the source says it.
 *
 * One file, no dependencies. Works in Node 20+ and in browsers. It follows
 * SPEC.md and returns the same results as the Python library `receipts`.
 *
 *   import { check } from "./receipts.js";
 *   const report = check(source, [{ claim: "...", quote: "..." }]);
 *
 * Offsets in the results count Unicode code points, not UTF-16 units. Use
 * toUtf16(source, spans) before slicing a JavaScript string or building a DOM range.
 *
 * MIT License. Copyright (c) 2026 Endrit Basha.
 */

export const VERDICTS = ["backed", "value_missing", "misquoted", "not_found", "no_quote"];

// ---------------------------------------------------------------------------
// Normalization, SPEC.md section 2

const FRACTION_SLASH = "\u2044";

const MAP = new Map();
for (const c of "\u0060\u00b4\u02b9\u02bb\u02bc\u2018\u2019\u201a\u201b\u2032\u2035\u2039\u203a") MAP.set(c, "'");
for (const c of "\u00ab\u00bb\u02ba\u201c\u201d\u201e\u201f\u2033\u2036\u301d\u301e\u301f") MAP.set(c, '"');
for (const c of "\u02d7\u058a\u05be\u2010\u2011\u2012\u2013\u2014\u2015\u2043\u2212\u2e3a\u2e3b") MAP.set(c, "-");
for (const c of
  "\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f \x85\xa0\u1680" +
  "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a" +
  "\u2028\u2029\u202f\u205f\u3000") MAP.set(c, " ");
MAP.set("\u03c2", "\u03c3"); // final sigma, so that per-character lowercasing is consistent

const REMOVED = /^[\u00ad\u034f\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufe00-\ufe0f\ufeff]$/;
const CONTINUES = /^[\p{M}\u1160-\u11ff\uff9e\uff9f]$/u;
const OTHER_NUMBER = /^\p{No}$/u;

const mapped = (c) => MAP.get(c) ?? c;

/**
 * Normalize for comparison, keeping where every character came from.
 * starts[i] and ends[i] are the original code-point range of text[i].
 *
 * With markNumerics, superscripts and vulgar fractions become the markers "^"
 * and U+2044 instead of plain digits, so that a footnote mark is never read as
 * part of a number. Only the value parsers use that form.
 */
export function normalize(source, markNumerics = false) {
  const chars = Array.from(source);
  const n = chars.length;
  const out = [];
  const starts = [];
  const ends = [];
  let lastSpace = false;
  let i = 0;

  const emit = (c, start, end) => {
    if (c === " ") {
      if (lastSpace) {
        ends[ends.length - 1] = end;
        return;
      }
      lastSpace = true;
    } else {
      lastSpace = false;
    }
    out.push(c);
    for (let k = 0; k < c.length; k++) {
      starts.push(start);
      ends.push(end);
    }
  };

  while (i < n) {
    const ch = chars[i];
    if (ch > "\x20" && ch < "\x7f" && ch !== "`" && !(i + 1 < n && chars[i + 1] > "\x7f")) {
      emit(ch.toLowerCase(), i, i + 1);
      i++;
      continue;
    }
    if (REMOVED.test(ch)) {
      i++;
      continue;
    }
    let chunk = mapped(ch);
    const start = i;
    let end = ++i;
    while (i < n) {
      const next = chars[i];
      if (next <= "\x7f") break;
      if (REMOVED.test(next)) {
        i++;
      } else if (CONTINUES.test(next)) {
        chunk += mapped(next);
        end = ++i;
      } else {
        break;
      }
    }
    let composed = chunk.normalize("NFKC");
    if (markNumerics && OTHER_NUMBER.test(ch)) {
      const marker = composed.includes(FRACTION_SLASH) ? FRACTION_SLASH : "^";
      composed = marker.repeat(Array.from(composed).length);
    }
    for (const c of composed) {
      for (const low of mapped(c).toLowerCase()) emit(mapped(low), start, end);
    }
  }
  let text = out.join("");
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    starts.pop();
    ends.pop();
  }
  if (text.startsWith(" ")) {
    text = text.slice(1);
    starts.shift();
    ends.shift();
  }
  return { text, starts, ends };
}

// ---------------------------------------------------------------------------
// Words, SPEC.md section 3

const TOKEN = /[0-9]+(?:[.,][0-9]+)*[\p{L}\p{N}\p{M}]*(?:'[\p{L}\p{N}\p{M}]+)*|[\p{L}\p{N}\p{M}]+(?:'[\p{L}\p{N}\p{M}]+)*/gu;
const GROUPED = /^([0-9]{1,3}(?:,[0-9]{3})+)(?![0-9,])/;
const PLAIN_INT = /^[0-9]+(?![0-9.,])/;
const CURRENCY = /^\p{Sc}$/u;

const isCurrency = (c) => c !== undefined && CURRENCY.test(c);

/** True when a sign or a leading point at i can belong to the number after it. */
function opensNumber(text, i) {
  if (i === 0) return true;
  const c = text[i - 1];
  return " ([{\"'".includes(c) || isCurrency(c);
}

/** Split normalized text into words. A number such as 2.4 or 1,200 is one word. */
export function tokenize(text) {
  const tokens = [];
  for (const m of text.matchAll(TOKEN)) {
    let start = m.index;
    const end = start + m[0].length;
    let key = m[0];
    if (key[0] >= "0" && key[0] <= "9") {
      const grouped = GROUPED.exec(key);
      if (grouped) key = grouped[1].replaceAll(",", "") + key.slice(grouped[0].length);
      if (start && text[start - 1] === "." && PLAIN_INT.test(key)) {
        if (
          opensNumber(text, start - 1) ||
          (start > 1 && text[start - 2] === "-" && opensNumber(text, start - 2))
        ) {
          start -= 1;
          key = "0." + key;
        }
      }
      if (start && text[start - 1] === "-" && opensNumber(text, start - 1)) {
        start -= 1;
        key = "-" + key;
      } else if (
        start > 1 &&
        text[start - 2] === "-" &&
        isCurrency(text[start - 1]) &&
        opensNumber(text, start - 2)
      ) {
        start -= 2;
        key = "-" + key;
      }
    }
    tokens.push({ start, end, key });
  }
  return tokens;
}

/** Where a token starts on screen: with its currency sign or opening mark. */
function lead(text, token) {
  let i = token.start;
  while (i && ("([{\"'#".includes(text[i - 1]) || isCurrency(text[i - 1]))) i--;
  return i;
}

/** Where a token ends on screen: with its percent sign. */
const tail = (text, token) => (text[token.end] === "%" ? token.end + 1 : token.end);

/** For each code point of text, and for its end, the matching UTF-16 index. */
function utf16Offsets(text) {
  const offsets = [0];
  let at = 0;
  for (const c of text) offsets.push((at += c.length));
  return offsets;
}

/** Turn code-point spans into UTF-16 ones, for slicing strings and for DOM ranges. */
export function toUtf16(text, spans) {
  const offsets = utf16Offsets(text);
  return spans.map(([start, end]) => [offsets[start], offsets[end]]);
}

/** A text with everything the checker needs, computed once. */
class Document {
  constructor(raw) {
    this.raw = raw;
    Object.assign(this, normalize(raw));
    this.tokens = tokenize(this.text);
    this.keys = this.tokens.map((t) => t.key);
    this.offsets = utf16Offsets(raw);
    this.length = this.offsets.length - 1;
    this.where = new Map();
    this.keys.forEach((key, i) => {
      const list = this.where.get(key);
      if (list) list.push(i);
      else this.where.set(key, [i]);
    });
  }

  slice(start, end) {
    return start < end ? this.raw.slice(this.offsets[start], this.offsets[end]) : "";
  }

  original(start, end) {
    return [this.starts[start], this.ends[end - 1]];
  }

  screenRange(first, last) {
    return this.original(lead(this.text, this.tokens[first]), tail(this.text, this.tokens[last]));
  }

  screenStart(index) {
    return this.starts[lead(this.text, this.tokens[index])];
  }
}

// ---------------------------------------------------------------------------
// Finding words, SPEC.md sections 4 and 6

/** Every source token index at which the given words start, in order. */
function occurrences(source, keys) {
  const { keys: words } = source;
  return (source.where.get(keys[0]) ?? []).filter((i) => {
    if (i + keys.length > words.length) return false;
    for (let k = 1; k < keys.length; k++) if (words[i + k] !== keys[k]) return false;
    return true;
  });
}

/** The source window nearest to the quote, or null when they share no word. */
function closest(source, quoteKeys) {
  const m = quoteKeys.length;
  const n = source.keys.length;
  if (!n) return null;
  const ids = new Map();
  const quoteIds = Int32Array.from(quoteKeys, (key) => {
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });

  // Sellers' algorithm, one column per source token.
  const column = new Int32Array(m + 1);
  for (let i = 0; i <= m; i++) column[i] = i;
  const row = new Int32Array(n);
  for (let j = 0; j < n; j++) {
    const id = ids.get(source.keys[j]) ?? -1;
    let diagonal = 0;
    let above = 0;
    for (let i = 1; i <= m; i++) {
      const left = column[i];
      let cost = diagonal + (quoteIds[i - 1] === id ? 0 : 1);
      if (left + 1 < cost) cost = left + 1;
      if (above + 1 < cost) cost = above + 1;
      column[i] = cost;
      above = cost;
      diagonal = left;
    }
    row[j] = column[m];
  }
  let best = row[0];
  for (let j = 1; j < n; j++) if (row[j] < best) best = row[j];
  if (best >= m) return null;
  let end = row.indexOf(best);
  while (end + 1 < n && row[end + 1] === best) end++;

  // An alignment of cost `best` spans at most m + best source tokens, so the
  // table is only needed that far back.
  const base = Math.max(0, end + 1 - (m + best));
  const width = end + 1 - base;
  const stride = width + 1;
  const table = new Int32Array((m + 1) * stride);
  const differs = (i, j) => (source.keys[base + j - 1] === quoteKeys[i - 1] ? 0 : 1);
  for (let i = 1; i <= m; i++) {
    table[i * stride] = i;
    for (let j = 1; j <= width; j++) {
      table[i * stride + j] = Math.min(
        table[(i - 1) * stride + j - 1] + differs(i, j),
        table[(i - 1) * stride + j] + 1,
        table[i * stride + j - 1] + 1,
      );
    }
  }
  const steps = [];
  let i = m;
  let j = width;
  while (i) {
    const here = table[i * stride + j];
    if (j && here === table[(i - 1) * stride + j - 1] + differs(i, j)) {
      i--;
      j--;
      steps.push([i, base + j]);
    } else if (here === table[(i - 1) * stride + j] + 1) {
      i--;
      steps.push([i, null]);
    } else {
      j--;
      steps.push([null, base + j]);
    }
  }
  steps.reverse();
  return { distance: best, steps, length: steps.filter((s) => s[1] !== null).length };
}

// ---------------------------------------------------------------------------
// Values, SPEC.md section 7

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const SPELLED = new Map(UNITS.map((word, i) => [word, String(i)]));
const TENS = new Set("twenty thirty forty fifty sixty seventy eighty ninety".split(" "));
const NUMBER_WORDS = new Set([
  ...UNITS,
  ..."thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" "),
  ...TENS,
]);
const MAGNITUDES = new Map(
  Object.entries({ hundred: 2, thousand: 3, million: 6, billion: 9, trillion: 12, mn: 6, bn: 9, tn: 12 }),
);
const SUFFIXES = new Map(Object.entries({ k: 3, m: 6, mn: 6, b: 9, bn: 9, tn: 12 }));
const ORDINALS = new Set(["st", "nd", "rd", "th"]);
const PARTS = new Set(
  "half halves third thirds quarter quarters fourth fourths fifth fifths tenth tenths".split(" "),
);

/** An exact, float-free form of a decimal number: 2.4 million is "24e5". */
function decimalKey(sign, whole, fraction, shift) {
  const digits = (whole + fraction).replace(/^0+/, "");
  const stripped = digits.replace(/0+$/, "");
  if (!stripped) return "0";
  return `${sign}${stripped}e${shift - fraction.length + digits.length - stripped.length}`;
}

/** The tokens of a passage, with what stands between them. */
class Words {
  constructor(passage) {
    this.text = normalize(passage, true).text;
    this.tokens = tokenize(this.text);
  }
  key(i) {
    return this.tokens[i]?.key ?? "";
  }
  gap(i) {
    if (i < 0 || i >= this.tokens.length - 1) return "";
    return this.text.slice(this.tokens[i].end, this.tokens[i + 1].start);
  }
  joined(i) {
    const gap = this.gap(i);
    return gap === " " || gap === "-";
  }
  before(i) {
    return this.text[this.tokens[i].start - 1] ?? "";
  }
  after(i) {
    return this.text[this.tokens[i].end] ?? "";
  }
}

/** Every number a passage states, as decimal keys such as "24e5". */
export function numbersIn(passage) {
  const words = new Words(passage);
  const found = new Set();
  for (let i = 0; i < words.tokens.length; i++) {
    const key = numberAt(words, i);
    if (key !== null) found.add(key);
  }
  return found;
}

function numberAt(words, i) {
  const key = words.key(i);
  const spelled = SPELLED.has(key);
  let sign = "";
  let whole;
  let fraction = "";
  let suffix = "";
  if (spelled) {
    if (words.joined(i - 1)) {
      const previous = words.key(i - 1);
      if (TENS.has(previous) || MAGNITUDES.has(previous)) return null;
      if (
        previous === "and" &&
        words.joined(i - 2) &&
        ["hundred", "thousand"].includes(words.key(i - 2))
      ) return null;
    }
    if (words.joined(i) && PARTS.has(words.key(i + 1))) return null;
    whole = SPELLED.get(key);
  } else {
    const m = /^(-?)([0-9]+(?:[.,][0-9]+)*)([^]*)$/.exec(key);
    const body = m && /^([0-9]+)(?:\.([0-9]+))?$/.exec(m[2]);
    if (!body) return null;
    if (words.before(i) === FRACTION_SLASH || words.after(i) === FRACTION_SLASH) return null;
    [, sign, , suffix] = m;
    whole = body[1];
    fraction = body[2] ?? "";
  }

  let shift = 0;
  if (suffix) {
    if (ORDINALS.has(suffix) || /[0-9']/.test(suffix)) return null;
    // "10m" is ten million, "10m" with a superscript 2 is an area.
    if (words.after(i) !== "^") shift = SUFFIXES.get(suffix) ?? 0;
    return decimalKey(sign, whole, fraction, shift);
  }

  let last = i;
  while (words.joined(last) && MAGNITUDES.has(words.key(last + 1))) {
    last++;
    shift += MAGNITUDES.get(words.key(last));
  }
  if (words.joined(last)) {
    const following = words.key(last + 1);
    if (last > i && NUMBER_WORDS.has(following)) return null;
    if (following === "and" && words.joined(last + 1)) {
      if (
        spelled &&
        ["hundred", "thousand"].includes(words.key(last)) &&
        NUMBER_WORDS.has(words.key(last + 2))
      ) return null;
      if (
        words.key(last + 2) === "a" &&
        words.joined(last + 2) &&
        ["half", "quarter"].includes(words.key(last + 3))
      ) return null;
    }
  }
  return decimalKey(sign, whole, fraction, shift);
}

function numberValueKey(value) {
  if (typeof value === "number") {
    const m = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/.exec(String(value));
    return m && decimalKey(m[1], m[2], m[3] ?? "", Number(m[4] ?? 0));
  }
  if (typeof value === "string") {
    const found = numbersIn(value);
    return found.size === 1 ? [...found][0] : null;
  }
  return null;
}

const MONTHS = new Map([["sept", 9]]);
"january february march april may june july august september october november december"
  .split(" ")
  .forEach((name, i) => {
    MONTHS.set(name, i + 1);
    MONTHS.set(name.slice(0, 3), i + 1);
  });

const DAY = /^([0-9]{1,2})(?:st|nd|rd|th)?$/;

/** The dates a passage states, and every year that stands in it. */
export function datesIn(passage, dayfirst = false) {
  const words = new Words(passage);
  const mentions = [];
  const years = new Set();

  const yearAt = (i) => {
    const key = words.key(i);
    return /^[12][0-9]{3}$/.test(key) && !isCurrency(words.before(i) || " ") ? Number(key) : null;
  };
  const yearAfter = (i, gaps) => (gaps.includes(words.gap(i)) ? yearAt(i + 1) : null);
  const add = (year, month, day) => {
    if (month < 1 || month > 12 || (day !== null && (day < 1 || day > 31))) return;
    mentions.push({ year, month, day });
    if (year !== null) years.add(year);
  };

  for (let i = 0; i < words.tokens.length; i++) {
    const own = yearAt(i);
    if (own !== null) years.add(own);
    const key = words.key(i);
    const month = MONTHS.get(key);
    if (month) {
      if ([" ", ". "].includes(words.gap(i))) {
        const next = words.key(i + 1);
        const day = DAY.exec(next);
        const both = /^([0-9]{1,2}),([0-9]{4})$/.exec(next);
        if (day) add(yearAfter(i + 1, [" ", ", "]), month, Number(day[1]));
        else if (both) add(Number(both[2]), month, Number(both[1]));
      }
      const year = yearAfter(i, [" ", ". ", ", ", "., "]);
      if (year !== null) add(year, month, null);
      continue;
    }
    const day = DAY.exec(key);
    if (day) {
      let j = i + 1;
      if (words.gap(i) === " " && words.key(j) === "of" && words.gap(j) === " ") j++;
      if (words.gap(j - 1) === " " && MONTHS.has(words.key(j))) {
        add(yearAfter(j, [" ", ", ", ". ", "., "]), MONTHS.get(words.key(j)), Number(day[1]));
      }
    }
    if (
      /^[0-9]{1,2}$/.test(key) &&
      /^[0-9]{1,2}$/.test(words.key(i + 1)) &&
      words.gap(i) === "/" &&
      words.gap(i + 1) === "/"
    ) {
      const year = yearAt(i + 2);
      if (year !== null) {
        const pair = [Number(key), Number(words.key(i + 1))];
        if (dayfirst) pair.reverse();
        add(year, pair[0], pair[1]);
      }
    }
    if (
      own !== null &&
      /^[0-9]{2}$/.test(words.key(i + 1)) &&
      words.gap(i) === "-" &&
      words.gap(i + 1) === "-"
    ) {
      const iso = /^([0-9]{2})(?:t[0-9]*)?$/.exec(words.key(i + 2));
      if (iso) add(own, Number(words.key(i + 1)), Number(iso[1]));
    }
  }
  return { mentions, years };
}

function findDate(passages, value, dayfirst) {
  const m =
    typeof value === "string" && /^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/.exec(value);
  if (!m) return [false, false];
  const [year, month, day] = [m[1], m[2], m[3]].map((x) => (x === undefined ? null : Number(x)));
  const stated = passages.map((p) => datesIn(p, dayfirst));
  const mentions = stated.flatMap((s) => s.mentions);
  const hasYear = stated.some((s) => s.years.has(year));
  if (month === null) return [hasYear, false];
  if (day === null) return [mentions.some((d) => d.year === year && d.month === month), false];
  const sameDay = mentions.filter((d) => d.month === month && d.day === day);
  if (sameDay.some((d) => d.year === year)) return [true, false];
  if (sameDay.some((d) => d.year === null)) return [true, !hasYear];
  return [false, false];
}

function findText(passages, value) {
  if (typeof value !== "string") return false;
  const wanted = tokenize(normalize(value).text).map((t) => t.key);
  if (!wanted.length) return false;
  return passages.some((passage) => {
    const keys = tokenize(normalize(passage).text).map((t) => t.key);
    return keys.some((_, i) => wanted.every((key, k) => keys[i + k] === key));
  });
}

/** [whether the value is in one of the passages, whether its year is missing] */
function findValue(passages, type, value, dayfirst) {
  if (type === "number") {
    const key = numberValueKey(value);
    return [key !== null && passages.some((p) => numbersIn(p).has(key)), false];
  }
  if (type === "date") return findDate(passages, value, dayfirst);
  if (type === "text") return [findText(passages, value), false];
  return [false, false];
}

// ---------------------------------------------------------------------------
// The checker, SPEC.md sections 4 to 9

/**
 * Check every claim's quote, and the values it declares, against the source.
 *
 * @param {string} source
 * @param {Array<{claim?: string, quote?: string, values?: Array<{type: string, value: any}>}>} claims
 * @param {{near?: number, maxGap?: number, minWords?: number, dayfirst?: boolean}} [options]
 *   near: similarity, in permille, from which a passage counts as misquoted (750)
 *   maxGap: most characters allowed between two parts of a stitched quote (600)
 *   minWords: quotes shorter than this are flagged short_quote (3)
 *   dayfirst: read 3/12/2026 as 3 December instead of March 12 (false)
 */
export function check(source, claims, options = {}) {
  if (typeof source !== "string") throw new TypeError("source must be a string");
  if (!Array.isArray(claims)) throw new TypeError("claims must be a list of claims");
  const settings = { near: 750, maxGap: 600, minWords: 3, dayfirst: false, ...options };
  const document = new Document(source);
  const results = claims.map((claim) => {
    if (claim === null || typeof claim !== "object" || Array.isArray(claim)) {
      throw new TypeError('each claim must be an object such as {"claim": ..., "quote": ...}');
    }
    return checkOne(document, claim, settings);
  });
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
  for (const r of results) counts[r.verdict]++;
  return { ok: results.every((r) => r.verdict === "backed"), counts, results };
}

function checkOne(source, claim, { near, maxGap, minWords, dayfirst }) {
  const raw = typeof claim.quote === "string" ? claim.quote : null;
  const result = {
    claim: typeof claim.claim === "string" ? claim.claim : "",
    quote: raw,
    verdict: "no_quote",
    spans: [],
    similarity: 0,
    diff: [],
    values: (Array.isArray(claim.values) ? claim.values : []).map((v) => ({
      type: v?.type ?? null,
      value: v?.value ?? null,
      found: false,
    })),
    flags: [],
    occurrences: 0,
    reason: "",
  };
  const quote = raw === null ? null : new Document(raw);
  if (!quote || !quote.tokens.length) {
    result.reason = "The claim came with no quote, so there is nothing to check.";
    return result;
  }

  const flags = new Set();
  let fragments = split(quote);
  const whole = { start: 0, end: quote.text.length, first: 0, last: quote.tokens.length };
  const starts = occurrences(source, quote.keys);
  const exact = starts.find((s) => verbatim(source, quote, whole, s));
  let placed = null; // source token index of each fragment
  let ordered = true;
  if (exact !== undefined) {
    fragments = [whole];
    placed = [exact];
    result.occurrences = starts.length;
  } else if (fragments.length === 1) {
    if (starts.length) {
      placed = [starts.find((s) => verbatim(source, quote, fragments[0], s)) ?? starts[0]];
      result.occurrences = starts.length;
    }
  } else {
    flags.add("stitched");
    const found = fragments.map((f) => occurrences(source, quote.keys.slice(f.first, f.last)));
    if (found.every((f) => f.length)) {
      [placed, result.occurrences] = chain(source, fragments, found, maxGap);
      if (!placed) {
        ordered = false;
        placed = found.map((f) => f[0]);
      }
    }
  }

  if (fragments.some((f) => f.last - f.first < minWords)) flags.add("short_quote");

  if (placed && ordered) {
    result.similarity = 1000;
    fragments.forEach((f, k) => {
      const start = placed[k];
      if (verbatim(source, quote, f, start)) {
        const shift = source.tokens[start].start - quote.tokens[f.first].start;
        result.spans.push(source.original(f.start + shift, f.end + shift));
      } else {
        flags.add("punctuation_differs");
        result.spans.push(source.screenRange(start, start + f.last - f.first - 1));
      }
    });
    if (result.occurrences > 1) flags.add("repeated");
    const missing = checkValues(
      result,
      result.spans.map(([a, b]) => source.slice(a, b)),
      dayfirst,
      flags,
    );
    if (missing.length) {
      result.verdict = "value_missing";
      result.reason = `The quote is in the source, but it does not contain ${listed(
        missing.map((v) => String(v.value)),
      )}.`;
    } else {
      result.verdict = "backed";
      result.reason = backedReason(flags, result.occurrences);
    }
    result.flags = [...flags].sort();
    return result;
  }

  checkValues(result, [raw], dayfirst, flags);
  let alignments;
  if (placed) {
    // Every part is there, but not in this order or not close together.
    alignments = fragments.map((f, k) =>
      Array.from({ length: f.last - f.first }, (_, q) => [f.first + q, placed[k] + q]),
    );
    result.similarity = 1000;
  } else {
    [alignments, result.similarity] = nearest(source, quote, fragments);
  }

  if (result.similarity >= near && alignments.some(Boolean)) {
    result.verdict = "misquoted";
    describe(result, source, quote, fragments, alignments);
    result.reason = placed
      ? "Every part of the quote is in the source, but not in this order or not close together."
      : misquotedReason(result.diff);
  } else {
    result.verdict = "not_found";
    result.reason = "Nothing in the source reads like this quote.";
  }
  result.flags = [...flags].sort();
  return result;
}

/** The first index whose value is not below x, in a sorted list. */
function lowerBound(list, x) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Cut the quote at its ellipses, dropping parts that hold no words. */
function split(quote) {
  const { text } = quote;
  const cuts = [...text.matchAll(/\[ ?\.\.\.+ ?\]|\.\.\.+|\. \. \./g)].map((m) => [
    m.index,
    m.index + m[0].length,
  ]);
  cuts.push([text.length, 0]);
  const tokenStarts = quote.tokens.map((t) => t.start);
  const fragments = [];
  let begin = 0;
  for (const [cutStart, cutEnd] of cuts) {
    let start = begin;
    let end = cutStart;
    while (start < end && text[start] === " ") start++;
    while (end > start && text[end - 1] === " ") end--;
    const first = lowerBound(tokenStarts, start);
    const last = lowerBound(tokenStarts, end);
    if (last > first) fragments.push({ start, end, first, last });
    begin = cutEnd;
  }
  return fragments;
}

/** Whether the punctuation agrees too, once the words are known to. */
function verbatim(source, quote, fragment, start) {
  const at = source.tokens[start].start - (quote.tokens[fragment.first].start - fragment.start);
  return at >= 0 && source.text.startsWith(quote.text.slice(fragment.start, fragment.end), at);
}

/** The leftmost way to place the fragments in order, and how many starts work. */
function chain(source, fragments, found, maxGap) {
  let usable = found[found.length - 1];
  const following = [];
  for (let k = fragments.length - 2; k >= 0; k--) {
    const size = fragments[k].last - fragments[k].first;
    const links = new Map();
    for (const start of found[k]) {
      const next = usable[lowerBound(usable, start + size)];
      if (next === undefined) continue;
      const end = source.ends[source.tokens[start + size - 1].end - 1];
      if (source.starts[source.tokens[next].start] - end <= maxGap) links.set(start, next);
    }
    usable = [...links.keys()];
    following.push(links);
  }
  if (!usable.length) return [null, 0];
  const placed = [usable[0]];
  for (const links of following.reverse()) placed.push(links.get(placed[placed.length - 1]));
  return [placed, usable.length];
}

/** Align each fragment with its closest window; similarity is over all of them. */
function nearest(source, quote, fragments) {
  let total = 0;
  let distance = 0;
  const alignments = fragments.map((f) => {
    const size = f.last - f.first;
    const window = closest(source, quote.keys.slice(f.first, f.last));
    total += window ? Math.max(size, window.length) : size;
    distance += window ? window.distance : size;
    return window && window.steps.map(([q, s]) => [q === null ? null : q + f.first, s]);
  });
  return [alignments, Math.floor((1000 * (total - distance)) / total)];
}

/** Fill in the spans and the word diff of a misquoted claim. */
function describe(result, source, quote, fragments, alignments) {
  const runs = [];
  const sourceText = [];
  fragments.forEach((f, k) => {
    const steps = alignments[k];
    if (!steps) {
      const words = Array.from({ length: f.last - f.first }, (_, i) => f.first + i);
      runs.push({ op: "insert", quote: words, source: [] });
      sourceText.push("");
      return;
    }
    const mine = runsOf(quote, source, steps);
    const words = steps.map((s) => s[1]).filter((s) => s !== null);
    const span = source.screenRange(words[0], words[words.length - 1]);
    result.spans.push(span);
    const starts = mine.filter((r) => r.source.length).map((r) => source.screenStart(r.source[0]));
    let at = 0;
    for (const run of mine) {
      sourceText.push(run.source.length ? source.slice(starts[at], starts[++at] ?? span[1]) : "");
      runs.push(run);
    }
  });
  const starts = runs.filter((r) => r.quote.length).map((r) => quote.screenStart(r.quote[0]));
  starts[0] = 0;
  let at = 0;
  result.diff = runs.map((run, k) => ({
    op: run.op,
    quote: run.quote.length ? quote.slice(starts[at], starts[++at] ?? quote.length) : "",
    source: sourceText[k],
  }));
}

/** Merge alignment steps into runs of equal and of changed words. */
function runsOf(quote, source, steps) {
  const runs = [];
  for (const [q, s] of steps) {
    const same = q !== null && s !== null && quote.keys[q] === source.keys[s];
    let run = runs[runs.length - 1];
    if (!run || run.same !== same) runs.push((run = { same, quote: [], source: [] }));
    if (q !== null) run.quote.push(q);
    if (s !== null) run.source.push(s);
  }
  return runs.map((r) => ({
    op: r.same ? "equal" : !r.source.length ? "insert" : !r.quote.length ? "delete" : "replace",
    quote: r.quote,
    source: r.source,
  }));
}

function checkValues(result, passages, dayfirst, flags) {
  for (const value of result.values) {
    const [found, noYear] = findValue(passages, value.type, value.value, dayfirst);
    value.found = found;
    if (noYear) flags.add("year_not_in_quote");
  }
  return result.values.filter((v) => !v.found);
}

const listed = (items) =>
  items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;

function backedReason(flags, count) {
  let text = "The source says exactly this";
  if (flags.has("stitched")) text = "Every part of the quote is in the source, in order";
  else if (flags.has("punctuation_differs")) {
    text = "The source says these words, with different punctuation";
  }
  if (count > 1) text += `, in ${count} places`;
  if (flags.has("year_not_in_quote")) text += ", but the quote does not state the year";
  return text + ".";
}

function misquotedReason(diff) {
  for (const run of diff) {
    const [ours, theirs] = [run.source.trim(), run.quote.trim()];
    if (run.op === "replace") {
      return `Close, but the source says "${ours}" where the quote says "${theirs}".`;
    }
    if (run.op === "delete") return `Close, but the quote leaves out "${ours}".`;
    if (run.op === "insert") return `Close, but the quote adds "${theirs}".`;
  }
  return "Close, but not what the source says.";
}
