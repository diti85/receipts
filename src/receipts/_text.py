"""Normalization with an offset map, and the word tokenizer. SPEC.md sections 2 and 3."""

from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, NamedTuple, Tuple

FRACTION_SLASH = "\u2044"

_APOSTROPHES = "\u0060\u00b4\u02b9\u02bb\u02bc\u2018\u2019\u201a\u201b\u2032\u2035\u2039\u203a"
_QUOTES = "\u00ab\u00bb\u02ba\u201c\u201d\u201e\u201f\u2033\u2036\u301d\u301e\u301f"
_DASHES = "\u02d7\u058a\u05be\u2010\u2011\u2012\u2013\u2014\u2015\u2043\u2212\u2e3a\u2e3b"
_SPACES = (
    "\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f \x85\xa0\u1680"
    "\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
    "\u2028\u2029\u202f\u205f\u3000"
)

_MAP: Dict[str, str] = {}
_MAP.update((c, "'") for c in _APOSTROPHES)
_MAP.update((c, '"') for c in _QUOTES)
_MAP.update((c, "-") for c in _DASHES)
_MAP.update((c, " ") for c in _SPACES)
_MAP["\u03c2"] = "\u03c3"  # final sigma, so that per-character lowercasing is consistent

_REMOVED = frozenset(
    chr(c)
    for lo, hi in (
        (0x00AD, 0x00AD),
        (0x034F, 0x034F),
        (0x180E, 0x180E),
        (0x200B, 0x200F),
        (0x202A, 0x202E),
        (0x2060, 0x2064),
        (0x2066, 0x2069),
        (0xFE00, 0xFE0F),
        (0xFEFF, 0xFEFF),
    )
    for c in range(lo, hi + 1)
)

# Printable ASCII except the backtick, which is mapped to an apostrophe.
_ASCII_RUN = re.compile(r"[!-_a-~]+")


def _continues(ch: str) -> bool:
    """True when ch attaches to the character before it."""
    return (
        unicodedata.category(ch)[0] == "M"
        or "\u1160" <= ch <= "\u11ff"
        or ch == "\uff9e"
        or ch == "\uff9f"
    )


class Normalized(NamedTuple):
    text: str
    starts: List[int]  # original start offset of each normalized character
    ends: List[int]  # original end offset of each normalized character


def normalize(source: str, mark_numerics: bool = False) -> Normalized:
    """Normalize for comparison, keeping where every character came from.

    With mark_numerics, superscripts and vulgar fractions become the markers
    "^" and U+2044 instead of plain digits, so that a footnote mark is never
    read as part of a number. Only the value parsers use that form.
    """
    out: List[str] = []
    starts: List[int] = []
    ends: List[int] = []
    n = len(source)
    i = 0
    last_space = False
    while i < n:
        run = _ASCII_RUN.match(source, i)
        if run:
            j = run.end()
            if j < n and source[j] > "\x7f":
                j -= 1  # the next character may attach to the last one
            if j > i:
                out.append(source[i:j].lower())
                starts.extend(range(i, j))
                ends.extend(range(i + 1, j + 1))
                last_space = False
                i = j
                continue
        ch = source[i]
        if ch in _REMOVED:
            i += 1
            continue
        chunk = [ch]
        start, end = i, i + 1
        i += 1
        while i < n:
            nxt = source[i]
            if nxt in _REMOVED:
                i += 1
            elif nxt > "\x7f" and _continues(nxt):
                chunk.append(nxt)
                i += 1
                end = i
            else:
                break
        composed = unicodedata.normalize("NFKC", "".join(_MAP.get(c, c) for c in chunk))
        if mark_numerics and unicodedata.category(ch) == "No":
            marker = FRACTION_SLASH if FRACTION_SLASH in composed else "^"
            composed = marker * len(composed)
        for c in composed:
            for low in _MAP.get(c, c).lower():
                low = _MAP.get(low, low)
                if low == " ":
                    if last_space:
                        ends[-1] = end
                        continue
                    last_space = True
                else:
                    last_space = False
                out.append(low)
                starts.append(start)
                ends.append(end)
    text = "".join(out)
    if text.endswith(" "):
        text = text[:-1]
        starts.pop()
        ends.pop()
    if text.startswith(" "):
        text = text[1:]
        del starts[0], ends[0]
    return Normalized(text, starts, ends)


