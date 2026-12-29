"""Checks on the repository itself."""

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent


def test_site_has_the_current_checker():
    """When this fails, run scripts/sync-site.sh."""
    assert (ROOT / "site" / "receipts.js").read_bytes() == (ROOT / "js" / "receipts.js").read_bytes()


def test_site_loads_nothing_from_elsewhere():
    for path in (ROOT / "site").iterdir():
        if path.suffix in (".html", ".css", ".js"):
            text = path.read_text("utf-8")
            assert not re.search(r"(?:src=|url\(|@import|from )\s*[\"']?(?:https?:)?//", text), path
            assert not re.search(r"\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(", text), path


def test_no_long_dashes_in_visible_text():
    paths = [ROOT / "README.md", ROOT / "SPEC.md", ROOT / "src" / "receipts" / "cli.py"]
    paths += [p for p in (ROOT / "site").iterdir() if p.suffix in (".html", ".js")]
    for path in paths:
        assert not re.search("[\u2013\u2014]", path.read_text("utf-8")), path
