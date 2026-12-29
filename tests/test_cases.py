"""The shared conformance suite. js/test/cases.test.js runs the same file."""

import json
from pathlib import Path

import pytest

from receipts import check

CASES = json.loads((Path(__file__).parent.parent / "spec" / "cases.json").read_text("utf-8"))


def test_there_are_enough_cases():
    assert len(CASES) >= 70
    assert len({c["name"] for c in CASES}) == len(CASES)
    assert all(c["why"] for c in CASES)


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_case(case):
    result = check(case["source"], [case["claim"]], **case.get("options", {}))[0].to_dict()
    result["found"] = [v["found"] for v in result["values"]]
    assert {key: result[key] for key in case["expect"]} == case["expect"]
    assert result["reason"]


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_diff_rebuilds_both_sides(case):
    r = check(case["source"], [case["claim"]], **case.get("options", {}))[0]
    if r.diff:
        assert "".join(d["quote"] for d in r.diff) == r.quote
        passages = "".join(case["source"][a:b] for a, b in r.spans)
        assert "".join(d["source"] for d in r.diff) == passages
