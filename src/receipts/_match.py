"""Finding a quote's words in the source, exactly or nearly. SPEC.md sections 4 and 6."""

from __future__ import annotations

from typing import Dict, List, NamedTuple, Optional, Sequence, Tuple

from ._text import Document

# One step of an alignment: (quote token index or None, source token index or None).
Step = Tuple[Optional[int], Optional[int]]


def occurrences(source: Document, keys: Sequence[str]) -> List[int]:
    """Every source token index at which the given words start, in order."""
    wanted = list(keys)
    size = len(wanted)
    return [i for i in source.where.get(wanted[0], ()) if source.keys[i : i + size] == wanted]


class Window(NamedTuple):
    distance: int
    steps: List[Step]

    @property
    def length(self) -> int:
        return sum(1 for _, s in self.steps if s is not None)


def end_distances(source_keys: Sequence[str], quote_keys: Sequence[str]) -> List[int]:
    """Row m of Sellers' table: the least distance of a window ending at each token.

    Computed with Myers' bit-parallel recurrence, one big integer per column,
    which gives the same numbers as filling the table cell by cell.
    """
    m = len(quote_keys)
    mask = (1 << m) - 1
    top = 1 << (m - 1)
    peq: Dict[str, int] = {}
    for i, key in enumerate(quote_keys):
        peq[key] = peq.get(key, 0) | (1 << i)
    get = peq.get
    pv, mv, score = mask, 0, m
    out: List[int] = []
    append = out.append
    for key in source_keys:
        eq = get(key, 0)
        xv = eq | mv
        xh = (((eq & pv) + pv) ^ pv) | eq
        ph = mv | (~(xh | pv) & mask)
        mh = pv & xh
        if ph & top:
            score += 1
        elif mh & top:
            score -= 1
        ph = (ph << 1) & mask
        mh = (mh << 1) & mask
        pv = mh | (~(xv | ph) & mask)
        mv = ph & xv
        append(score)
    return out


def closest(source: Document, quote_keys: Sequence[str]) -> Optional[Window]:
    """The source window nearest to the quote, or None when they share no word."""
    m = len(quote_keys)
    row = end_distances(source.keys, quote_keys)
    if not row:
        return None
    best = min(row)
    if best >= m:
        return None
    end = row.index(best)
    while end + 1 < len(row) and row[end + 1] == best:
        end += 1

    # An alignment of cost `best` spans at most m + best source tokens, so the
    # table is only needed that far back.
    base = max(0, end + 1 - (m + best))
    window = source.keys[base : end + 1]
    width = len(window)
    table: List[List[int]] = [[0] * (width + 1)]
    for i in range(1, m + 1):
        above = table[-1]
        key = quote_keys[i - 1]
        left = i
        line = [i]
        append = line.append
        for j in range(1, width + 1):
            cost = above[j - 1] + (window[j - 1] != key)
            if above[j] < cost:
                cost = above[j] + 1
            if left < cost:
                cost = left + 1
            append(cost)
            left = cost
        table.append(line)

    steps: List[Step] = []
    i, j = m, width
    while i:
        here = table[i][j]
        if j and here == table[i - 1][j - 1] + (window[j - 1] != quote_keys[i - 1]):
            i -= 1
            j -= 1
            steps.append((i, base + j))
        elif here == table[i - 1][j] + 1:
            i -= 1
            steps.append((i, None))
        else:
            j -= 1
            steps.append((None, base + j))
    steps.reverse()
    return Window(best, steps)
