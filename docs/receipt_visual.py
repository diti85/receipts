"""A visual for Plates (https://github.com/diti85/plates): a printed slip with one line per verdict."""
from plates import visual
from plates.doc import n

TONES = {"ok": "#2f7d57", "warn": "#a66a12", "bad": "#b3261e", "none": "#8b8171"}


@visual("receipt")
def receipt(doc, w, h, p):
    """A till receipt: a tally of verdicts on a paper slip, with a highlight that reads down it."""
    t, mono = doc.t, doc.f.mono
    rows = p.get("rows", [["BACKED", 2, "ok"], ["VALUE MISSING", 1, "warn"], ["MISQUOTED", 2, "warn"], ["NOT FOUND", 1, "bad"]])
    checked, keep = str(p.get("checked", 6)), str(p.get("keep", "2 OF 6"))
    paper, ink = t.text, t.bg
    k = min(1.14, h / 236)                      # a little larger in a taller panel
    pw, pad, size = 216 * k, 15 * k, 10.4 * k
    cw = mono.width("M", size)
    cols = int((pw - 2 * pad) / cw)
    lines = len(rows) + 5.6
    step = min(22, (h - 54) / lines)
    x0, top = (w - pw) / 2, 22
    bottom = top + 18 + lines * step
    teeth, d = 12, f"M{n(x0)} {n(top)}H{n(x0 + pw)}V{n(bottom)}"
    for i in range(teeth * 2):
        d += f"L{n(x0 + pw - (i + 1) * pw / (teeth * 2))} {n(bottom + (6 if i % 2 == 0 else 0))}"
    d += "Z"
    doc.once(
        f"@keyframes read{{{''.join(f'{n(i * 100 / len(rows))}%,{n((i + 1) * 100 / len(rows) - 4)}%{{transform:translateY({n(i * step)}px)}}' for i in range(len(rows)))}}}"
        f".read{{animation:read {n(1.6 * len(rows))}s ease-in-out infinite}}"
    )

    def leader(left, right, room=cols):
        return f"{left} {'.' * max(3, room - len(left) - len(right) - 2)} {right}"

    out = [
        f'<rect x="{n(x0 - 9)}" y="{n(top - 6)}" width="{n(pw + 18)}" height="7" rx="3.5" fill="{t.panel}" stroke="{t.accent}" stroke-opacity=".7"/>',
        f'<path d="{d}" fill="{paper}"/>',
    ]
    y = top + 24
    out.append(doc.text(mono, "RECEIPTS", w / 2, y, size + 1, ink, anchor="middle", tracking=0.32))
    y += step * .7
    rule = f'stroke="{ink}" stroke-opacity=".45" stroke-dasharray="3 3"'
    out.append(f'<line x1="{n(x0 + pad)}" y1="{n(y)}" x2="{n(x0 + pw - pad)}" y2="{n(y)}" {rule}/>')
    y += step
    out.append(f'<rect class="read" x="{n(x0 + 7)}" y="{n(y - size - 2.5)}" width="{n(pw - 14)}" height="{n(size + 8)}" rx="3" fill="{t.accent}" fill-opacity=".3"/>')
    for label, count, tone in rows:
        out.append(f'<circle cx="{n(x0 + pad + 3)}" cy="{n(y - size * .34)}" r="3" fill="{TONES.get(tone, ink)}"/>')
        out.append(doc.text(mono, leader(str(label), str(count), cols - 2), x0 + pad + 2 * cw, y, size, ink))
        y += step
    y -= step * .35
    out.append(f'<line x1="{n(x0 + pad)}" y1="{n(y)}" x2="{n(x0 + pw - pad)}" y2="{n(y)}" {rule}/>')
    y += step
    out.append(doc.text(mono, leader("CLAIMS CHECKED", checked), x0 + pad, y, size, ink))
    y += step * 1.15
    out.append(doc.text(doc.f.strong, "KEEP", x0 + pad, y, size + 3, ink, tracking=0.08))
    out.append(doc.text(doc.f.strong, keep, x0 + pw - pad, y, size + 3, ink, anchor="end", tracking=0.08))
    return "".join(out)
