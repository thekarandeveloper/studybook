"""
The figures in this vault's notes, in one house style.

Every figure is 300 points wide (the page column is about 345, so it lands at full size and
its labels stay readable), transparent, and drawn from the same small set of shapes. A
figure is declared, not drawn: the shapes below know the style, so two hundred figures made
months apart still look like one book.

    import sys; sys.path.insert(0, '~/Documents/Rachna-Labs/11-StudyBook/scripts/figures')
    import figlib as F
    F.render('<the vault>/12. Projects/attachments')
    F.layers('key-ladder.svg', 'The key ladder',
             [('Password', 'what you type'), ('Vault key', 'unlocked by it', True)],
             'Each key unlocks the next, never the one above.')

What the page imposes, and what these shapes keep (see `Note Rules.md` in the vault):
  - 300 wide, never more
  - at most about 8 boxes, at most 3 across
  - a label is short, and a label too long to fit raises rather than overflowing
  - colour only marks good, bad, or the one thing being pointed at
  - never draw what a table says: these are for order, shape, hierarchy and flow
"""
import os

FONT = "-apple-system, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif"
MONO = "'SF Mono', Menlo, Consolas, monospace"

P = "#5B3FD9"        # the brand purple: the thing being pointed at
INK = "#1D1D1F"
MUTED = "#636366"
HAIR = "#C7C7CC"
FILL = "#FFFFFF"
LAV = "#E4DCFF"      # a filled box that is the subject
PANEL = "#EDEDF2"
RED = "#C8304B"      # what breaks
GREEN = "#2E9A5B"    # what works
ORANGE = "#D9822B"   # a measurement, an aside

W = 300
PAD = 18
INNER = W - PAD * 2  # 264

OUT = None
_made = {}


def render(out):
    """Where the figures are written. Call this once, before any of them."""
    global OUT
    OUT = os.path.expanduser(out)
    os.makedirs(OUT, exist_ok=True)


def made():
    return dict(_made)


def fits(name, what, text, n):
    """A label longer than the room it has is a fault, not something to shrink."""
    if len(str(text)) > n:
        raise ValueError(f'{name}: {what} is {len(str(text))} chars, at most {n}: "{text}"')
    return text


def esc(s):
    return str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def _svg(name, h, body, title, foot=None):
    """One figure written out: the title in ink at the top, the quiet foot at the bottom."""
    fits(name, 'title', title, 46)
    if foot:
        fits(name, 'foot', foot, 52)
        h += 22
        body += t(PAD, h - 8, foot, 10, 400, MUTED)
    s = (
        f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
        f'viewBox="0 0 {W} {h}" width="{W}" height="{h}" font-family="{FONT}">\n'
        '  <defs>\n'
        '    <marker id="ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" '
        'orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="#AEAEB2"/></marker>\n'
        f'    <marker id="ap" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" '
        f'orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="{P}"/></marker>\n'
        f'    <marker id="ao" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" '
        f'orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="{ORANGE}"/></marker>\n'
        f'    <marker id="axr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" '
        f'orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="{RED}"/></marker>\n'
        '  </defs>\n'
        f'{t(PAD, 26, title, 12.5, 700, INK)}'
        f'{body}</svg>\n'
    )
    assert OUT, 'call render() first'
    if not name.endswith('.svg'):
        name += '.svg'
    open(os.path.join(OUT, name), 'w').write(s)
    _made[name] = h
    return name


# ── the marks ─────────────────────────────────────────────────────────────

def t(x, y, s, size=10.5, w=400, fill=INK, anchor="start", extra=""):
    return (f'  <text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" fill="{fill}" '
            f'text-anchor="{anchor}" {extra}>{esc(s)}</text>\n')


def mono(x, y, s, size=10, fill=INK, anchor="start", w=400):
    return (f'  <text x="{x}" y="{y}" font-family="{MONO}" font-size="{size}" font-weight="{w}" '
            f'fill="{fill}" text-anchor="{anchor}">{esc(s)}</text>\n')


def box(x, y, w, h, fill=FILL, stroke=HAIR, r=10, sw=1):
    return (f'  <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" '
            f'stroke="{stroke}" stroke-width="{sw}"/>\n')


def num(x, y, n, fill=P):
    return f'  <circle cx="{x}" cy="{y}" r="8" fill="{fill}"/>\n' + t(x, y + 3.3, n, 9, 700, "#FFFFFF", "middle")


