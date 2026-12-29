"""Finding declared numbers, dates and text in a passage. SPEC.md section 7."""

from __future__ import annotations

import re
from typing import Any, List, NamedTuple, Optional, Set, Tuple

from ._text import FRACTION_SLASH, Token, is_currency, normalize, tokenize

_UNITS = (
    "zero one two three four five six seven eight nine ten eleven twelve".split()
)
_SPELLED = {word: str(i) for i, word in enumerate(_UNITS)}
_TEENS = "thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_NUMBER_WORDS = frozenset(_UNITS + _TEENS + _TENS)
_MAGNITUDES = {
    "hundred": 2,
    "thousand": 3,
    "million": 6,
    "billion": 9,
    "trillion": 12,
    "mn": 6,
    "bn": 9,
    "tn": 12,
}
_SUFFIXES = {"k": 3, "m": 6, "mn": 6, "b": 9, "bn": 9, "tn": 12}
_ORDINALS = frozenset(("st", "nd", "rd", "th"))
_PARTS = frozenset(
    "half halves third thirds quarter quarters fourth fourths fifth fifths tenth tenths".split()
)
_JOINS = (" ", "-")

_NUMBER_KEY = re.compile(r"(-?)([0-9]+(?:[.,][0-9]+)*)(.*)", re.S)
_BODY = re.compile(r"([0-9]+)(?:\.([0-9]+))?")
_DECIMAL = re.compile(r"(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?")


def decimal_key(sign: str, whole: str, fraction: str, shift: int) -> str:
    """An exact, float-free form of a decimal number, e.g. 2.4 million is "24e5"."""
    digits = (whole + fraction).lstrip("0")
    exponent = shift - len(fraction)
    stripped = digits.rstrip("0")
    if not stripped:
        return "0"
    return "%s%se%d" % (sign, stripped, exponent + len(digits) - len(stripped))


class _Words:
    """The tokens of a passage, with what stands between them."""

    def __init__(self, passage: str) -> None:
        self.text = normalize(passage, mark_numerics=True).text
        self.tokens: List[Token] = tokenize(self.text)

    def key(self, i: int) -> str:
        return self.tokens[i].key if 0 <= i < len(self.tokens) else ""

    def gap(self, i: int) -> str:
        """The text between token i and token i + 1."""
        if not 0 <= i < len(self.tokens) - 1:
            return ""
        return self.text[self.tokens[i].end : self.tokens[i + 1].start]

    def joined(self, i: int) -> bool:
        return self.gap(i) in _JOINS

    def before(self, i: int) -> str:
        start = self.tokens[i].start
        return self.text[start - 1] if start else ""

    def after(self, i: int) -> str:
        return self.text[self.tokens[i].end : self.tokens[i].end + 1]


def numbers_in(passage: str) -> Set[str]:
    """Every number the passage states, as decimal keys."""
    words = _Words(passage)
    return {key for i in range(len(words.tokens)) for key in _number_at(words, i)}


def _number_at(words: _Words, i: int) -> List[str]:
    key = words.key(i)
    spelled = key in _SPELLED
    if spelled:
        if words.joined(i - 1):
            previous = words.key(i - 1)
            if previous in _TENS or previous in _MAGNITUDES:
                return []
            if (
                previous == "and"
                and words.joined(i - 2)
                and words.key(i - 2) in ("hundred", "thousand")
            ):
                return []
        if words.joined(i) and words.key(i + 1) in _PARTS:
            return []
        sign, whole, fraction, suffix = "", _SPELLED[key], "", ""
    else:
        m = _NUMBER_KEY.fullmatch(key)
        body = _BODY.fullmatch(m.group(2)) if m else None
        if not m or not body:
            return []
        if words.before(i) == FRACTION_SLASH or words.after(i) == FRACTION_SLASH:
            return []
        sign, suffix = m.group(1), m.group(3)
        whole, fraction = body.group(1), body.group(2) or ""

    shift = 0
    if suffix:
        if suffix in _ORDINALS or re.search(r"[0-9']", suffix):
            return []
        # "10m" is ten million, "10m" with a superscript 2 is an area.
        if words.after(i) != "^":
            shift = _SUFFIXES.get(suffix, 0)
        return [decimal_key(sign, whole, fraction, shift)]

    last = i
    while words.joined(last) and words.key(last + 1) in _MAGNITUDES:
        last += 1
        shift += _MAGNITUDES[words.key(last)]
    if words.joined(last):
        following = words.key(last + 1)
        if last > i and following in _NUMBER_WORDS:
            return []
        if following == "and" and words.joined(last + 1):
            if (
                spelled
                and words.key(last) in ("hundred", "thousand")
                and words.key(last + 2) in _NUMBER_WORDS
            ):
                return []
            if (
                words.key(last + 2) == "a"
                and words.joined(last + 2)
                and words.key(last + 3) in ("half", "quarter")
            ):
                return []
    return [decimal_key(sign, whole, fraction, shift)]


