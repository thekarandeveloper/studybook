// Pictures in answers, in the vault's own figure style.
//
// An answer that needs a picture carries one as a fenced block, ```figure, holding a small
// JSON description: which shape, a title, a few labelled items. This file turns that into
// an SVG in the same house style as the figures in the notes (scripts/figures/figlib.py),
// so a picture from Ask and a picture in the book look like one book. The model never
// draws: it says what to show, and the shapes know how.
//
// Pure: a string in, a string out. The reader mounts the SVG; nothing here touches a DOM.

const FONT = "-apple-system, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'SF Mono', Menlo, Consolas, monospace";
const P = '#5B3FD9';
const INK = '#1D1D1F';
const MUTED = '#636366';
const HAIR = '#C7C7CC';
const FILL = '#FFFFFF';
const LAV = '#E4DCFF';
const RED = '#C8304B';
const GREEN = '#2E9A5B';
const ORANGE = '#D9822B';
const W = 300;
const PAD = 18;
const INNER = W - PAD * 2;

export type FigureKind = 'chain' | 'steps' | 'layers' | 'grid' | 'timeline' | 'cells' | 'compare' | 'tree';
const KINDS: FigureKind[] = ['chain', 'steps', 'layers', 'grid', 'timeline', 'cells', 'compare', 'tree'];

export interface FigureItem {
  label: string;
  note?: string;
  on?: boolean;
  /** A tree line: 'on' the subject, 'dim' background. */
  mark?: string;
  /** A compare side's one short line of code. */
  code?: string;
}

export interface Figure {
  kind: FigureKind;
  title: string;
  foot?: string;
  items: FigureItem[];
  cols?: number;
  /** cells: an arrow from one slot to another, under the row. */
  arrow?: { from: number; to: number; label?: string };
  good?: FigureItem;
  bad?: FigureItem;
  /** tree: the things worth saying under it. */
  notes?: string[];
}

/**
 * What the model is told, once, in the instructions of every ask that can answer with a
 * picture. Short, because it is sent with each new session.
 */
export const FIGURE_RULES = [
  'PICTURES. When a picture says it faster than words (an order, a flow, layers, a before and',
  'after, values in slots, a layout), or they ask to see it (visual, diagram, graph, dikhao),',
  'put ONE figure after the words: a fenced block whose language is `figure`, holding JSON:',
  '{"kind":"cells","title":"Int8 has 256 slots","items":[{"label":"-128"},{"label":"…"},',
  '{"label":"127","on":true}],"arrow":{"from":2,"to":0,"label":"+1 wraps round"},"foot":"…"}',
  'kind is one of: chain (2-3 boxes in a row), steps (2-6, numbered, an order), layers (2-5',
  'stacked), grid (2-6 side by side, "cols" 2 or 3), timeline (2-4 moments), cells (2-8 slots:',
  'an array, memory, a counter; "arrow" optional), compare ({"good":{"label","note","code"},',
  '"bad":{…}} instead of items), tree (items {"label":"├ Views/","mark":"on"|"dim"}).',
  'An item is {"label" at most 16 characters, "note" at most 28, "on":true for the one that',
  'matters}. Title at most 46 characters, sentence case. No figure is better than a weak one.',
].join('\n');

