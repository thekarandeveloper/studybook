// The pencil: a shape of a diagram redrawn as if by hand, still as lines.
//
// It was a filter once (feDisplacementMap), which paints the shape as pixels and shoves them
// about: soft and torn at the edges, worse the further in one zooms, and every shape painted
// again whenever the drawing moved. Here the outline itself is bent, so it is sharp at any
// size and costs what any other line costs.

type P = [number, number];
export interface Line { pts: P[]; closed: boolean }

/** How far apart the points of a bent line are, in the drawing's units. */
const STEP = 6;
/** How far a line strays. */
const STRAY = 0.45;
/** An open line comes back to its true end over this much, so an arrowhead sits right. */
const TAPER = 14;

/** A path's outline as points, or null for one that cannot be read. */
export function flatten(d: string): Line[] | null {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tok || !/^[Mm]$/.test(tok[0])) return null;
  const out: Line[] = [];
  let cur: Line | null = null;
  let x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = '', last = '';
  let cx = 0, cy = 0;
  let bad = false;
  const num = () => { const v = Number(tok[i++]); if (!Number.isFinite(v)) bad = true; return v; };
  // An arc's two flags may be written with nothing between them ("0 01 5 5").
  const flag = () => {
    const t = tok[i] ?? '';
    if (/^[01]./.test(t)) { tok[i] = t.slice(1); return t[0] === '1'; }
    return num() === 1;
  };
  const line = () => { if (!cur) { cur = { pts: [[x, y]], closed: false }; out.push(cur); } return cur; };
  const to = (nx: number, ny: number) => {
    const l = line(), n = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / STEP)), fx = x, fy = y;
    for (let k = 1; k <= n; k++) l.pts.push([fx + (nx - fx) * k / n, fy + (ny - fy) * k / n]);
    x = nx; y = ny;
  };
  const curve = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number) => {
    const l = line(), fx = x, fy = y;
    const n = Math.max(8, Math.ceil((Math.hypot(ax - fx, ay - fy) + Math.hypot(bx - ax, by - ay) + Math.hypot(nx - bx, ny - by)) / STEP));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      l.pts.push([u * u * u * fx + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * nx, u * u * u * fy + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * ny]);
    }
    x = nx; y = ny; cx = bx; cy = by;
  };
  while (i < tok.length && !bad) {
    if (/^[a-zA-Z]$/.test(tok[i])) cmd = tok[i++];
    else if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
    else if (/^[Zz]$/.test(cmd)) return null;
    const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0, c = cmd.toUpperCase();
    if (c === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; cur = null; }
    else if (c === 'L') to(ox + num(), oy + num());
    else if (c === 'H') to(ox + num(), y);
    else if (c === 'V') to(x, oy + num());
    else if (c === 'C') curve(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num());
    else if (c === 'S') {
      const ax = /[CS]/.test(last) ? 2 * x - cx : x, ay = /[CS]/.test(last) ? 2 * y - cy : y;
      curve(ax, ay, ox + num(), oy + num(), ox + num(), oy + num());
    } else if (c === 'Q' || c === 'T') {
      const qx = c === 'Q' ? ox + num() : /[QT]/.test(last) ? 2 * x - cx : x, qy = c === 'Q' ? oy + num() : /[QT]/.test(last) ? 2 * y - cy : y;
      const nx = ox + num(), ny = oy + num();
      curve(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, nx + (qx - nx) * 2 / 3, ny + (qy - ny) * 2 / 3, nx, ny);
      cx = qx; cy = qy;
    } else if (c === 'A') {
      const rx = Math.abs(num()), ry = Math.abs(num()), turn = num() * Math.PI / 180, large = flag(), sweep = flag(), nx = ox + num(), ny = oy + num();
      if (!rx || !ry) to(nx, ny);
      else {
        for (const p of arc(x, y, rx, ry, turn, large, sweep, nx, ny)) line().pts.push(p);
        x = nx; y = ny;
      }
    } else if (c === 'Z') { if (cur) { to(sx, sy); (cur as Line).closed = true; } x = sx; y = sy; cur = null; }
    else return null;
    last = c;
  }
  return bad || !out.length ? null : out;
}

