#!/usr/bin/env python3
"""kb — the knowledge base in the Study vault.

One topic, one record. Every book that needs it embeds it, so the words exist once and an
edit shows up everywhere at the same moment.

    kb find witness table          what is already written about this  <- do this first
    kb show swift.witness-table    the record, whole
    kb new swift.witness-table     an empty record, from the template
    kb check                       is the base sound: ids, fields, links, embeds
    kb index                       who reads what, written back into each record
    kb report                      which topics are explained in more than one note
    kb adopt --id … --from "note#heading"    move a passage into a record (dry by default)
    kb undo                        put the last change back

Nothing here ever deletes. A passage that moves is copied, verified word for word, and only
then replaced by the embed that reads it; if the verification fails the files are put back
exactly as they were. Every writing command takes a backup first and `kb undo` restores it.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import shutil
import sys
from pathlib import Path

VAULT = Path(os.environ.get(
    "STUDY_VAULT",
    Path.home() / "Library/Mobile Documents/com~apple~CloudDocs/Study",
))
KB = "00. Knowledge"
RECORDS = "records"
BACKUPS = Path.home() / "Backups/Study-vault/kb"

# The fields a record holds, in the order a book lays them out. `To merge` is working space:
# two explanations that have not been reconciled yet, kept until somebody does it.
FIELDS = [
    "Definition",
    "How it works",
    "Example",
    "Diagram",
    "Pitfalls",
    "Interview line",
    "To merge",
]
REQUIRED = ["Definition"]

TEMPLATE = """---
id: {id}
title: {title}
kind: concept
area: {area}
aliases: [{aliases}]
needs: []
related: []
used_by: []
verified: {today}
sources: []
---

# {title}

## Definition

## How it works

## Example

## Diagram

## Pitfalls

## Interview line

