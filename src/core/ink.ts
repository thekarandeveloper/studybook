// Ink: pen strokes, arrows and handwritten-style text drawn anywhere on a page.
//
// A page reflows (a bigger font, a narrower pane, an edit above), so ink cannot be pinned
// to a page position. Each drawing is pinned to the paragraph it was started on instead,
// and measured from that paragraph's top-left corner in ems of the reading font. When the
// text moves, the drawing moves with its paragraph, and grows with the font.
//
// The paragraph is found again by the first words of its text, so an edit elsewhere in
// the note does not move a drawing onto the wrong paragraph. Like highlights, ink lives in
// the plugin's data; the note is never written to.

export type InkKind = 'pen' | 'arrow' | 'text';
export type InkColor = 'yellow' | 'red' | 'blue' | 'ink' | 'green';
export const INK_COLORS: InkColor[] = ['yellow', 'red', 'blue', 'ink', 'green'];

export interface Ink {
  id: string;
  kind: InkKind;
  color: InkColor;
  /** The paragraph it is pinned to: its place among the note's blocks, and its first words. */
  block: { i: number; q: string };
  /** x, y, x, y… in ems from the paragraph's top-left corner. */
  pts: number[];
  text?: string;
  created: number;
}

export type InkStore = Record<string, Ink[]>;

const SAMPLE = 48;

export function sample(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, SAMPLE);
}

/** Which block an ink belongs to now: the one with its first words nearest its old place. */
export function findBlock(samples: string[], anchor: { i: number; q: string }): number {
  let best = -1;
  samples.forEach((s, i) => {
    if (s === anchor.q && (best < 0 || Math.abs(i - anchor.i) < Math.abs(best - anchor.i))) best = i;
  });
  if (best >= 0) return best;
  // The paragraph's words changed: keep its old place, if there is still a block there.
  return anchor.i < samples.length ? anchor.i : -1;
}

/** Points closer together than `min` (ems) are dropped; what is left is rounded. */
export function thin(pts: number[], min = 0.06): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    const n = out.length;
    if (n >= 2 && Math.hypot(x - out[n - 2], y - out[n - 1]) < min && i < pts.length - 2) continue;
    out.push(Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  }
  return out;
}

const r = (v: number) => Math.round(v * 1000) / 1000;

/** A pen stroke as a smooth curve through its points (quadratics through the midpoints). */
export function penPath(pts: number[]): string {
  if (pts.length < 2) return '';
  if (pts.length < 6) {
    const [x0, y0] = pts;
    const x1 = pts[pts.length - 2], y1 = pts[pts.length - 1];
    return `M${r(x0)},${r(y0)} L${r(x1 + (x1 === x0 && y1 === y0 ? 0.01 : 0))},${r(y1)}`;
  }
  let d = `M${r(pts[0])},${r(pts[1])}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2;
    d += ` Q${r(pts[i])},${r(pts[i + 1])} ${r(mx)},${r(my)}`;
  }
  d += ` L${r(pts[pts.length - 2])},${r(pts[pts.length - 1])}`;
  return d;
}

/** An arrow as a hand draws one: a shaft with a slight bow, and two strokes for the head. */
export function arrowPaths(x0: number, y0: number, x1: number, y1: number): { shaft: string; head: string } {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 0.001;
  const nx = -dy / len, ny = dx / len;
  const bow = Math.min(0.6, len * 0.05);
  const cx = x0 + dx / 2 + nx * bow, cy = y0 + dy / 2 + ny * bow;
  // The head points along the end of the curve, not along the straight line.
  const ang = Math.atan2(y1 - cy, x1 - cx);
  const h = Math.min(0.9, Math.max(0.45, len * 0.22));
  const a1 = ang + Math.PI - 0.5, a2 = ang + Math.PI + 0.45;
  return {
    shaft: `M${r(x0)},${r(y0)} Q${r(cx)},${r(cy)} ${r(x1)},${r(y1)}`,
    head: `M${r(x1 + Math.cos(a1) * h)},${r(y1 + Math.sin(a1) * h)} L${r(x1)},${r(y1)} L${r(x1 + Math.cos(a2) * h)},${r(y1 + Math.sin(a2) * h)}`,
  };
}

export function newInkId(now = Date.now()): string {
  return 'i' + now.toString(36) + Math.random().toString(36).slice(2, 6);
}
