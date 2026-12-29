import json

from receipts.cli import main


def files(tmp_path, claims):
    source, listed = tmp_path / "source.txt", tmp_path / "claims.json"
    source.write_text("The board approved a budget of $2.4 million.", encoding="utf-8")
    listed.write_text(json.dumps(claims), encoding="utf-8")
    return str(source), str(listed)


GOOD = {"claim": "Budget", "quote": "approved a budget of $2.4 million"}
BAD = {"claim": "Budget", "quote": "approved a budget of $2.5 million"}


def test_exit_codes(tmp_path, capsys):
    assert main(["check", *files(tmp_path, [GOOD])]) == 0
    assert main(["check", *files(tmp_path, {"claims": [GOOD, BAD]})]) == 1
    out = capsys.readouterr().out
    assert "MISQUOTED" in out and "$2.4" in out
    assert main(["check", *files(tmp_path, "nope")]) == 2
    assert main(["check", str(tmp_path / "missing.txt"), "x.json"]) == 2


def test_json(tmp_path, capsys):
    assert main(["check", *files(tmp_path, [BAD]), "--json", "--near", "900"]) == 1
    report = json.loads(capsys.readouterr().out)
    assert report["results"][0]["verdict"] == "not_found"
