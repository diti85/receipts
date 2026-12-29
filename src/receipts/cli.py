"""Command line: receipts check SOURCE.txt CLAIMS.json"""

from __future__ import annotations

import argparse
import json
import sys
import textwrap
from typing import Any, List, Optional

from . import __version__
from ._check import VERDICTS, Report, check


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        prog="receipts", description="Keep an AI's claim only if the source says it."
    )
    parser.add_argument("--version", action="version", version="receipts " + __version__)
    commands = parser.add_subparsers(dest="command", required=True)
    cmd = commands.add_parser(
        "check",
        help="check a file of claims against a source document",
        description="Exit code 0: every claim is backed. 1: at least one is not. 2: bad input.",
    )
    cmd.add_argument("source", help="the document, as a UTF-8 text file")
    cmd.add_argument("claims", help='a JSON list of claims, or an object with a "claims" list')
    cmd.add_argument("--json", action="store_true", help="print the full report as JSON")
    cmd.add_argument("--near", type=int, default=750, help="misquoted threshold in permille")
    cmd.add_argument("--max-gap", type=int, default=600, help="characters between stitched parts")
    cmd.add_argument("--min-words", type=int, default=3, help="shorter quotes are flagged")
    cmd.add_argument("--dayfirst", action="store_true", help="read 3/12/2026 as 3 December")
    args = parser.parse_args(argv)

    try:
        # newline="" keeps the file's own line endings, so offsets match the file.
        with open(args.source, encoding="utf-8", newline="") as f:
            source = f.read()
        with open(args.claims, encoding="utf-8") as f:
            claims: Any = json.load(f)
        if isinstance(claims, dict):
            claims = claims.get("claims")
        if not isinstance(claims, list):
            raise ValueError("%s: expected a JSON list of claims" % args.claims)
        report = check(
            source,
            claims,
            near=args.near,
            max_gap=args.max_gap,
            min_words=args.min_words,
            dayfirst=args.dayfirst,
        )
    except (OSError, ValueError, TypeError) as error:
        print("receipts: %s" % error, file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(report.to_dict(), indent=2, ensure_ascii=False))
    else:
        print(render(report))
    return 0 if report.ok else 1


def render(report: Report) -> str:
    lines = []
    for r in report:
        label = r.verdict.replace("_", " ").upper()
        lines += _wrapped(label.ljust(15), r.claim or "(no claim text)")
        lines += _wrapped(" " * 15, r.reason)
        if r.flags:
            lines += _wrapped(" " * 15, "flags: " + ", ".join(r.flags))
        lines.append("")
    for verdict in VERDICTS:
        count = report.counts[verdict]
        if count:
            lines.append("%s %s %d" % (verdict.replace("_", " "), "." * (22 - len(verdict)), count))
    lines.append("%s %s %d" % ("claims", "." * 16, len(report)))
    return "\n".join(lines)


def _wrapped(prefix: str, text: str) -> List[str]:
    return textwrap.wrap(
        " ".join(text.split()),
        width=88,
        initial_indent=prefix,
        subsequent_indent=" " * len(prefix),
    )