/** An arc's points, after its start: the specification's own way from ends to centre. */
function arc(x1: number, y1: number, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, x2: number, y2: number): P[] {
  const cos = Math.cos(turn), sin = Math.sin(turn), hx = (x1 - x2) / 2, hy = (y1 - y2) / 2;
  const px = cos * hx + sin * hy, py = cos * hy - sin * hx;
  const grow = Math.sqrt(px * px / (rx * rx) + py * py / (ry * ry));
  if (grow > 1) { rx *= grow; ry *= grow; }
  const under = rx * rx * py * py + ry * ry * px * px;
  if (!under) return [[x2, y2]];
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under));
  const qx = k * rx * py / ry, qy = -k * ry * px / rx;
  const mx = cos * qx - sin * qy + (x1 + x2) / 2, my = sin * qx + cos * qy + (y1 + y2) / 2;
  const a = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - a;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(3, Math.ceil(Math.abs(by) * 5), Math.ceil(Math.abs(by) * Math.max(rx, ry) / STEP)), out: P[] = [];
  for (let i = 1; i <= n; i++) {
    const t = a + by * i / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t);
    out.push(i === n ? [x2, y2] : [mx + cos * ex - sin * ey, my + sin * ex + cos * ey]);
  }
  return out;
}

/** The outline of a shape written another way than as a path, as one; null for one with none. */
export function outline(name: string, at: (a: string) => string | null): string | null {
  const n = (a: string) => { const v = parseFloat(at(a) || '0'); return Number.isFinite(v) ? v : 0; };
  if (name === 'path') return at('d');
  if (name === 'line') return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
  if (name === 'polygon' || name === 'polyline') {
    const p = (at('points') || '').trim();
    return p ? `M${p}${name === 'polygon' ? 'Z' : ''}` : null;
  }
  if (name === 'circle' || name === 'ellipse') {
    const rx = n(name === 'circle' ? 'r' : 'rx'), ry = n(name === 'circle' ? 'r' : 'ry'), x = n('cx'), y = n('cy');
    return rx && ry ? `M${x - rx} ${y}A${rx} ${ry} 0 1 1 ${x + rx} ${y}A${rx} ${ry} 0 1 1 ${x - rx} ${y}Z` : null;
  }
  if (name === 'rect') {
    // A size given as a share of the drawing is a background, and stays as it is.
    if (/%/.test(`${at('width')}${at('height')}`)) return null;
    const x = n('x'), y = n('y'), w = n('width'), h = n('height');
    if (!w || !h) return null;
    const rx = Math.min(n('rx') || n('ry'), w / 2), ry = Math.min(n('ry') || n('rx'), h / 2);
    if (!rx || !ry) return `M${x} ${y}h${w}v${h}h${-w}Z`;
    const c = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
    return `M${x + rx} ${y}h${w - 2 * rx}${c(rx, ry)}v${h - 2 * ry}${c(-rx, ry)}h${2 * rx - w}${c(-rx, -ry)}v${2 * ry - h}${c(rx, -ry)}Z`;
  }
  return null;
}

/** The outline bent as a hand would draw it, the same every time for the same `seed`. */
export function sketch(d: string, seed = 0): string | null {
  const lines = flatten(d);
  if (!lines) return null;
  const s = seed * 1.7;
  const at = (v: number) => String(Math.round(v * 100) / 100);
  return lines.map(l => {
    // How far along each point is, to hold an open line's ends where they were.
    const run = [0];
    for (let i = 1; i < l.pts.length; i++) run.push(run[i - 1] + Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]));
    const all = run[run.length - 1];
    const pts = l.pts.map(([x, y], i) => {
      const k = STRAY * (l.closed ? 1 : Math.min(1, run[i] / TAPER, (all - run[i]) / TAPER));
      const dx = 0.65 * Math.sin(y * 0.061 + x * 0.023 + s) + 0.35 * Math.sin(y * 0.137 - x * 0.031 + s * 2.3);
      const dy = 0.65 * Math.sin(x * 0.057 - y * 0.019 + s * 1.3) + 0.35 * Math.sin(x * 0.129 + y * 0.037 + s * 3.1);
      return `${at(x + k * dx)} ${at(y + k * dy)}`;
    });
    if (l.closed) pts.pop();
    return `M${pts.join('L')}${l.closed ? 'Z' : ''}`;
  }).join('');
}