## To merge
"""


# ── the vault ──────────────────────────────────────────────────────────────

def kb_dir() -> Path:
    return VAULT / KB


def records_dir() -> Path:
    return kb_dir() / RECORDS


def record_path(rid: str) -> Path:
    return records_dir() / f"{rid}.md"


def notes() -> list[Path]:
    """Every note in the vault that is not part of the knowledge base, and not an
    instruction file. These are the books: what reads the records."""
    out = []
    for p in VAULT.rglob("*.md"):
        rel = p.relative_to(VAULT)
        if any(part.startswith(".") for part in rel.parts):
            continue
        if rel.parts[0] == KB:
            continue
        if p.name in ("CLAUDE.md", "AGENTS.md"):
            continue
        out.append(p)
    return sorted(out)


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def rel(path: Path) -> str:
    try:
        return str(path.relative_to(VAULT))
    except ValueError:
        return str(path)


# ── reading a record ───────────────────────────────────────────────────────

FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")


def open_lines(lines: list[str]) -> list[bool]:
    """Which lines are not inside a fenced code block."""
    out, fence = [], None
    for line in lines:
        if fence:
            out.append(False)
            m = re.match(r"^ {0,3}(`{3,}|~{3,})[ \t]*$", line)
            if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence):
                fence = None
            continue
        m = FENCE.match(line)
        if m:
            fence = m.group(1)
            out.append(False)
            continue
        out.append(True)
    return out


def split_front(text: str) -> tuple[str, str]:
    """The frontmatter block and the body, as written."""
    lines = text.split("\n")
    if not lines or not re.match(r"^---\s*$", lines[0]):
        return "", text
    for i in range(1, len(lines)):
        if re.match(r"^(---|\.\.\.)\s*$", lines[i]):
            return "\n".join(lines[1:i]), "\n".join(lines[i + 1:])
    return "", text


def parse_meta(yaml: str) -> dict:
    """The small part of YAML this vault writes: `a: b`, `a: [b, c]`, and `- b` lists."""
    out, key = {}, None
    for line in yaml.split("\n"):
        item = re.match(r"^\s*-\s+(.*)$", line)
        if item and key:
            out.setdefault(key, [])
            if isinstance(out[key], str):
                out[key] = [out[key]]
            out[key].append(item.group(1).strip().strip("'\""))
            continue
        pair = re.match(r"^([A-Za-z_][\w-]*)\s*:\s*(.*)$", line)
        if not pair:
            continue
        key, value = pair.group(1), pair.group(2).strip()
        if value == "":
            out[key] = []
        elif value.startswith("[") and value.endswith("]"):
            inner = value[1:-1].strip()
            out[key] = [v.strip().strip("'\"") for v in inner.split(",") if v.strip()] if inner else []
        else:
            out[key] = value.strip("'\"")
    return out


class Record:
    def __init__(self, path: Path, text: str):
        self.path = path
        self.text = text
        self.id = path.stem
        yaml, body = split_front(text)
        self.meta = parse_meta(yaml)
        self.title = str(self.meta.get("title") or "") or self.id
        self.fields: dict[str, str] = {}
        self.order: list[str] = []
        lines = body.split("\n")
        live = open_lines(lines)
        current, start = None, 0
        for i, line in enumerate(lines):
            if not live[i]:
                continue
            m = re.match(r"^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$", line)
            if not m:
                continue
            if current is not None:
                self.fields[current] = "\n".join(lines[start:i]).strip("\n")
            if len(m.group(1)) == 1:
                if not self.meta.get("title"):
                    self.title = m.group(2).strip()
                current = None
                continue
            current, start = m.group(2).strip(), i + 1
            if current not in self.order:
                self.order.append(current)
        if current is not None:
            self.fields[current] = "\n".join(lines[start:]).strip("\n")

    def names(self) -> list[str]:
        out = [self.id, self.title]
        out += as_list(self.meta.get("aliases"))
        return [n.lower() for n in out if n]

    def filled(self) -> list[str]:
        return [f for f in self.order if self.fields.get(f, "").strip()]


def as_list(value) -> list[str]:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    return [v.strip() for v in str(value).split(",") if v.strip()]


def all_records() -> list[Record]:
    if not records_dir().exists():
        return []
    return [Record(p, read(p)) for p in sorted(records_dir().glob("*.md"))]


# ── who embeds what ────────────────────────────────────────────────────────

EMBED = re.compile(r"!\[\[([^\]|#]+?)(?:#([^\]|]*?))?(?:\|[^\]]*)?\]\]")


def users(records: list[Record]) -> dict[str, list[tuple[str, str]]]:
    """For each record id, the notes that embed it and the field each embed asks for."""
    by_name = {}
    for r in records:
        for n in r.names():
            by_name.setdefault(n, r)
    out: dict[str, list[tuple[str, str]]] = {r.id: [] for r in records}
    for note in notes():
        text = read(note)
        lines = text.split("\n")
        live = open_lines(lines)
        for i, line in enumerate(lines):
            if not live[i]:
                continue
            for m in EMBED.finditer(line):
                r = by_name.get(m.group(1).strip().lower())
                if r:
                    out[r.id].append((rel(note), (m.group(2) or "").strip()))
    return out


# ── backups and undo ───────────────────────────────────────────────────────

HISTORY = BACKUPS / "history.txt"


def back_up(paths: list[Path], what: str, remember: bool = True) -> Path:
    """Copy every file a command is about to touch, and say what the command was."""
    stamp = dt.datetime.now().strftime("%Y-%m-%d_%H%M%S")
    into = BACKUPS / stamp
    # Two commands in the same second must not share a folder: the second would overwrite
    # the first one's plan, and the first would become unrestorable.
    n = 2
    while into.exists():
        into = BACKUPS / f"{stamp}-{n}"
        n += 1
    into.mkdir(parents=True)
    kept = []
    for p in paths:
        if not p.exists():
            continue
        to = into / "files" / rel(p)
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, to)
        kept.append(rel(p))
    (into / "plan.json").write_text(json.dumps({
        "what": what,
        "when": dt.datetime.now().isoformat(timespec="seconds"),
        "vault": str(VAULT),
        "files": kept,
        "made": [],
    }, indent=2), encoding="utf-8")
    # The order things happened in, so `kb undo` can walk back through them one at a time.
    if remember:
        with HISTORY.open("a", encoding="utf-8") as f:
            f.write(f"{into.name}\t{what}\n")
    return into


def note_made(backup: Path, path: Path) -> None:
    """A file this command created: undo removes it rather than restoring it."""
    plan = json.loads(read(backup / "plan.json"))
    plan["made"].append(rel(path))
    (backup / "plan.json").write_text(json.dumps(plan, indent=2), encoding="utf-8")


def restore(backup: Path) -> list[str]:
    plan = json.loads(read(backup / "plan.json"))
    # A backup belongs to the vault it was taken from. Putting one back into a different
    # vault would overwrite notes that have nothing to do with it.
    if plan.get("vault") and plan["vault"] != str(VAULT):
        raise RuntimeError(f"that backup is of {plan['vault']}, not {VAULT}")
    back = []
    for r in plan["files"]:
        src = backup / "files" / r
        if src.exists():
            (VAULT / r).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, VAULT / r)
            back.append(r)
    for r in plan.get("made", []):
        p = VAULT / r
        if p.exists() and r not in plan["files"]:
            # Not deleted: put out of the way, so even an undo loses nothing.
            gone = backup / "undone" / r
            gone.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(p), gone)
            back.append(r + " (moved into the backup)")
    return back


# ── the commands ───────────────────────────────────────────────────────────

def squeeze(text: str) -> str:
    """Every non-space character, in order: what "word for word" is checked against."""
    return re.sub(r"\s+", "", text)


def words(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def cmd_find(args) -> int:
    records = all_records()
    want = " ".join(args.words).strip().lower()
    if not want:
        print("kb find: say what to look for.")
        return 2
    use = users(records)
    hits = []
    for r in records:
        score = 0
        where = []
        for n in r.names():
            if want == n:
                score += 100
                where.append("name")
            elif want in n:
                score += 40
                where.append("name")
        body = "\n".join(r.fields.values()).lower()
        if want in body:
            score += 10
            where.append("text")
        if score:
            hits.append((score, r, sorted(set(where))))
    hits.sort(key=lambda h: (-h[0], h[1].id))

    if not hits:
        print(f"Nothing in the knowledge base about “{want}”.")
        print("So it is not written yet. Write it as a record, then embed it:")
        print(f"    kb new {re.sub(r'[^a-z0-9]+', '-', want)}")
        print("Before that, check whether a book already explains it:")
        print(f"    kb report --term \"{want}\"")
        return 1

    for score, r, where in hits:
        read_by = use.get(r.id, [])
        print(f"{r.id}  —  {r.title}   (matched on {', '.join(where)})")
        print(f"  file     {rel(r.path)}")
        print(f"  fields   {', '.join(r.filled()) or 'none written yet'}")
        print(f"  read by  {len(set(n for n, _ in read_by))} note(s)"
              + (": " + ", ".join(sorted(set(n for n, _ in read_by))[:4]) if read_by else ""))
        for f in ("Definition", "Interview line"):
            if r.fields.get(f, "").strip():
                print(f"  {f.lower():<9} {words(r.fields[f])[:160]}")
        print(f"  embed    ![[{r.id}#Definition]]   or   ![[{r.id}]] for all of it")
        print()
    return 0


def cmd_show(args) -> int:
    p = record_path(args.id)
    if not p.exists():
        print(f"No record {args.id}. {rel(p)} is not there.")
        return 1
    r = Record(p, read(p))
    if args.field:
        body = r.fields.get(args.field) or ""
        match = [f for f in r.order if f.lower() == args.field.lower()]
        if match:
            body = r.fields.get(match[0], "")
        if not body.strip():
            print(f"{args.id} has nothing in “{args.field}”.")
            return 1
        print(body)
        return 0
    print(read(p), end="")
    return 0


def cmd_new(args) -> int:
    rid = re.sub(r"[^a-z0-9.\-_]+", "-", args.id.strip().lower()).strip("-")
    if not rid:
        print("kb new: that is not an id. Use something like swift.witness-table.")
        return 2
    p = record_path(rid)
    if p.exists():
        print(f"{rid} is already a record: {rel(p)}")
        return 1
    title = args.title or rid.split(".")[-1].replace("-", " ").capitalize()
    body = TEMPLATE.format(
        id=rid,
        title=title,
        area=args.area or (rid.split(".")[0] if "." in rid else ""),
        aliases=", ".join(as_list(args.aliases)),
        today=dt.date.today().isoformat(),
    )
    if args.dry:
        print(f"Would write {rel(p)}:\n")
        print(body)
        return 0
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(body, encoding="utf-8")
    print(f"Wrote {rel(p)}")
    print(f"Fill in Definition, then embed it:  ![[{rid}#Definition]]")
    return 0


def cmd_check(args) -> int:
    records = all_records()
    if not records_dir().exists():
        print(f"There is no knowledge base yet: {rel(records_dir())} is not there.")
        return 1
    by_id = {r.id: r for r in records}
    use = users(records)
    problems: list[str] = []
    seen_names: dict[str, str] = {}

    for r in records:
        if str(r.meta.get("id") or r.id) != r.id:
            problems.append(f"{r.id}: its frontmatter says id: {r.meta.get('id')}. The file name is the id.")
        for f in REQUIRED:
            if not r.fields.get(f, "").strip():
                problems.append(f"{r.id}: nothing in “{f}”, which every record needs.")
        for f in r.order:
            if f not in FIELDS:
                problems.append(f"{r.id}: “{f}” is not one of the fields ({', '.join(FIELDS)}).")
        for f in r.order:
            body = r.fields.get(f, "")
            if re.search(r"^ {0,3}#{1,6} ", body, re.M):
                problems.append(f"{r.id}: “{f}” has a heading inside it. A field is one block; its name is the heading.")
        for n in r.names():
            if n in seen_names and seen_names[n] != r.id:
                problems.append(f"{r.id}: the name “{n}” is also {seen_names[n]}'s. Two records cannot answer to one name.")
            seen_names.setdefault(n, r.id)
        for kind in ("needs", "related"):
            for other in as_list(r.meta.get(kind)):
                if other not in by_id:
                    problems.append(f"{r.id}: {kind} names {other}, which is not a record.")
        if not str(r.meta.get("verified") or "").strip():
            problems.append(f"{r.id}: no verified date.")

    # Every embed in every book resolves, and nothing asks for a field that is empty.
    names = {n: r for r in records for n in r.names()}
    for note in notes():
        text = read(note)
        lines = text.split("\n")
        live = open_lines(lines)
        for i, line in enumerate(lines):
            if not live[i]:
                continue
            for m in EMBED.finditer(line):
                target = m.group(1).strip()
                r = names.get(target.lower())
                if not r:
                    continue
                field = (m.group(2) or "").strip()
                where = f"{rel(note)}:{i + 1}"
                if line.strip() != m.group(0):
                    problems.append(f"{where}: {m.group(0)} is inside a line of prose, so the reader sees a link, not the words. Put it on a line of its own.")
                if field:
                    match = [f for f in r.order if f.lower() == field.lower()]
                    if not match:
                        problems.append(f"{where}: {r.id} has no field “{field}”.")
                    elif not r.fields.get(match[0], "").strip():
                        problems.append(f"{where}: {r.id}'s “{field}” is empty, so nothing is shown there.")
                elif not r.filled():
                    problems.append(f"{where}: {r.id} has nothing written in it yet.")

    orphans = [r.id for r in records if not use.get(r.id)]
    if orphans and args.strict:
        problems.append(f"No book reads these records yet: {', '.join(orphans)}")

    print(f"{len(records)} record(s); {sum(1 for r in records if use.get(r.id))} of them read by a book.")
    if orphans and not args.strict:
        print(f"Not read by any book yet: {', '.join(orphans)}")
    if not problems:
        print("Sound.")
        return 0
    print(f"\n{len(problems)} problem(s):")
    for p in problems:
        print(f"  - {p}")
    return 1


def cmd_index(args) -> int:
    records = all_records()
    use = users(records)
    changed = []
    for r in records:
        read_by = sorted({n for n, _ in use.get(r.id, [])})
        line = "used_by: [" + ", ".join(read_by) + "]"
        yaml, body = split_front(r.text)
        if not yaml:
            continue
        if re.search(r"^used_by\s*:.*$", yaml, re.M):
            new_yaml = re.sub(r"^used_by\s*:.*$", line, yaml, count=1, flags=re.M)
        else:
            new_yaml = yaml.rstrip("\n") + "\n" + line
        new = f"---\n{new_yaml}\n---{body}"
        if new != r.text:
            changed.append((r.path, new))
    if not changed:
        print("Every record already says who reads it.")
        return 0
    if args.dry:
        for p, _ in changed:
            print(f"Would rewrite used_by in {rel(p)}")
        return 0
    backup = back_up([p for p, _ in changed], "index")
    for p, new in changed:
        p.write_text(new, encoding="utf-8")
    print(f"Rewrote used_by in {len(changed)} record(s). Backup: {backup}")
    return 0


# The vault's notes are built to one shape, and some of their headings are part of that
# shape rather than a topic: "Q7. What does this print?" is a different question in every
# note that asks it. Reporting those as a repeated topic would bury the real ones.
TEMPLATE_HEADING = re.compile(r"^(q\d+|step \d+|stage \d+)\b|what does this print|done when|say it|mistake table")


def base_key(text: str) -> str:
    """A heading's identity, the way StudyBook keys one: no numbering, no punctuation,
    and no inline HTML, which some headings in this vault carry for their star."""
    t = re.sub(r"<[^>]+>", "", text)
    t = re.sub(r"[`*_~=\[\]()!]", "", t).strip().lower()
    t = re.sub(r"^\s*(?:\d+(?:\.\d+)*[.):\-]?|[ivxlc]+[.)])\s+", "", t)
    t = re.sub(r"[^\w@#+]+", " ", t).strip()
    return re.sub(r"\s+", " ", t)


def headings_of(text: str) -> list[tuple[int, str, int]]:
    """(level, text, line) for every heading, frontmatter and code fences left out."""
    lines = text.split("\n")
    live = open_lines(lines)
    yaml, _ = split_front(text)
    start = len(yaml.split("\n")) + 2 if yaml else 0
    out = []
    for i in range(start, len(lines)):
        if not live[i]:
            continue
        m = re.match(r"^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$", lines[i])
        if m:
            out.append((len(m.group(1)), m.group(2).strip(), i))
    return out


def sections_of(note: Path) -> list[dict]:
    """Every section of a note: its heading, its own words, and where it is."""
    text = read(note)
    hs = headings_of(text)
    lines = text.split("\n")
    out = []
    for n, (level, title, line) in enumerate(hs):
        end = hs[n + 1][2] if n + 1 < len(hs) else len(lines)
        body = "\n".join(lines[line + 1:end]).strip()
        out.append({
            "note": rel(note),
            "heading": title,
            "key": base_key(title),
            "line": line + 1,
            "body": body,
            "size": len(body),
        })
    return out


STOP = re.compile(r"[^a-z0-9+#@ ]+")


def shingles(body: str, width: int = 7) -> set[int]:
    """Every run of seven words in a passage, hashed. Two passages that say the same thing
    share hundreds of these; two that merely use the same words share a handful.

    Code and table rows are left out: this vault's notes are built to one shape, so their
    tables carry the same column headings everywhere and would make every note look like
    every other."""
    plain = re.sub(r"```.*?```", " ", body, flags=re.S)
    plain = "\n".join(l for l in plain.split("\n") if not l.lstrip().startswith("|"))
    plain = STOP.sub(" ", plain.lower())
    ws = [w for w in plain.split() if len(w) > 1]
    if len(ws) < width:
        return set()
    return {hash(" ".join(ws[i:i + width])) for i in range(len(ws) - width + 1)}


def cmd_report(args) -> int:
    if args.term:
        want = args.term.lower()
        print(f"“{args.term}” in the vault:\n")
        found = 0
        for note in notes():
            lines = read(note).split("\n")
            hits = [(i + 1, words(l)) for i, l in enumerate(lines) if want in l.lower()]
            if not hits:
                continue
            found += 1
            print(f"{rel(note)}  ({len(hits)} line(s))")
            for n, l in hits[:4]:
                print(f"  {n:>6}  {l[:140]}")
            if len(hits) > 4:
                print(f"         …{len(hits) - 4} more")
            print()
        if not found:
            print("Nowhere.")
        return 0

    every: list[dict] = []
    for note in notes():
        every += sections_of(note)
    big = [s for s in every if s["size"] >= args.least]

    # Which passages share which runs of words. A run that turns up all over the vault is a
    # phrase this vault simply likes ("Say it in one line"), not a repeated explanation, so
    # it says nothing and is left out.
    index: dict[int, list[int]] = {}
    for i, sec in enumerate(big):
        sec["sh"] = shingles(sec["body"])
        for h in sec["sh"]:
            index.setdefault(h, []).append(i)
    common = {h for h, ids in index.items() if len(ids) > args.everywhere}

    pairs: dict[tuple[int, int], int] = {}
    for h, ids in index.items():
        if h in common or len(ids) < 2:
            continue
        for a in range(len(ids)):
            for b in range(a + 1, len(ids)):
                i, j = ids[a], ids[b]
                if big[i]["note"] == big[j]["note"]:
                    continue
                pairs[(i, j)] = pairs.get((i, j), 0) + 1

    # How much of the shorter passage the longer one already says.
    def overlap(i: int, j: int) -> float:
        n = pairs.get((i, j), pairs.get((j, i), 0))
        least = min(len(big[i]["sh"]), len(big[j]["sh"]))
        return n / least if least else 0.0

    close = {}
    for (i, j), n in pairs.items():
        if n >= args.shared and overlap(i, j) >= args.like:
            close.setdefault(i, set()).add(j)
            close.setdefault(j, set()).add(i)

    # One topic is one cluster, and every passage in it has to look like the *longest* one,
    # not merely like something else in it. Chaining passage to passage instead would drag
    # half the vault into one heap through a sentence here and a sentence there.
    done: set[int] = set()
    real: list[list[int]] = []
    for lead in sorted(close, key=lambda i: -big[i]["size"]):
        if lead in done:
            continue
        group = [lead]
        done.add(lead)
        for other in sorted(close[lead], key=lambda i: -big[i]["size"]):
            if other in done:
                continue
            group.append(other)
            done.add(other)
        if len({big[i]["note"] for i in group}) >= 2:
            real.append(group)
    real.sort(key=lambda g: -sum(big[i]["size"] for i in g))

    print(f"{len(big)} sections of {args.least} characters or more, in {len({s['note'] for s in big})} notes.")
    print(f"{len(real)} topic(s) written more than once, the longest first. "
          f"Nothing has been changed.\n")
    for g in real[:args.top]:
        secs = sorted((big[i] for i in g), key=lambda s: -s["size"])
        notes_in = {s["note"] for s in secs}
        total = sum(s["size"] for s in secs)
        name = secs[0]["heading"]
        print(f"■ {name}   —   {len(notes_in)} notes, {total:,} characters in all")
        for s in secs:
            print(f"    {s['size']:>6}  {s['note']}:{s['line']}   ({s['heading']})")
        print(f"    one record would hold it:  {suggest(name)}")
        print()
    if len(real) > args.top:
        print(f"…and {len(real) - args.top} more. Ask for them with --top {len(real)}.")

    # A topic named the same way in a handful of notes, which the words above may have
    # missed because each note writes it differently.
    by_key: dict[str, set[str]] = {}
    for s in big:
        if len(s["key"]) >= 4:
            by_key.setdefault(s["key"], set()).add(s["note"])
    named = {k: v for k, v in by_key.items()
             if 2 <= len(v) <= args.everywhere and not TEMPLATE_HEADING.search(k)}
    already = {big[i]["key"] for g in real for i in g}
    left = sorted(((k, v) for k, v in named.items() if k not in already),
                  key=lambda kv: (-len(kv[1]), kv[0]))
    if left:
        print(f"\nAlso: {len(left)} heading(s) that several notes use, each writing it its own way.")
        print("Worth a record if the notes mean the same thing by them:\n")
        for k, v in left[:args.top]:
            print(f"    {len(v)} notes   {k}")
            for n in sorted(v)[:3]:
                print(f"              {n}")
    return 0


def suggest(name: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "-", base_key(name)).strip("-")[:40]
    return f"![[{key}#Definition]]"


def body_of(text: str, heading: str) -> tuple[int, int, int, str] | None:
    """The lines a heading owns: itself, then everything down to the next one as high."""
    hs = headings_of(text)
    want = base_key(heading)
    lines = text.split("\n")
    for n, (level, title, line) in enumerate(hs):
        if base_key(title) != want:
            continue
        end = len(lines)
        for level2, _, line2 in hs[n + 1:]:
            if level2 <= level:
                end = line2
                break
        return line, end, level, "\n".join(lines[line + 1:end]).strip("\n")
    return None


def cmd_adopt(args) -> int:
    if "#" not in args.frm:
        print('kb adopt: --from wants "note path#heading".')
        return 2
    note_rel, heading = args.frm.rsplit("#", 1)
    note = VAULT / note_rel
    if not note.exists():
        print(f"No note at {note_rel}")
        return 1
    text = read(note)
    found = body_of(text, heading)
    if not found:
        print(f"{note_rel} has no heading “{heading}”.")
        return 1
    at, end, level, body = found
    if not body.strip():
        print(f"“{heading}” in {note_rel} has nothing under it.")
        return 1
    if EMBED.search(body) and not args.force:
        inner = ", ".join(m.group(0) for m in EMBED.finditer(body))
        print(f"Careful: that passage already embeds something ({inner}).")
        print("A picture still resolves from a record, but read it first. Pass --force when you have.")
        return 1

    field = args.field
    if field not in FIELDS:
        print(f"--field wants one of: {', '.join(FIELDS)}")
        return 2

    rid = args.id
    rec_path = record_path(rid)
    existing = Record(rec_path, read(rec_path)) if rec_path.exists() else None
    held = (existing.fields.get(field, "") if existing else "").strip()
    same = held and squeeze(held) == squeeze(body)
    to_merge = bool(held) and not same

    print(f"From   {note_rel}  ·  “{heading}”  ({len(body)} characters)")
    print(f"To     {rel(rec_path)}  ·  {field}" + ("  (the record is new)" if not existing else ""))
    if same:
        print("       the record already holds exactly these words; nothing is added.")
    elif to_merge:
        print(f"       “{field}” is already written, and differently, so this goes under")
        print("       “To merge” with a line saying where it came from. Nothing is overwritten.")
    print(f"Then   the passage in the note becomes   ![[{rid}#{field}]]")
    print()
    if args.dry:
        print("Dry run: nothing written. Add --apply to do it.")
        print("\nThe words that would move:\n")
        print(body)
        return 0

    # Everything that is about to change, copied first.
    backup = back_up([note] + ([rec_path] if existing else []), f"adopt {rid}#{field} from {args.frm}")
    made_record = existing is None

    try:
        if made_record:
            rec_path.parent.mkdir(parents=True, exist_ok=True)
            rec_path.write_text(TEMPLATE.format(
                id=rid,
                title=args.title or heading,
                area=rid.split(".")[0] if "." in rid else "",
                aliases=", ".join(as_list(args.aliases) or [heading.lower()]),
                today=dt.date.today().isoformat(),
            ), encoding="utf-8")
            note_made(backup, rec_path)

        record_text = read(rec_path)
        if same:
            pass
        elif to_merge:
            stamp = dt.date.today().isoformat()
            add = (f"\n\n**From {note_rel} · “{heading}”, {stamp}.** The field above says this"
                   f" differently; neither has been dropped.\n\n{body}")
            record_text = put_in_field(record_text, "To merge", add, append=True)
        else:
            record_text = put_in_field(record_text, field, body, append=False)
        rec_path.write_text(record_text, encoding="utf-8")

        # The passage is replaced only once the record has the words.
        check = Record(rec_path, read(rec_path))
        landed = check.fields.get("To merge" if to_merge else field, "")
        if squeeze(body) not in squeeze(landed):
            raise RuntimeError("the record does not hold those words exactly after writing")

        lines = text.split("\n")
        embed = f"![[{rid}#{field}]]"
        new = lines[:at + 1] + ["", embed, ""] + lines[end:]
        note.write_text("\n".join(new), encoding="utf-8")

        after = read(note)
        if embed not in after:
            raise RuntimeError("the embed is not in the note after writing")
        if not body_of(after, heading):
            raise RuntimeError("the heading is gone from the note after writing")
    except Exception as e:  # noqa: BLE001 - anything at all puts the files back
        back = restore(backup)
        print(f"Nothing was changed: {e}")
        print(f"Put back: {', '.join(back) or 'nothing had changed yet'}")
        print(f"Backup kept at {backup}")
        return 1

    print(f"Done. {rel(rec_path)} holds the words; {note_rel} reads them.")
    print(f"Backup: {backup}")
    print(f"Undo:   python3 {Path(__file__).name} undo")
    print("Now run: kb check, then reload Obsidian to see the page.")
    return 0


def put_in_field(text: str, field: str, body: str, append: bool) -> str:
    """Write a field's body, keeping every other line of the record as it was."""
    lines = text.split("\n")
    live = open_lines(lines)
    at = None
    for i, line in enumerate(lines):
        if not live[i]:
            continue
        m = re.match(r"^ {0,3}(#{2,6})[ \t]+(.*?)[ \t]*#*[ \t]*$", line)
        if m and m.group(2).strip().lower() == field.lower():
            at = i
            break
    if at is None:
        # The field is not in this record: it is added at the end, in the proper order.
        return text.rstrip("\n") + f"\n\n## {field}\n\n{body.strip()}\n"
    end = len(lines)
    for i in range(at + 1, len(lines)):
        if live[i] and re.match(r"^ {0,3}#{1,6}[ \t]+\S", lines[i]):
            end = i
            break
    had = "\n".join(lines[at + 1:end]).strip("\n")
    fresh = (had.rstrip() + body) if append and had.strip() else body.strip()
    return "\n".join(lines[:at + 1] + ["", fresh.strip("\n"), ""] + lines[end:])


