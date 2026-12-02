// Reading on colour: the book's name on its cover is set in the book's own colour, a tint
// of it or a shade of it, whichever reads best on the cover behind it.

type RGB = [number, number, number];

function rgb(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map(i => a[i] * t + b[i] * (1 - t)) as RGB;

/** How light a colour looks (WCAG relative luminance), 0 for black to 1 for white. */
export function luminance(c: RGB): number {
  const lin = (x: number) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: RGB, b: RGB): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const WHITE: RGB = [255, 255, 255];
const NIGHT: RGB = [11, 13, 26];

/** The cover behind the title: a third of the way down its gradient, and its middle. */
function behindTitle(c: RGB): RGB[] {
  return [mix(mix(c, WHITE, 0.92), c, 0.55), c];
}

/**
 * The colour to set the book's name in on its cover: of two tints and two shades of the
 * book's own colour, the one that stands out most from the cover where the name sits.
 */
export function coverInk(hex: string): { css: string; ratio: number } {
  const c = rgb(hex);
  if (!c) return { css: 'rgba(255, 255, 255, 0.9)', ratio: 0 };
  const candidates: RGB[] = [mix(c, WHITE, 0.3), mix(c, WHITE, 0.12), mix(c, NIGHT, 0.34), mix(c, NIGHT, 0.16)];
  let best = candidates[0], bestRatio = 0;
  for (const ink of candidates) {
    const r = Math.min(...behindTitle(c).map(bg => contrast(ink, bg)));
    if (r > bestRatio) { best = ink; bestRatio = r; }
  }
  return { css: `rgb(${best.map(Math.round).join(', ')})`, ratio: bestRatio };
}
