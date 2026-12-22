"""
Put each figure into the steps callout it belongs to.

A figure says where it goes beside the call that draws it, as three comment lines:

    # session: S13 The Core Data stack
    # step: Step 2, The stack
    # after: Container
    F.layers('cd-stack.svg', ...)

This reads those, finds that step's `> [!steps]` callout in the note, and writes

    >
    > ![[cd-stack.svg]]

after the rows or bullets of the part named by `after` — or at the end of the callout when
`after` is empty or no such part is there. Nothing else in the note is touched, and a
figure already in its callout is left alone, so this can be run again after a figure is
redrawn or a plan rewritten.

    python3 insert.py <note> <figs-*.py ...> [--dry]
"""
import re
import sys

DECL = re.compile(
    r"#\s*session:\s*(?P<session>.+)\n"
    r"\s*#\s*step:\s*(?P<step>.+)\n"
    r"\s*#\s*after:\s*(?P<after>.*)\n"
    r"\s*F\.\w+\(\s*['\"](?P<file>[^'\"]+)['\"]"
)


def specs(paths):
    out = []
    for p in paths:
        text = open(p).read()
        for m in DECL.finditer(text):
            out.append({k: v.strip().strip('"\'') for k, v in m.groupdict().items()} | {'from': p})
    return out


def find_session(lines, name):
    """The lines of one session: its `# S13 …` heading to the next `# ` heading."""
    want = name.strip().lower()
    key = want.split()[0]
    start = -1
    for i, l in enumerate(lines):
        if not l.startswith('# '):
            continue
        if start < 0:
            head = l[2:].strip().lower()
            if head == want or head.split()[0] == key:
                start = i
            continue
        return start, i
    return (start, len(lines)) if start >= 0 else (-1, -1)


def find_step(lines, lo, hi, name):
    """The lines of one `#### Step N, …` inside a session."""
    want = name.strip().lower().rstrip('.')
    start = -1
    for i in range(lo, hi):
        l = lines[i]
        if not l.startswith('#### '):
            continue
        if start < 0:
            head = l[5:].strip().lower().rstrip('.')
            if head == want or head.startswith(want) or want.startswith(head):
                start = i
            continue
        return start, i
    return (start, hi) if start >= 0 else (-1, -1)


def find_callout(lines, lo, hi):
    """The `> [!steps]` block inside those lines: its first and last line."""
    for i in range(lo, hi):
        if lines[i].lstrip().startswith('> [!steps]'):
            j = i
            while j + 1 < hi and lines[j + 1].lstrip().startswith('>'):
                j += 1
            return i, j
    return -1, -1


def place(lines, lo, hi, after):
    """Where the figure goes: after the body of the named part, else at the callout's end."""
    label = after.strip().strip('*').lower()
    if label:
        start = -1
        for i in range(lo, hi + 1):
            body = lines[i].lstrip()[1:].strip()
            if body.startswith('**') and body.endswith('**'):
                if start >= 0:
                    break
                if body.strip('*').lower() == label:
                    start = i
        if start >= 0:
            last = start
            for i in range(start + 1, hi + 1):
                body = lines[i].lstrip()[1:].strip()
                if body.startswith('**') and body.endswith('**'):
                    break
                if body:
                    last = i
            return last + 1
    last = hi
    while last > lo and not lines[last].lstrip()[1:].strip():
        last -= 1
    return last + 1


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry' in sys.argv
    note, figs = args[0], args[1:]
    lines = open(note).read().split('\n')

    todo = specs(figs)
    print(f'{len(todo)} figures declared in {len(figs)} file(s)')

    done = skipped = 0
    misses = []
    placed = []
    for s in todo:
        lo, hi = find_session(lines, s['session'])
        if lo < 0:
            misses.append((s['file'], f"no session {s['session']!r}"))
            continue
        slo, shi = find_step(lines, lo, hi, s['step'])
        if slo < 0:
            misses.append((s['file'], f"no step {s['step']!r} in {s['session'].split()[0]}"))
            continue
        clo, chi = find_callout(lines, slo, shi)
        if clo < 0:
            misses.append((s['file'], f"no steps callout under {s['step']!r}"))
            continue
        if any(f"![[{s['file']}]]" in lines[i] for i in range(clo, chi + 1)):
            skipped += 1
            continue
        placed.append((place(lines, clo, chi, s['after']), s))

    # From the end of the note backwards, so earlier line numbers stay true.
    for at, s in sorted(placed, key=lambda x: -x[0]):
        lines[at:at] = ['>', f'> ![[{s["file"]}]]']
        done += 1

    print(f'placed {done}, already there {skipped}, could not place {len(misses)}')
    for f, why in misses:
        print(f'  {f}: {why}')
    if dry:
        print('dry run: nothing written')
        return
    if done:
        open(note, 'w').write('\n'.join(lines))
        print(f'wrote {note}')


main()