def arrow(x1, y1, x2, y2, color=None, dash=False):
    mark = {None: 'ar', P: 'ap', ORANGE: 'ao', RED: 'axr'}.get(color, 'ar')
    stroke = color or "#AEAEB2"
    d = ' stroke-dasharray="3 3"' if dash else ''
    return (f'  <line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" '
            f'stroke-width="1.4"{d} marker-end="url(#{mark})"/>\n')


def rule(y, x1=PAD, x2=W - PAD):
    return f'  <line x1="{x1}" y1="{y}" x2="{x2}" y2="{y}" stroke="{HAIR}"/>\n'


def cross(cx, cy, r=5, color=RED):
    return (f'  <g stroke="{color}" stroke-width="1.7" stroke-linecap="round">'
            f'<line x1="{cx - r}" y1="{cy - r}" x2="{cx + r}" y2="{cy + r}"/>'
            f'<line x1="{cx + r}" y1="{cy - r}" x2="{cx - r}" y2="{cy + r}"/></g>\n')


def tick(cx, cy, color=GREEN):
    return (f'  <path d="M{cx - 5} {cy} L{cx - 1.5} {cy + 3.6} L{cx + 5} {cy - 4}" fill="none" '
            f'stroke="{color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>\n')


def wrap(s, n):
    """A label broken into lines of at most n characters, never mid-word."""
    out, line = [], ''
    for word in str(s).split():
        if line and len(line) + 1 + len(word) > n:
            out.append(line)
            line = word
        else:
            line = f'{line} {word}'.strip()
    if line:
        out.append(line)
    return out


# ── the shapes ────────────────────────────────────────────────────────────

def chain(name, title, items, foot=None):
    """Two or three boxes left to right, joined by arrows. Each item is (name, under), or
    (name, under, True) for the one being pointed at. For a path with three stops."""
    n = len(items)
    if not 2 <= n <= 3:
        raise ValueError(f'{name}: a chain is 2 or 3 boxes; use steps() for longer')
    gap = 16
    bw = (INNER - gap * (n - 1)) / n
    b = ''
    for i, it in enumerate(items):
        label = fits(name, 'box label', it[0], 16)
        under = fits(name, 'box note', it[1], 28)
        on = len(it) > 2 and it[2]
        x = PAD + i * (bw + gap)
        b += box(x, 46, bw, 44, LAV if on else FILL, P if on else HAIR)
        b += t(x + bw / 2, 65, label, 11, 700, P if on else INK, "middle")
        b += t(x + bw / 2, 80, under, 9.5, 400, MUTED, "middle")
        if i:
            b += arrow(x - gap + 3, 68, x - 3, 68)
    return _svg(name, 104, b, title, foot)


def steps(name, title, items, foot=None):
    """A numbered flow down the page, each step a line with a note under it. For a call
    path, a sequence, an order that matters."""
    if not 2 <= len(items) <= 6:
        raise ValueError(f'{name}: 2 to 6 steps')
    b = ''
    y0, pitch = 54, 40
    last = y0 + (len(items) - 1) * pitch
    b += f'  <line x1="{PAD + 10}" y1="{y0}" x2="{PAD + 10}" y2="{last}" stroke="{HAIR}" stroke-width="2"/>\n'
    for i, it in enumerate(items):
        head, under = (it + ('',))[:2] if isinstance(it, tuple) else (it, '')
        fits(name, 'step head', head, 24)
        fits(name, 'step note', under, 34)
        y = y0 + i * pitch
        b += num(PAD + 10, y, str(i + 1))
        b += t(PAD + 28, y + 4, head, 11, 700)
        if under:
            b += t(PAD + 28, y + 19, under, 9.5, 400, MUTED)
    return _svg(name, last + 34, b, title, foot)


def layers(name, title, items, foot=None, arrows=True):
    """Boxes stacked down the page, the one on top resting on the one below. For packages,
    a key ladder, a dependency stack."""
    if not 2 <= len(items) <= 5:
        raise ValueError(f'{name}: 2 to 5 layers')
    b = ''
    h = 38
    gap = 16 if arrows else 8
    for i, it in enumerate(items):
        label = fits(name, 'layer name', it[0], 18)
        under = fits(name, 'layer note', it[1], 24)
        on = len(it) > 2 and it[2]
        y = 44 + i * (h + gap)
        b += box(PAD, y, INNER, h, LAV if on else FILL, P if on else HAIR)
        b += t(PAD + 14, y + 23, label, 11, 700, P if on else INK)
        b += t(W - PAD - 14, y + 23, under, 9.5, 400, MUTED, "end")
        if i and arrows:
            b += arrow(W / 2, y - gap + 2, W / 2, y - 2)
    return _svg(name, 44 + len(items) * (h + gap) - gap + 14, b, title, foot)


