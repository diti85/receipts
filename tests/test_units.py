import random

import pytest

from receipts import check
from receipts._match import closest, end_distances
from receipts._text import Document, normalize, tokenize
from receipts._values import dates_in, numbers_in


def keys(text):
    return [t.key for t in tokenize(normalize(text).text)]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("$2.4 million", ["2.4", "million"]),
        ("1,200 units", ["1200", "units"]),
        ("It didn\u2019t, did it?", ["it", "didn't", "did", "it"]),
        ("a well-known 12th item", ["a", "well", "known", "12th", "item"]),
        ("-5 and 10-20", ["-5", "and", "10", "20"]),
        ("-$5, -.5 and .5", ["-5", "-0.5", "and", "0.5"]),
        ("the end.5 people", ["the", "end", "5", "people"]),
        ("3,4 and 1.2.3", ["3,4", "and", "1.2.3"]),
        ("... - !", []),
    ],
)
def test_tokens(text, expected):
    assert keys(text) == expected


def test_offset_map():
    n = normalize("A \u00a0\u201c\ufb01\u201d e\u0301\u00ad!")
    assert n.text == 'a "fi" \u00e9!'
    assert list(zip(n.text, n.starts, n.ends)) == [
        ("a", 0, 1),
        (" ", 1, 3),
        ('"', 3, 4),
        ("f", 4, 5),
        ("i", 4, 5),
        ('"', 5, 6),
        (" ", 6, 7),
        ("\u00e9", 7, 9),
        ("!", 10, 11),
    ]


def test_offset_map_is_trimmed_at_both_ends():
    n = normalize("  a  ")
    assert (n.text, n.starts, n.ends) == ("a", [2], [3])


@pytest.mark.parametrize(
    "text, expected",
    [
        ("$2.4 million", {"24e5"}),
        ("$2.4M or 3k", {"24e5", "3e3"}),
        ("1,200.50", {"12005e-1"}),
        ("three hundred thousand", {"3e5"}),
        ("twelve", {"12e0"}),
        ("twenty-five", set()),
        ("one hundred and five", set()),
        ("two thirds", set()),
        ("two and a half", set()),
        ("the 5th, 1.2.3 and 3,4", set()),
        ("10 m\u00b2 and 10m\u00b2", {"1e1"}),
        ("\u00bd and 2\u00bd", set()),
        ("zero", {"0"}),
    ],
)
def test_numbers(text, expected):
    assert numbers_in(text) == expected


@pytest.mark.parametrize(
    "text, expected",
    [
        ("March 12, 2026", (2026, 3, 12)),
        ("12 March 2026", (2026, 3, 12)),
        ("the 12th of March", (None, 3, 12)),
        ("Mar. 12", (None, 3, 12)),
        ("Sept 3rd", (None, 9, 3)),
        ("March 12,2026", (2026, 3, 12)),
        ("3/12/2026", (2026, 3, 12)),
        ("2026-03-12", (2026, 3, 12)),
        ("May 2026", (2026, 5, None)),
    ],
)
def test_dates(text, expected):
    assert expected in dates_in(text)[0]


@pytest.mark.parametrize("text", ["25/12/2026", "March 40", "3/12", "12.03.2026", "maybe 12"])
def test_not_dates(text):
    assert dates_in(text)[0] == []


def test_closest_matches_the_plain_table():
    """The two shortcuts (bit-parallel row, partial table) change nothing."""
    rng = random.Random(7)
    for _ in range(600):
        letters = "abcd"[: rng.randint(2, 4)]
        source = [rng.choice(letters) for _ in range(rng.randint(1, 30))]
        quote = [rng.choice(letters + "z") for _ in range(rng.randint(1, 9))]
        m, n = len(quote), len(source)
        t = [[0] * (n + 1)] + [[i] + [0] * n for i in range(1, m + 1)]
        for i in range(1, m + 1):
            for j in range(1, n + 1):
                t[i][j] = min(
                    t[i - 1][j - 1] + (quote[i - 1] != source[j - 1]),
                    t[i - 1][j] + 1,
                    t[i][j - 1] + 1,
                )
        assert end_distances(source, quote) == t[m][1:]
        best = min(t[m][1:])
        found = closest(Document(" ".join(source)), quote)
        if best >= m:
            assert found is None
            continue
        j = t[m].index(best, 1)
        while j < n and t[m][j + 1] == best:
            j += 1
        steps, i = [], m
        while i:
            if j and t[i][j] == t[i - 1][j - 1] + (quote[i - 1] != source[j - 1]):
                i, j = i - 1, j - 1
                steps.append((i, j))
            elif t[i][j] == t[i - 1][j] + 1:
                i -= 1
                steps.append((i, None))
            else:
                j -= 1
                steps.append((None, j))
        assert found.distance == best
        assert found.steps == steps[::-1]


def test_report():
    claims = [{"claim": "a", "quote": "the lid may crack"}, {"claim": "b"}]
    report = check("We found the lid may crack.", claims)
    assert not report.ok
    assert report.kept() == [claims[0]]
    assert report.counts == {
        "backed": 1,
        "value_missing": 0,
        "misquoted": 0,
        "not_found": 0,
        "no_quote": 1,
    }
    assert [r.verdict for r in report] == ["backed", "no_quote"]
    assert len(report) == 2
    assert check("anything", []).ok


def test_bad_input():
    with pytest.raises(TypeError):
        check(None, [])
    with pytest.raises(TypeError):
        check("a", {"claim": "a"})
    with pytest.raises(TypeError):
        check("a", ["a"])