/** Whether a question asks to be shown rather than told. */
export function wantsPicture(question: string): boolean {
  return /\b(visual(ly|ise|ize)?|diagram|graph|chart|picture|image|draw|sketch|figure|illustrat\w*|dikha\w*|bana\s*ke|banakar|baakar|show me)\b/i.test(question);
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

function item(v: unknown): FigureItem | null {
  if (typeof v === 'string' || typeof v === 'number') return { label: String(v) };
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const label = str(o.label ?? o.name ?? o.text ?? o.value ?? o.head);
  if (!label) return null;
  return { label, note: str(o.note ?? o.under ?? o.sub) || undefined, on: o.on === true, mark: str(o.mark) || undefined, code: str(o.code) || undefined };
}

/** The JSON in a ```figure block, read forgivingly. Null when it is not a figure at all. */
export function parseFigure(src: string): Figure | null {
  let raw: unknown;
  try { raw = JSON.parse(src.trim()); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = str(o.kind ?? o.type) as FigureKind;
  if (!KINDS.includes(kind)) return null;
  const items = (Array.isArray(o.items) ? o.items : Array.isArray(o.lines) ? o.lines : [])
    .map(item).filter((x): x is FigureItem => !!x);
  const fig: Figure = { kind, title: str(o.title), foot: str(o.foot) || undefined, items };
  if (typeof o.cols === 'number') fig.cols = o.cols;
  const a = o.arrow as Record<string, unknown> | undefined;
  if (a && typeof a.from === 'number' && typeof a.to === 'number') fig.arrow = { from: a.from, to: a.to, label: str(a.label) || undefined };
  if (kind === 'compare') {
    fig.good = item(o.good) ?? undefined;
    fig.bad = item(o.bad) ?? undefined;
    if (!fig.good || !fig.bad) return null;
  } else if (items.length < 2) return null;
  if (Array.isArray(o.notes)) fig.notes = o.notes.map(str).filter(Boolean);
  return fig;
}

// ── the marks ─────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A label cut to its room: a model's answer cannot be sent back to be shortened. */
const clip = (s: string | undefined, n: number) => { const t = (s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function t(x: number, y: number, s: string, size = 10.5, w = 400, fill = INK, anchor = 'start'): string {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
}
function mono(x: number, y: number, s: string, size = 10, fill = INK, anchor = 'start', w = 400): string {
  return `<text x="${x}" y="${y}" font-family="${MONO}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
}
function box(x: number, y: number, w: number, h: number, fill = FILL, stroke = HAIR, r = 10): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
}
function num(x: number, y: number, n: string): string {
  return `<circle cx="${x}" cy="${y}" r="8" fill="${P}"/>${t(x, y + 3.3, n, 9, 700, '#FFFFFF', 'middle')}`;
}
function wrap(s: string, n: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > n) { out.push(line); line = word; } else line = `${line} ${word}`.trim();
  }
  if (line) out.push(line);
  return out;
}

/** The figure as an SVG string. `uid` keeps arrowheads apart when several are on a page. */
export function figureSvg(f: Figure, uid = 'f'): string {
  const ar = `${uid}-ar`, ao = `${uid}-ao`;
  const arrow = (x1: number, y1: number, x2: number, y2: number) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#AEAEB2" stroke-width="1.4" marker-end="url(#${ar})"/>`;
  let body = '';
  let h = 0;
  const items = f.items;
  switch (f.kind) {
    case 'chain': {
      const list = items.slice(0, 3);
      const gap = 16, bw = (INNER - gap * (list.length - 1)) / list.length;
      list.forEach((it, i) => {
        const x = PAD + i * (bw + gap);
        body += box(x, 46, bw, 44, it.on ? LAV : FILL, it.on ? P : HAIR);
        body += t(x + bw / 2, 65, clip(it.label, list.length === 3 ? 14 : 22), 11, 700, it.on ? P : INK, 'middle');
        body += t(x + bw / 2, 80, clip(it.note, list.length === 3 ? 20 : 30), 9.5, 400, MUTED, 'middle');
        if (i) body += arrow(x - gap + 3, 68, x - 3, 68);
      });
      h = 104;
      break;
    }
    case 'steps': {
      const list = items.slice(0, 6);
      const y0 = 54, pitch = 40, last = y0 + (list.length - 1) * pitch;
      body += `<line x1="${PAD + 10}" y1="${y0}" x2="${PAD + 10}" y2="${last}" stroke="${HAIR}" stroke-width="2"/>`;
      list.forEach((it, i) => {
        const y = y0 + i * pitch;
        body += num(PAD + 10, y, String(i + 1));
        body += t(PAD + 28, y + 4, clip(it.label, 34), 11, 700, it.on ? P : INK);
        if (it.note) body += t(PAD + 28, y + 19, clip(it.note, 42), 9.5, 400, MUTED);
      });
      h = last + 34;
      break;
    }
    case 'layers': {
      const list = items.slice(0, 5);
      const bh = 38, gap = 16;
      list.forEach((it, i) => {
        const y = 44 + i * (bh + gap);
        body += box(PAD, y, INNER, bh, it.on ? LAV : FILL, it.on ? P : HAIR);
        body += t(PAD + 14, y + 23, clip(it.label, 20), 11, 700, it.on ? P : INK);
        body += t(W - PAD - 14, y + 23, clip(it.note, 24), 9.5, 400, MUTED, 'end');
        if (i) body += arrow(W / 2, y - gap + 2, W / 2, y - 2);
      });
      h = 44 + list.length * (bh + gap) - gap + 14;
      break;
    }
    case 'grid': {
      const list = items.slice(0, 6);
      const cols = f.cols === 3 ? 3 : 2;
      const rows = Math.ceil(list.length / cols), gap = 12, bw = (INNER - gap * (cols - 1)) / cols, bh = 48;
      list.forEach((it, i) => {
        const x = PAD + (i % cols) * (bw + gap), y = 44 + Math.floor(i / cols) * (bh + gap);
        body += box(x, y, bw, bh, it.on ? LAV : FILL, it.on ? P : HAIR);
        body += t(x + bw / 2, y + 21, clip(it.label, cols === 3 ? 12 : 18), 10.5, 700, it.on ? P : INK, 'middle');
        wrap(clip(it.note, 44), cols === 3 ? 14 : 22).slice(0, 2)
          .forEach((line, k) => { body += t(x + bw / 2, y + 36 + k * 11, line, 9, 400, MUTED, 'middle'); });
      });
      h = 44 + rows * (bh + gap) - gap + 12;
      break;
    }
    case 'timeline': {
      const list = items.slice(0, 4);
      const y = 70, span = (W - PAD * 2 - 24) / Math.max(1, list.length - 1);
      body += `<line x1="${PAD + 6}" y1="${y}" x2="${W - PAD - 6}" y2="${y}" stroke="${HAIR}" stroke-width="2"/>`;
      list.forEach((it, i) => {
        const x = list.length === 1 ? W / 2 : PAD + 12 + i * span;
        body += num(x, y, String(i + 1));
        const head = wrap(clip(it.label, 22), 14);
        head.forEach((line, k) => { body += t(x, y + 26 + k * 12, line, 10.5, 700, it.on ? P : INK, 'middle'); });
        body += t(x, y + 26 + 12 * head.length, clip(it.note, 18), 9, 400, MUTED, 'middle');
      });
      h = 136;
      break;
    }
    case 'cells': {
      const list = items.slice(0, 8);
      const gap = 4, cw = (INNER - gap * (list.length - 1)) / list.length;
      const room = Math.max(3, Math.floor(cw / 6.6));
      const centre = (i: number) => PAD + i * (cw + gap) + cw / 2;
      // A note may spread over the slots beside it that have none, up to half way to the
      // next note, and onto a second line.
      const noted = list.map((it, i) => (it.note ? i : -1)).filter(i => i >= 0);
      let lines = 0;
      list.forEach((it, i) => {
        const x = PAD + i * (cw + gap);
        body += box(x, 46, cw, 34, it.on ? LAV : FILL, it.on ? P : HAIR, 6);
        body += mono(x + cw / 2, 67, clip(it.label, room), 10.5, it.on ? P : INK, 'middle', it.on ? 700 : 400);
        if (!it.note) return;
        const k = noted.indexOf(i);
        const left = k > 0 ? (centre(noted[k - 1]) + centre(i)) / 2 : PAD;
        const right = k < noted.length - 1 ? (centre(noted[k + 1]) + centre(i)) / 2 : W - PAD;
        const half = Math.min(centre(i) - left, right - centre(i));
        // The first and last note lean inwards rather than being cut at the edge.
        const edge = i === 0 ? 'start' : i === list.length - 1 ? 'end' : 'middle';
        const width = edge === 'middle' ? half * 2 : edge === 'start' ? right - x : x + cw - left;
        const words = wrap(clip(it.note, 40), Math.max(4, Math.floor(width / 4.8))).slice(0, 2);
        const tx = edge === 'start' ? x + 2 : edge === 'end' ? x + cw - 2 : x + cw / 2;
        words.forEach((line, n) => { body += t(tx, 94 + n * 11, clip(line, 40), 8.5, 400, MUTED, edge); });
        lines = Math.max(lines, words.length);
      });
      h = 104 + Math.max(0, lines - 1) * 11;
      const a = f.arrow;
      if (a && a.from >= 0 && a.to >= 0 && a.from < list.length && a.to < list.length && a.from !== a.to) {
        const cx = (i: number) => PAD + i * (cw + gap) + cw / 2;
        const x1 = cx(a.from), x2 = cx(a.to), top = lines ? 100 + (lines - 1) * 11 : 84;
        const dip = top + 30;
        body += `<path d="M${x1} ${top} C ${x1} ${dip}, ${x2} ${dip}, ${x2} ${top + 2}" fill="none" stroke="${ORANGE}" stroke-width="1.5" marker-end="url(#${ao})"/>`;
        if (a.label) body += t((x1 + x2) / 2, dip + 6, clip(a.label, 40), 10, 600, ORANGE, 'middle');
        h = dip + 16;
      }
      break;
    }
    case 'compare': {
      ([[f.good, GREEN], [f.bad, RED]] as const).forEach(([side, color], i) => {
        if (!side) return;
        const y = 48 + i * 76;
        body += box(PAD, y, INNER, 62);
        const cx = PAD + 20, cy = y + 22;
        body += i === 0
          ? `<path d="M${cx - 5} ${cy} L${cx - 1.5} ${cy + 3.6} L${cx + 5} ${cy - 4}" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`
          : `<g stroke="${color}" stroke-width="1.7" stroke-linecap="round"><line x1="${cx - 5}" y1="${cy - 5}" x2="${cx + 5}" y2="${cy + 5}"/><line x1="${cx + 5}" y1="${cy - 5}" x2="${cx - 5}" y2="${cy + 5}"/></g>`;
        body += t(PAD + 36, y + 26, clip(side.label, side.code ? 20 : 34), 11, 700, color);
        body += t(PAD + 36, y + 44, clip(side.note, 38), 9.5, 400, MUTED);
        if (side.code) body += mono(W - PAD - 14, y + 26, clip(side.code, 18), 9.5, MUTED, 'end');
      });
      h = 192;
      break;
    }
    case 'tree': {
      let y = 50;
      for (const ln of items.slice(0, 14)) {
        const fill = ln.mark === 'on' || ln.on ? P : ln.mark === 'dim' ? MUTED : INK;
        body += mono(PAD + 4, y, clip(ln.label, 40), 10.5, fill, 'start', fill === P ? 700 : 400);
        if (ln.note) body += t(W - PAD, y, clip(ln.note, 22), 9, 400, MUTED, 'end');
        y += 18;
      }
      y += 2;
      (f.notes || []).slice(0, 3).forEach((note, i) => {
        body += `<circle cx="${PAD + 12}" cy="${y + i * 17 - 4}" r="3" fill="${i === 0 ? P : MUTED}"/>`;
        body += t(PAD + 22, y + i * 17, clip(note, 46), 10);
      });
      h = y + (f.notes?.length ? Math.min(3, f.notes.length) * 17 : 0) + 6;
      break;
    }
  }
  if (f.foot) {
    h += 22;
    body += t(PAD, h - 8, clip(f.foot, 56), 10, 400, MUTED);
  }
  const head = (id: string, color: string) =>
    `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z" fill="${color}"/></marker>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" font-family="${FONT}">`
    + `<defs>${head(ar, '#AEAEB2')}${head(ao, ORANGE)}</defs>`
    + t(PAD, 26, clip(f.title, 50), 12.5, 700, INK)
    + body
    + '</svg>';
}
