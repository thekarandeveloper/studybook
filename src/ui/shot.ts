// A picture of one part of the page, for the question to carry.
//
// The window itself is photographed where the block sits, so what Claude sees is exactly
// what is on the paper: the diagram as drawn, the table as set, the handwriting face and
// all. When the window cannot be photographed (an Obsidian that does not hand its plugins
// that door), a diagram is still an SVG, and an SVG can be drawn into a canvas by itself,
// so at least the drawings survive. Anything else goes without a picture, and the words
// carry the question on their own.

import { joinPath, tempDir, writeFile } from '../core/claude.ts';

type Rect = { x: number; y: number; width: number; height: number };

function node<T>(mod: string): T | null {
  const req = (window as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    return req(mod) as T;
  } catch {
    return null;
  }
}

interface Capturer {
  webContents: { capturePage(r: Rect): Promise<{ toPNG(): Uint8Array; isEmpty(): boolean }> };
}

function currentWindow(): Capturer | null {
  const e = node<Record<string, { getCurrentWindow?: () => Capturer }>>('electron');
  const remote = e?.remote || (e as unknown as { getCurrentWindow?: () => Capturer });
  try {
    return remote?.getCurrentWindow?.() || null;
  } catch {
    return null;
  }
}

const PAD = 8;

async function fromWindow(el: HTMLElement): Promise<Uint8Array | null> {
  const win = currentWindow();
  if (!win?.webContents?.capturePage) return null;
  const r = el.getBoundingClientRect();
  const rect: Rect = {
    x: Math.max(0, Math.floor(r.left - PAD)),
    y: Math.max(0, Math.floor(r.top - PAD)),
    width: Math.min(Math.ceil(r.width + PAD * 2), window.innerWidth),
    height: Math.min(Math.ceil(r.height + PAD * 2), window.innerHeight),
  };
  if (rect.width < 8 || rect.height < 8) return null;
  try {
    const img = await win.webContents.capturePage(rect);
    if (!img || img.isEmpty?.()) return null;
    return img.toPNG();
  } catch {
    return null;
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// A drawing on its own: the svg is serialised with the colours it is drawn in, laid on
// white, and painted into a canvas at twice the size so its labels stay legible.
async function fromSvg(el: HTMLElement): Promise<Uint8Array | null> {
  const svg = el.matches('svg') ? (el as unknown as SVGSVGElement) : el.querySelector('svg');
  if (!svg) return null;
  const r = svg.getBoundingClientRect();
  const w = Math.ceil(r.width), h = Math.ceil(r.height);
  if (w < 8 || h < 8) return null;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const text = new XMLSerializer().serializeToString(copy);
  // The markup as bytes, then as base64: btoa alone cannot take anything but Latin-1, and
  // a diagram's labels are not.
  let latin = '';
  for (const b of new TextEncoder().encode(text)) latin += String.fromCharCode(b);
  const url = 'data:image/svg+xml;base64,' + btoa(latin);
  const img = new Image();
  const loaded = new Promise<boolean>(res => {
    img.onload = () => res(true);
    img.onerror = () => res(false);
  });
  img.src = url;
  if (!(await loaded)) return null;
  const canvas = createEl('canvas');
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL('image/png').split(',')[1];
  return data ? base64ToBytes(data) : null;
}

/** A png of this block, written where the CLI can read it. Null when there is none. */
export async function shotOf(el: HTMLElement): Promise<string | null> {
  const dir = tempDir();
  if (!dir) return null;
  const png = (await fromWindow(el)) || (await fromSvg(el));
  if (!png || png.length < 64) return null;
  const file = joinPath(dir, 'studybook-ask', `passage-${Date.now()}.png`);
  return writeFile(file, png) ? file : null;
}
