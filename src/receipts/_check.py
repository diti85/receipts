"""The checker itself. SPEC.md sections 4 to 9."""

from __future__ import annotations

import re
from bisect import bisect_left
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, Iterator, List, Mapping, NamedTuple, Optional, Tuple

from ._match import Step, closest, occurrences
from ._text import Document
from ._values import find_value

VERDICTS = ("backed", "value_missing", "misquoted", "not_found", "no_quote")

_ELLIPSIS = re.compile(r"\[ ?\.\.\.+ ?\]|\.\.\.+|\. \. \.")


@dataclass
class Result:
    """What the checker found for one claim."""

    claim: str
    quote: Optional[str]
    verdict: str
    spans: List[Tuple[int, int]] = field(default_factory=list)
    similarity: int = 0
    diff: List[Dict[str, str]] = field(default_factory=list)
    values: List[Dict[str, Any]] = field(default_factory=list)
    flags: List[str] = field(default_factory=list)
    occurrences: int = 0
    reason: str = ""
    input: Mapping[str, Any] = field(default_factory=dict, repr=False)

    @property
    def ok(self) -> bool:
        return self.verdict == "backed"

    def to_dict(self) -> Dict[str, Any]:
        """The wire form described in SPEC.md, ready for json.dumps."""
        return {
            "claim": self.claim,
            "quote": self.quote,
            "verdict": self.verdict,
            "spans": [list(span) for span in self.spans],
            "similarity": self.similarity,
            "diff": self.diff,
            "values": self.values,
            "flags": self.flags,
            "occurrences": self.occurrences,
            "reason": self.reason,
        }


@dataclass
class Report:
    """The results for every claim, in the order the claims were given."""

    results: List[Result]

    @property
    def ok(self) -> bool:
        """True when every claim is backed."""
        return all(r.ok for r in self.results)

    @property
    def counts(self) -> Dict[str, int]:
        counts = {verdict: 0 for verdict in VERDICTS}
        for r in self.results:
            counts[r.verdict] += 1
        return counts

    def kept(self) -> List[Mapping[str, Any]]:
        """The claims that are backed, exactly as they were passed in."""
        return [r.input for r in self.results if r.ok]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "ok": self.ok,
            "counts": self.counts,
            "results": [r.to_dict() for r in self.results],
        }

    def __iter__(self) -> Iterator[Result]:
        return iter(self.results)

    def __len__(self) -> int:
        return len(self.results)

    def __getitem__(self, index: int) -> Result:
        return self.results[index]


class _Fragment(NamedTuple):
    start: int  # range in the normalized quote
    end: int
    first: int  # range of quote tokens, end exclusive
    last: int


class _Run(NamedTuple):
    op: str
    quote: List[int]
    source: List[int]


def check(
    source: str,
    claims: Iterable[Mapping[str, Any]],
    *,
    near: int = 750,
    max_gap: int = 600,
    min_words: int = 3,
    dayfirst: bool = False,
) -> Report:
    """Check every claim's quote, and the values it declares, against the source.

    near       similarity, in permille, from which a passage counts as misquoted
    max_gap    most characters allowed between two parts of a stitched quote
    min_words  quotes shorter than this are flagged short_quote
    dayfirst   read 3/12/2026 as 3 December instead of March 12
    """
    if not isinstance(source, str):
        raise TypeError("source must be a string")
    if isinstance(claims, (str, bytes, Mapping)):
        raise TypeError("claims must be a list of claims")
    document = Document(source)
    results = []
    for claim in claims:
        if not isinstance(claim, Mapping):
            raise TypeError('each claim must be an object such as {"claim": ..., "quote": ...}')
        results.append(_check_one(document, claim, near, max_gap, min_words, dayfirst))
    return Report(results)


