#!/usr/bin/env python3
"""Every diagram in a vault, measured against the page the book gives it.

The reader sets a note in one column, about 345 pt wide and 740 pt tall at the default
18 pt type, and scales any drawing that does not fit. A drawing that renders 1,000 pt wide
arrives at a third of its size, and its labels with it, which is how a diagram stops being
readable without anyone noticing.

    python3 scripts/check-notes.py "~/Library/Mobile Documents/com~apple~CloudDocs/Study"

Prints one line per diagram that lands under 60%, worst first. Nothing to print means
every diagram in the vault renders at a size a person can read.
"""
import collections
import json
import os
import re
import sys

COLW, COLH = 345.0, 740.0
FLOOR = 0.60


def parse(body):
    lines = [l.strip() for l in body.strip().split('\n') if l.strip()]
    head = lines[0] if lines else ''
    kind = head.split()[0] if head else ''
    dirn = head.split()[1] if len(head.split()) > 1 else 'TB'
    w, h = {}, {}
    for m in re.finditer(r'(\w+)[\[\{\(]+"?(.*?)"?[\]\}\)]+', ' | '.join(lines)):
        parts = m.group(2).split('<br/>')
        w[m.group(1)] = min(max((len(x) for x in parts), default=4), 34) * 7.2 + 28
        h[m.group(1)] = len(parts) * 18 + 26
    edges = []
    for l in lines[1:]:
        if l.startswith(('style', 'classDef', 'class ')):
            continue
        for m in re.finditer(r'(\w+)\s*(?:\[[^\]]*\]|\{[^\}]*\}|\([^\)]*\))?\s*-{1,2}[->\.=]*\s*(?:\|[^|]*\|)?\s*(\w+)', l):
            edges.append((m.group(1), m.group(2)))
    nodes = set([a for a, b in edges] + [b for a, b in edges]) or set(w)
    for n in nodes:
        w.setdefault(n, 80)
        h.setdefault(n, 44)
    return kind, dirn, w, h, edges, nodes


def scale(body):
    kind, dirn, w, h, edges, nodes = parse(body)
    if kind == 'mindmap':
        return 0.0, 'a mindmap is always wider than the page'
    if not kind.startswith(('flowchart', 'graph')):
        return 1.0, ''
    adj = collections.defaultdict(list)
    for a, b in edges:
        adj[a].append(b)

    def longest(dim):
        memo = {}

        def walk(n, seen):
            if n in memo:
                return memo[n]
            m = dim[n]
            for k in adj[n]:
                if k in seen:
                    continue
                m = max(m, dim[n] + walk(k, seen | {n}))
            memo[n] = m
            return m
        return max((walk(n, frozenset()) for n in nodes), default=0)

    fan = max((len(v) for v in adj.values()), default=1)
    if dirn in ('LR', 'RL'):
        W = longest(w) + 55 * max(1, len(nodes) - 1)
        H = fan * (max(h.values() or [44]) + 40)
        why = 'a chain this long runs off the page: turn it top to bottom (TD)'
    else:
        W = fan * max(w.values() or [80]) + 40 * max(0, fan - 1)
        H = longest(h) + 45 * max(1, len(nodes) - 1)
        why = ('too many branches side by side: a decision with three answers is a table'
               if fan > 2 else 'the labels are too long: keep each line under 20 characters')
    s = min(COLW / W, COLH / H)
    if H > COLH and W <= COLW:
        why = 'too tall for one page: split it in two'
    return s, why


# An animated diagram is JSON, and a mistake in it shows on the page as a red box rather
# than a drawing. Better to hear about it here.
def check_anim(body):
    try:
        d = json.loads(body.strip())
    except json.JSONDecodeError as e:
        return f'this animated diagram is not valid JSON: {e}'
    nodes = d.get('nodes') or []
    if not isinstance(nodes, list) or not nodes:
        return 'this animated diagram has no nodes'
    if len(nodes) > 24:
        return f'{len(nodes)} nodes is more than a page can hold; keep it under 24'
    ids, cols = set(), 1
    for n in nodes:
        i = str(n.get('id', '')).strip()
        if not i:
            return 'a node has no id'
        if i in ids:
            return f'two nodes are called "{i}"'
        ids.add(i)
        at = n.get('at') or [1, 1]
        cols = max(cols, int(at[0]) if str(at[0]).isdigit() else 1)
    if cols > 4:
        return f'{cols} columns is wider than the page; four is the most that reads'
    wires = set()
    for l in d.get('links') or []:
        a, b = (list(l) + ['', ''])[:2] if isinstance(l, list) else (l.get('from'), l.get('to'))
        if a not in ids or b not in ids:
            return f'the link {a} to {b} names a node that is not there'
        wires.add(f'{a}>{b}')
        label = (l[2] if isinstance(l, list) and len(l) > 2 else '') or ''
        if len(str(label)) > 24:
            return f'the wire label "{label}" is too long; two or three words, the rest goes in `say`'
    for s in d.get('steps') or []:
        for on in s.get('on') or []:
            key = re.sub(r'\s*->\s*', '>', str(on)).strip()
            if key not in ids and key not in wires:
                return f'a step turns on "{on}", which is not in the diagram'
    return ''


def main(root):
    rows = []
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith('.')]
        for f in sorted(files):
            if not f.endswith('.md'):
                continue
            p = os.path.join(dirpath, f)
            with open(p, encoding='utf8', errors='replace') as fh:
                t = fh.read()
            for m in re.finditer(r'```mermaid\n(.*?)```', t, re.S):
                s, why = scale(m.group(1))
                if s < FLOOR:
                    rows.append((s, os.path.relpath(p, root), t[:m.start()].count('\n') + 1, why))
            for m in re.finditer(r'```sb-anim\n(.*?)```', t, re.S):
                why = check_anim(m.group(1))
                if why:
                    rows.append((0.0, os.path.relpath(p, root), t[:m.start()].count('\n') + 1, why))
    rows.sort()
    for s, p, ln, why in rows:
        print(f'{s * 100:3.0f}%  {p}:{ln}  {why}')
    print(f'\n{len(rows)} diagram(s) to fix.' if rows else 'Every diagram fits its page.')
    return 1 if rows else 0


if __name__ == '__main__':
    sys.exit(main(os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else '.')))