def number_value_key(value: Any) -> Optional[str]:
    """The decimal key of a declared number, or None when it is not one."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        m = _DECIMAL.fullmatch(repr(value))
        if not m:
            return None
        return decimal_key(m.group(1), m.group(2), m.group(3) or "", int(m.group(4) or 0))
    if isinstance(value, str):
        found = numbers_in(value)
        return next(iter(found)) if len(found) == 1 else None
    return None


_MONTHS = {}
for _i, _name in enumerate(
    "january february march april may june july august september october november december".split()
):
    _MONTHS[_name] = _i + 1
    _MONTHS[_name[:3]] = _i + 1
_MONTHS["sept"] = 9

_DAY = re.compile(r"([0-9]{1,2})(?:st|nd|rd|th)?")
_DAY_YEAR = re.compile(r"([0-9]{1,2}),([0-9]{4})")
_ISO_DAY = re.compile(r"([0-9]{2})(?:t[0-9]*)?")
_ISO_VALUE = re.compile(r"([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?")


class DateMention(NamedTuple):
    year: Optional[int]
    month: int
    day: Optional[int]


def dates_in(passage: str, dayfirst: bool = False) -> Tuple[List[DateMention], Set[int]]:
    """The dates a passage states, and every year that stands in it."""
    words = _Words(passage)
    count = len(words.tokens)
    mentions: List[DateMention] = []

    def year_at(i: int) -> Optional[int]:
        key = words.key(i)
        if re.fullmatch(r"[12][0-9]{3}", key) and not is_currency(words.before(i) or " "):
            return int(key)
        return None

    def add(year: Optional[int], month: int, day: Optional[int]) -> None:
        if 1 <= month <= 12 and (day is None or 1 <= day <= 31):
            mentions.append(DateMention(year, month, day))

    def year_after(i: int, gaps: Tuple[str, ...]) -> Optional[int]:
        return year_at(i + 1) if words.gap(i) in gaps else None

    for i in range(count):
        key = words.key(i)
        month = _MONTHS.get(key)
        if month:
            if words.gap(i) in (" ", ". "):
                day = _DAY.fullmatch(words.key(i + 1))
                both = _DAY_YEAR.fullmatch(words.key(i + 1))
                if day:
                    add(year_after(i + 1, (" ", ", ")), month, int(day.group(1)))
                elif both:
                    add(int(both.group(2)), month, int(both.group(1)))
            year = year_after(i, (" ", ". ", ", ", "., "))
            if year is not None:
                add(year, month, None)
            continue
        day = _DAY.fullmatch(key)
        if day:
            j = i + 1
            if words.gap(i) == " " and words.key(j) == "of" and words.gap(j) == " ":
                j += 1
            if words.gap(j - 1) == " " and words.key(j) in _MONTHS:
                year = year_after(j, (" ", ", ", ". ", "., "))
                add(year, _MONTHS[words.key(j)], int(day.group(1)))
        if (
            re.fullmatch(r"[0-9]{1,2}", key)
            and re.fullmatch(r"[0-9]{1,2}", words.key(i + 1))
            and words.gap(i) == words.gap(i + 1) == "/"
        ):
            year = year_at(i + 2)
            if year is not None:
                first, second = int(key), int(words.key(i + 1))
                if dayfirst:
                    first, second = second, first
                add(year, first, second)
        if (
            re.fullmatch(r"[0-9]{4}", key)
            and re.fullmatch(r"[0-9]{2}", words.key(i + 1))
            and words.gap(i) == words.gap(i + 1) == "-"
        ):
            iso = _ISO_DAY.fullmatch(words.key(i + 2))
            year = year_at(i)
            if iso and year is not None:
                add(year, int(words.key(i + 1)), int(iso.group(1)))
    years = {y for y in (year_at(i) for i in range(count)) if y is not None}
    years.update(m.year for m in mentions if m.year is not None)
    return mentions, years


def _find_date(passages: List[str], value: Any, dayfirst: bool) -> Tuple[bool, bool]:
    m = _ISO_VALUE.fullmatch(value) if isinstance(value, str) else None
    if not m:
        return False, False
    year = int(m.group(1))
    month = int(m.group(2)) if m.group(2) else None
    day = int(m.group(3)) if m.group(3) else None
    mentions: List[DateMention] = []
    years: Set[int] = set()
    for passage in passages:
        found, stated = dates_in(passage, dayfirst)
        mentions.extend(found)
        years |= stated
    if month is None:
        return year in years, False
    if day is None:
        return any(d.year == year and d.month == month for d in mentions), False
    same_day = [d for d in mentions if d.month == month and d.day == day]
    if any(d.year == year for d in same_day):
        return True, False
    if any(d.year is None for d in same_day):
        return True, year not in years
    return False, False


def _find_text(passages: List[str], value: Any) -> bool:
    if not isinstance(value, str):
        return False
    wanted = [t.key for t in tokenize(normalize(value).text)]
    if not wanted:
        return False
    for passage in passages:
        keys = [t.key for t in tokenize(normalize(passage).text)]
        for i in range(len(keys) - len(wanted) + 1):
            if keys[i : i + len(wanted)] == wanted:
                return True
    return False


def find_value(passages: List[str], kind: Any, value: Any, dayfirst: bool) -> Tuple[bool, bool]:
    """Whether the value is in one of the passages, and whether its year is missing."""
    if kind == "number":
        key = number_value_key(value)
        return key is not None and any(key in numbers_in(p) for p in passages), False
    if kind == "date":
        return _find_date(passages, value, dayfirst)
    if kind == "text":
        return _find_text(passages, value), False
    return False, False