def history() -> list[tuple[str, str]]:
    if not HISTORY.exists():
        return []
    out = []
    for line in read(HISTORY).splitlines():
        if not line.strip():
            continue
        name, _, what = line.partition("\t")
        out.append((name.strip(), what.strip()))
    return out


def cmd_undo(args) -> int:
    done = history()
    undone = {w.removeprefix("undone ") for _, w in done if w.startswith("undone ")}
    if args.list:
        if not done:
            print("Nothing has been written yet.")
            return 0
        for name, what in done:
            if what.startswith("undone "):
                continue
            mark = "  (undone)" if name in undone else ""
            print(f"{name}  {what}{mark}")
        print(f"\nAll of them are in {BACKUPS}.")
        return 0

    backup = None
    if args.backup:
        backup = Path(args.backup) if "/" in args.backup else BACKUPS / args.backup
    else:
        for name, what in reversed(done):
            if what.startswith("undone ") or name in undone:
                continue
            backup = BACKUPS / name
            break
    if not backup or not (backup / "plan.json").exists():
        print("Nothing to undo.")
        print(f"The backups are in {BACKUPS}; name one with --backup, or list them with --list.")
        return 1
    plan = json.loads(read(backup / "plan.json"))
    print(f"Undoing: {plan['what']}  ({plan['when']})")
    if args.dry:
        print("Would put back: " + (", ".join(plan["files"]) or "nothing"))
        if plan.get("made"):
            print("Would move into the backup: " + ", ".join(plan["made"]))
        return 0
    # What is being undone is itself copied first, so even an undo loses nothing. It is
    # kept out of the history, so undoing twice walks back two changes rather than fighting
    # with itself.
    keep = back_up([VAULT / r for r in plan["files"]], f"state before undoing {plan['what']}", remember=False)
    try:
        back = restore(backup)
    except RuntimeError as e:
        print(f"Nothing was changed: {e}")
        return 1
    with HISTORY.open("a", encoding="utf-8") as f:
        f.write(f"{backup.name}\tundone {backup.name}\n")
    print("Put back: " + (", ".join(back) or "nothing"))
    print(f"What it was before this undo: {keep}")
    return 0


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(prog="kb", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    subs = ap.add_subparsers(dest="cmd", required=True)

    f = subs.add_parser("find", help="what the base already says about something")
    f.add_argument("words", nargs="+")
    f.set_defaults(run=cmd_find)

    sh = subs.add_parser("show", help="a record, whole or one field of it")
    sh.add_argument("id")
    sh.add_argument("--field")
    sh.set_defaults(run=cmd_show)

    nw = subs.add_parser("new", help="an empty record from the template")
    nw.add_argument("id")
    nw.add_argument("--title")
    nw.add_argument("--area")
    nw.add_argument("--aliases")
    nw.add_argument("--dry", action="store_true")
    nw.set_defaults(run=cmd_new)

    ck = subs.add_parser("check", help="ids, fields, links and every embed in every book")
    ck.add_argument("--strict", action="store_true", help="a record no book reads is a problem")
    ck.set_defaults(run=cmd_check)

    ix = subs.add_parser("index", help="write who reads what back into each record")
    ix.add_argument("--dry", action="store_true")
    ix.set_defaults(run=cmd_index)

    rp = subs.add_parser("report", help="topics explained in more than one note")
    rp.add_argument("--term", help="look for one phrase instead")
    rp.add_argument("--top", type=int, default=25)
    rp.add_argument("--least", type=int, default=300, help="ignore sections shorter than this")
    rp.add_argument("--shared", type=int, default=10,
                    help="runs of seven words two passages must share to count as one topic")
    rp.add_argument("--like", type=float, default=0.22,
                    help="how much of the shorter passage the longer one must already say")
    rp.add_argument("--everywhere", type=int, default=8,
                    help="a phrase or heading in more than this many places is this vault's style, not a repeat")
    rp.set_defaults(run=cmd_report)

    ad = subs.add_parser("adopt", help="move a passage into a record, losslessly")
    ad.add_argument("--id", required=True)
    ad.add_argument("--field", default="Definition")
    ad.add_argument("--from", dest="frm", required=True, metavar='"note#heading"')
    ad.add_argument("--title")
    ad.add_argument("--aliases")
    ad.add_argument("--apply", action="store_true", help="do it; without this it is a dry run")
    ad.add_argument("--force", action="store_true", help="go on when the passage embeds something")
    ad.set_defaults(run=cmd_adopt)

    un = subs.add_parser("undo", help="put the last change back")
    un.add_argument("--backup", help="a backup folder's name, instead of the last change")
    un.add_argument("--list", action="store_true", help="every change made, newest last")
    un.add_argument("--dry", action="store_true")
    un.set_defaults(run=cmd_undo)

    args = ap.parse_args(argv)
    if args.cmd == "adopt":
        args.dry = not args.apply
    if not VAULT.exists():
        print(f"No vault at {VAULT}. Set STUDY_VAULT to point at it.")
        return 2
    return args.run(args)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