def compare(name, title, good, bad, foot=None):
    """Two rows: what works and what does not. Each is (label, note) or (label, note,
    [one short mono hint]). For a rule with the wrong way beside it."""
    b = ''
    for i, (side, color) in enumerate([(good, GREEN), (bad, RED)]):
        label = fits(name, 'side label', side[0], 20)
        note = fits(name, 'side note', side[1], 34)
        rows = side[2] if len(side) > 2 else []
        y = 48 + i * 76
        b += box(PAD, y, INNER, 62, FILL, HAIR)
        b += tick(PAD + 20, y + 22, color) if i == 0 else cross(PAD + 20, y + 22, 5, color)
        b += t(PAD + 36, y + 26, label, 11, 700, color)
        b += t(PAD + 36, y + 42, note, 9.5, 400, MUTED)
        for j, r in enumerate(rows[:1]):
            b += mono(W - PAD - 14, y + 26 + j * 14, r, 9.5, MUTED, "end")
    return _svg(name, 192, b, title, foot)


def grid(name, title, cells, cols=2, foot=None):
    """Boxes in a grid, a name over a line of what it is. For pieces that sit beside each
    other rather than in an order."""
    if not 2 <= len(cells) <= 6:
        raise ValueError(f'{name}: 2 to 6 cells')
    rows = (len(cells) + cols - 1) // cols
    gap = 12
    bw = (INNER - gap * (cols - 1)) / cols
    bh = 48
    b = ''
    for i, c in enumerate(cells):
        label = fits(name, 'cell name', c[0], 16)
        note = fits(name, 'cell note', c[1], 44)
        on = len(c) > 2 and c[2]
        x = PAD + (i % cols) * (bw + gap)
        y = 44 + (i // cols) * (bh + gap)
        b += box(x, y, bw, bh, LAV if on else FILL, P if on else HAIR)
        b += t(x + bw / 2, y + 21, label, 10.5, 700, P if on else INK, "middle")
        for k, line in enumerate(wrap(note, 22)[:2]):
            b += t(x + bw / 2, y + 36 + k * 11, line, 9, 400, MUTED, "middle")
    return _svg(name, 44 + rows * (bh + gap) - gap + 12, b, title, foot)


def timeline(name, title, marks, foot=None):
    """A line across the page with numbered moments on it. For what happens when."""
    if not 2 <= len(marks) <= 4:
        raise ValueError(f'{name}: 2 to 4 moments')
    n = len(marks)
    y = 70
    b = f'  <line x1="{PAD + 6}" y1="{y}" x2="{W - PAD - 6}" y2="{y}" stroke="{HAIR}" stroke-width="2"/>\n'
    span = (W - PAD * 2 - 24) / max(1, n - 1)
    for i, m in enumerate(marks):
        head = fits(name, 'moment', m[0], 22)
        under = fits(name, 'moment note', m[1], 18)
        x = PAD + 12 + i * span
        b += num(x, y, str(i + 1))
        for k, line in enumerate(wrap(head, 16)):
            b += t(x, y + 26 + k * 12, line, 10.5, 700, INK, "middle")
        b += t(x, y + 26 + 12 * len(wrap(head, 16)), under, 9, 400, MUTED, "middle")
    return _svg(name, 136, b, title, foot)


def tree(name, title, lines, notes=None, foot=None):
    """A file tree in the mono face, and the one or two things worth saying under it. Each
    line is (text, mark): '' plain, 'on' the subject, 'dim' background."""
    b = ''
    y = 50
    for ln in lines:
        text, mark = (ln + ('',))[:2] if isinstance(ln, tuple) else (ln, '')
        fits(name, 'tree line', text, 38)
        fill = {'on': P, 'dim': MUTED}.get(mark, INK)
        weight = 700 if mark == 'on' else 400
        b += (f'  <text x="{PAD + 4}" y="{y}" font-family="{MONO}" font-size="10.5" '
              f'font-weight="{weight}" fill="{fill}">{esc(text)}</text>\n')
        y += 18
    y += 2
    for i, note in enumerate(notes or []):
        fits(name, 'tree note', note, 46)
        color = P if i == 0 else MUTED
        b += f'  <circle cx="{PAD + 12}" cy="{y + i * 17 - 4}" r="3" fill="{color}"/>\n'
        b += t(PAD + 22, y + i * 17, note, 10)
    if notes:
        y += len(notes) * 17
    return _svg(name, y + 6, b, title, foot)