class Token(NamedTuple):
    start: int  # offsets in the normalized text
    end: int
    key: str  # what is compared


class _Shape(Dict[int, str]):
    """Maps a character to its class: a word character, 0 digit, else itself or a space."""

    def __missing__(self, code: int) -> str:
        ch = chr(code)
        if "0" <= ch <= "9":
            cls = "0"
        elif ch in ".,'":
            cls = ch
        elif is_word_char(ch):
            cls = "a"
        else:
            cls = " "
        self[code] = cls
        return cls


def is_word_char(ch: str) -> bool:
    return unicodedata.category(ch)[0] in "LNM"


def is_currency(ch: str) -> bool:
    return ch <= "\uffff" and unicodedata.category(ch) == "Sc"


_SHAPE = _Shape()
_TOKEN = re.compile(r"0+(?:[.,]0+)*[a0]*(?:'[a0]+)*|[a0]+(?:'[a0]+)*")
_GROUPED = re.compile(r"([0-9]{1,3}(?:,[0-9]{3})+)(?![0-9,])")
_PLAIN_INT = re.compile(r"[0-9]+(?![0-9.,])")


def _opens_number(text: str, i: int) -> bool:
    """True when a sign or a leading point at i can belong to the number after it."""
    if i == 0:
        return True
    ch = text[i - 1]
    return ch in " ([{\"'" or is_currency(ch)


def tokenize(text: str) -> List[Token]:
    """Split normalized text into words. A number such as 2.4 or 1,200 is one word."""
    tokens: List[Token] = []
    for m in _TOKEN.finditer(text.translate(_SHAPE)):
        start, end = m.span()
        key = text[start:end]
        if "0" <= key[0] <= "9":
            grouped = _GROUPED.match(key)
            if grouped:
                key = grouped.group(1).replace(",", "") + key[grouped.end() :]
            if start and text[start - 1] == "." and _PLAIN_INT.match(key):
                if _opens_number(text, start - 1) or (
                    start > 1 and text[start - 2] == "-" and _opens_number(text, start - 2)
                ):
                    start -= 1
                    key = "0." + key
            if start and text[start - 1] == "-" and _opens_number(text, start - 1):
                start -= 1
                key = "-" + key
            elif (
                start > 1
                and text[start - 2] == "-"
                and is_currency(text[start - 1])
                and _opens_number(text, start - 2)
            ):
                start -= 2
                key = "-" + key
        tokens.append(Token(start, end, key))
    return tokens


def lead(text: str, token: Token) -> int:
    """Where the token starts on screen: with its currency sign or opening mark."""
    i = token.start
    while i and (text[i - 1] in "([{\"'#" or is_currency(text[i - 1])):
        i -= 1
    return i


def tail(text: str, token: Token) -> int:
    """Where the token ends on screen: with its percent sign."""
    return token.end + 1 if text[token.end : token.end + 1] == "%" else token.end


class Document:
    """A text with everything the checker needs, computed once."""

    def __init__(self, raw: str) -> None:
        self.raw = raw
        self.text, self.starts, self.ends = normalize(raw)
        self.tokens = tokenize(self.text)
        self.keys = [t.key for t in self.tokens]
        self.where: Dict[str, List[int]] = {}
        for i, key in enumerate(self.keys):
            self.where.setdefault(key, []).append(i)

    def original(self, start: int, end: int) -> Tuple[int, int]:
        """Turn a normalized range into the original one."""
        return self.starts[start], self.ends[end - 1]

    def screen_range(self, first: int, last: int) -> Tuple[int, int]:
        """The original range of tokens first..last, inclusive."""
        return self.original(
            lead(self.text, self.tokens[first]), tail(self.text, self.tokens[last])
        )

    def screen_start(self, index: int) -> int:
        return self.starts[lead(self.text, self.tokens[index])]