def _check_one(
    source: Document,
    claim: Mapping[str, Any],
    near: int,
    max_gap: int,
    min_words: int,
    dayfirst: bool,
) -> Result:
    text = claim.get("claim")
    raw = claim.get("quote")
    declared = claim.get("values")
    if not isinstance(declared, (list, tuple)):
        declared = []
    declared = [v if isinstance(v, Mapping) else {} for v in declared]
    result = Result(
        claim=text if isinstance(text, str) else "",
        quote=raw if isinstance(raw, str) else None,
        verdict="no_quote",
        values=[{"type": v.get("type"), "value": v.get("value"), "found": False} for v in declared],
        input=claim,
    )
    quote = Document(raw) if isinstance(raw, str) else None
    if quote is None or not quote.tokens:
        result.reason = "The claim came with no quote, so there is nothing to check."
        return result

    flags = set()
    fragments = _split(quote)
    whole = _Fragment(0, len(quote.text), 0, len(quote.tokens))
    starts = occurrences(source, quote.keys)
    exact = next((s for s in starts if _verbatim(source, quote, whole, s)), None)
    placed: Optional[List[int]] = None  # source token index of each fragment
    ordered = True
    if exact is not None:
        fragments, placed = [whole], [exact]
        result.occurrences = len(starts)
    elif len(fragments) == 1:
        if starts:
            only = fragments[0]
            placed = [next((s for s in starts if _verbatim(source, quote, only, s)), starts[0])]
            result.occurrences = len(starts)
    else:
        flags.add("stitched")
        found = [occurrences(source, quote.keys[f.first : f.last]) for f in fragments]
        if all(found):
            placed, result.occurrences = _chain(source, fragments, found, max_gap)
            if placed is None:
                ordered = False
                placed = [f[0] for f in found]

    if min(f.last - f.first for f in fragments) < min_words:
        flags.add("short_quote")

    if placed is not None and ordered:
        result.similarity = 1000
        for fragment, start in zip(fragments, placed):
            if _verbatim(source, quote, fragment, start):
                shift = source.tokens[start].start - quote.tokens[fragment.first].start
                span = source.original(fragment.start + shift, fragment.end + shift)
            else:
                flags.add("punctuation_differs")
                span = source.screen_range(start, start + fragment.last - fragment.first - 1)
            result.spans.append(span)
        if result.occurrences > 1:
            flags.add("repeated")
        missing = _check_values(
            result, [source.raw[a:b] for a, b in result.spans], dayfirst, flags
        )
        if missing:
            result.verdict = "value_missing"
            result.reason = "The quote is in the source, but it does not contain %s." % _listed(
                [str(v["value"]) for v in missing]
            )
        else:
            result.verdict = "backed"
            result.reason = _backed_reason(flags, result.occurrences)
        result.flags = sorted(flags)
        return result

    _check_values(result, [raw], dayfirst, flags)
    if placed is not None:
        # Every part is there, but not in this order or not close together.
        alignments: List[Optional[List[Step]]] = [
            [(q, s + q - f.first) for q in range(f.first, f.last)]
            for f, s in zip(fragments, placed)
        ]
        result.similarity = 1000
    else:
        alignments, result.similarity = _nearest(source, quote, fragments)

    if result.similarity >= near and any(alignments):
        result.verdict = "misquoted"
        _describe(result, source, quote, fragments, alignments)
        if placed is not None:
            result.reason = (
                "Every part of the quote is in the source, "
                "but not in this order or not close together."
            )
        else:
            result.reason = _misquoted_reason(result.diff)
    else:
        result.verdict = "not_found"
        result.reason = "Nothing in the source reads like this quote."
    result.flags = sorted(flags)
    return result


def _split(quote: Document) -> List[_Fragment]:
    """Cut the quote at its ellipses, dropping parts that hold no words."""
    fragments = []
    cuts = [m.span() for m in _ELLIPSIS.finditer(quote.text)] + [(len(quote.text), 0)]
    token_starts = [t.start for t in quote.tokens]
    begin = 0
    for cut_start, cut_end in cuts:
        start, end = begin, cut_start
        while start < end and quote.text[start] == " ":
            start += 1
        while end > start and quote.text[end - 1] == " ":
            end -= 1
        first, last = bisect_left(token_starts, start), bisect_left(token_starts, end)
        if last > first:
            fragments.append(_Fragment(start, end, first, last))
        begin = cut_end
    return fragments


def _verbatim(source: Document, quote: Document, fragment: _Fragment, start: int) -> bool:
    """Whether the punctuation agrees too, once the words are known to."""
    at = source.tokens[start].start - (quote.tokens[fragment.first].start - fragment.start)
    return at >= 0 and source.text.startswith(quote.text[fragment.start : fragment.end], at)


def _chain(
    source: Document, fragments: List[_Fragment], found: List[List[int]], max_gap: int
) -> Tuple[Optional[List[int]], int]:
    """The leftmost way to place the fragments in order, and how many starts work."""
    usable = found[-1]
    following: List[Dict[int, int]] = []
    for k in range(len(fragments) - 2, -1, -1):
        size = fragments[k].last - fragments[k].first
        links: Dict[int, int] = {}
        for start in found[k]:
            at = bisect_left(usable, start + size)
            if at < len(usable):
                end = source.ends[source.tokens[start + size - 1].end - 1]
                if source.starts[source.tokens[usable[at]].start] - end <= max_gap:
                    links[start] = usable[at]
        usable = [s for s in found[k] if s in links]
        following.append(links)
    if not usable:
        return None, 0
    placed = [usable[0]]
    for links in reversed(following):
        placed.append(links[placed[-1]])
    return placed, len(usable)


def _nearest(
    source: Document, quote: Document, fragments: List[_Fragment]
) -> Tuple[List[Optional[List[Step]]], int]:
    """Align each fragment with its closest window; similarity is over all of them."""
    alignments: List[Optional[List[Step]]] = []
    total = distance = 0
    for f in fragments:
        size = f.last - f.first
        window = closest(source, quote.keys[f.first : f.last])
        if window is None:
            alignments.append(None)
            total += size
            distance += size
        else:
            alignments.append(
                [(None if q is None else q + f.first, s) for q, s in window.steps]
            )
            total += max(size, window.length)
            distance += window.distance
    return alignments, 1000 * (total - distance) // total


def _describe(
    result: Result,
    source: Document,
    quote: Document,
    fragments: List[_Fragment],
    alignments: List[Optional[List[Step]]],
) -> None:
    """Fill in the spans and the word diff of a misquoted claim."""
    runs: List[_Run] = []
    source_text: List[str] = []
    for f, steps in zip(fragments, alignments):
        if steps is None:
            runs.append(_Run("insert", list(range(f.first, f.last)), []))
            source_text.append("")
            continue
        mine = _runs(quote, source, steps)
        words = [s for _, s in steps if s is not None]
        start, end = source.screen_range(words[0], words[-1])
        result.spans.append((start, end))
        starts = [source.screen_start(r.source[0]) for r in mine if r.source]
        ends = starts[1:] + [end]
        pieces = iter([source.raw[a:b] for a, b in zip(starts, ends)])
        source_text.extend(next(pieces) if r.source else "" for r in mine)
        runs.extend(mine)
    starts = [quote.screen_start(r.quote[0]) for r in runs if r.quote]
    starts[0] = 0
    ends = starts[1:] + [len(quote.raw)]
    pieces = iter([quote.raw[a:b] for a, b in zip(starts, ends)])
    for run, text in zip(runs, source_text):
        result.diff.append(
            {"op": run.op, "quote": next(pieces) if run.quote else "", "source": text}
        )


def _runs(quote: Document, source: Document, steps: List[Step]) -> List[_Run]:
    """Merge alignment steps into runs of equal and of changed words."""
    grouped: List[Tuple[bool, List[int], List[int]]] = []
    for q, s in steps:
        same = q is not None and s is not None and quote.keys[q] == source.keys[s]
        if not grouped or grouped[-1][0] != same:
            grouped.append((same, [], []))
        if q is not None:
            grouped[-1][1].append(q)
        if s is not None:
            grouped[-1][2].append(s)
    return [
        _Run(
            "equal" if same else "insert" if not s else "delete" if not q else "replace", q, s
        )
        for same, q, s in grouped
    ]


def _check_values(
    result: Result, passages: List[str], dayfirst: bool, flags: set
) -> List[Dict[str, Any]]:
    for value in result.values:
        value["found"], no_year = find_value(passages, value["type"], value["value"], dayfirst)
        if no_year:
            flags.add("year_not_in_quote")
    return [v for v in result.values if not v["found"]]


def _listed(items: List[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " or " + items[-1]


def _backed_reason(flags: set, count: int) -> str:
    if "stitched" in flags:
        text = "Every part of the quote is in the source, in order"
    elif "punctuation_differs" in flags:
        text = "The source says these words, with different punctuation"
    else:
        text = "The source says exactly this"
    if count > 1:
        text += ", in %d places" % count
    if "year_not_in_quote" in flags:
        text += ", but the quote does not state the year"
    return text + "."


def _misquoted_reason(diff: List[Dict[str, str]]) -> str:
    for run in diff:
        ours, theirs = run["source"].strip(), run["quote"].strip()
        if run["op"] == "replace":
            return 'Close, but the source says "%s" where the quote says "%s".' % (ours, theirs)
        if run["op"] == "delete":
            return 'Close, but the quote leaves out "%s".' % ours
        if run["op"] == "insert":
            return 'Close, but the quote adds "%s".' % theirs
    return "Close, but not what the source says."
