// The book in a window of its own, floating over whatever else is on the screen.
//
// Obsidian can put any tab in a window of its own; what it cannot do is keep that window
// above other applications. That is the window's own doing, and a plugin can ask for it
// through the same door `shot.ts` photographs the page through: Electron's own handle on
// the window this code is running in. Everything here answers false or null when that door
// is shut (Obsidian on a phone, a build without it), and the book is then an ordinary
// window that the next application covers.
//
// On a Mac a full-screen application takes a desktop of its own, and an ordinary window
// never shows over it. Two things together make the book show anyway: the highest "always
// on top" level, and being told it belongs to every desktop, full-screen ones included.

/** What Electron hands back for a window. Only what is used here is named. */
interface NativeWindow {
  setAlwaysOnTop(on: boolean, level?: string): void;
  isAlwaysOnTop(): boolean;
  setVisibleOnAllWorkspaces(on: boolean, opts?: { visibleOnFullScreen?: boolean; skipTransformProcessType?: boolean }): void;
  getBounds(): Bounds;
  setResizable(on: boolean): void;
  setAspectRatio(ratio: number): void;
  setWindowButtonVisibility?(on: boolean): void;
  setMinimumSize(width: number, height: number): void;
  setBounds(bounds: Partial<Bounds>): void;
  isDestroyed(): boolean;
  webContents?: { setBackgroundThrottling(on: boolean): void };
}

export interface Bounds { x: number; y: number; width: number; height: number }

function required<T>(win: Window, mod: string): T | null {
  const req = (win as unknown as { require?: (m: string) => unknown }).require;
  if (typeof req !== 'function') return null;
  try {
    return req(mod) as T;
  } catch {
    return null;
  }
}

/** The window this page is in, as the system knows it. Asked through the page's own
 *  `require`, so a floating window is handed itself and not the main window. */
export function nativeWindow(win: Window): NativeWindow | null {
  const e = required<Record<string, { getCurrentWindow?: () => NativeWindow }>>(win, 'electron');
  const remote = e?.remote || (e as unknown as { getCurrentWindow?: () => NativeWindow });
  try {
    const native = remote?.getCurrentWindow?.() || null;
    return native && !native.isDestroyed() ? native : null;
  } catch {
    return null;
  }
}

/** Whether a window can be kept on top at all. */
export function canFloat(win: Window): boolean {
  return !!nativeWindow(win);
}

/** Keep this window over every other application, full-screen ones included, or stop.
 *  Returns whether it is pinned now. */
export function pin(win: Window, on: boolean): boolean {
  const native = nativeWindow(win);
  if (!native) return false;
  try {
    // 'screen-saver' is the level above a full-screen application; the ordinary 'floating'
    // level sits under one, which is the half of this that people notice is missing.
    native.setAlwaysOnTop(on, 'screen-saver');
    native.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: true, skipTransformProcessType: true });
    // A window the system thinks is hidden has its timers slowed to a crawl and its frames
    // stopped: a book floating over a full-screen editor is exactly that window, and the
    // page would turn once a second.
    native.webContents?.setBackgroundThrottling(!on);
    return on;
  } catch {
    return false;
  }
}

/** The size the floating book opens at: one page read comfortably beside an editor. */
export const FLOAT_SIZE = { width: 402, height: 508 };

/** The smallest it can be made: still a page, with the whole bar fitting under it. */
export const FLOAT_MIN = { width: 238, height: 301 };

/** Room left between the floating book and the corner of the screen. */
const CORNER_GAP = 24;

/**
 * Where the floating book opens: the bottom right of the screen the pointer is on, clear of
 * the Dock and the menu bar. Null when the system cannot be asked; Obsidian then places the
 * window itself.
 */
export function corner(win: Window, size = FLOAT_SIZE): Bounds | null {
  type Rect = { x: number; y: number; width: number; height: number };
  const e = required<Record<string, { screen?: {
    getCursorScreenPoint(): { x: number; y: number };
    getDisplayNearestPoint(p: { x: number; y: number }): { workArea: Rect };
  } }>>(win, 'electron');
  const screen = e?.remote?.screen;
  if (!screen) return null;
  try {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    return {
      x: Math.round(area.x + area.width - size.width - CORNER_GAP),
      y: Math.round(area.y + area.height - size.height - CORNER_GAP),
      width: size.width,
      height: size.height,
    };
  } catch {
    return null;
  }
}

/**
 * The window put at its opening size in the bottom right corner of the screen it is on,
 * by the window itself. Obsidian takes the size a floating window is asked for as no more
 * than a suggestion, and has been seen to open it at 600 × 600 wherever it liked.
 */
export function toCorner(win: Window): void {
  const native = nativeWindow(win);
  const at = corner(win);
  if (!native || !at) return;
  try {
    native.setBounds(at);
  } catch {
    // It stays where Obsidian put it.
  }
}

/** Any size the reader wants it, down to `FLOAT_MIN`. Obsidian gives its windows a
 *  floor sized for an editor with its sidebars, far larger than a page beside some code. */
export function resizable(win: Window): void {
  const native = nativeWindow(win);
  if (!native) return;
  try {
    native.setResizable(true);
    native.setMinimumSize(FLOAT_MIN.width, FLOAT_MIN.height);
  } catch {
    // An Electron without these keeps the floor it had; the window still resizes above it.
  }
}

/**
 * The window the shape of the page it shows, at whatever size: dragged wider it grows taller
 * with it, so there is never a band of desk beside the page or under it. Fitted once now,
 * keeping its width, and held to that shape from then on.
 */
export function fitTo(win: Window, ratio: number): void {
  const native = nativeWindow(win);
  if (!native || !(ratio > 0.2 && ratio < 5)) return;
  try {
    native.setAspectRatio(ratio);
    const b = native.getBounds();
    const height = Math.round(b.width / ratio);
    // Grown or shrunk from its bottom edge, which is the one kept clear of the Dock.
    if (Math.abs(height - b.height) > 1) native.setBounds({ x: b.x, y: b.y + b.height - height, width: b.width, height });
  } catch {
    // Without it the window keeps the shape it is given, and the page sits centred in it.
  }
}

/** The system's own close, minimise and zoom buttons, on a Mac: shown with the rest of the
 *  controls while the pointer is over the window, and gone with them when it is not. */
export function systemButtons(win: Window, on: boolean): void {
  try {
    nativeWindow(win)?.setWindowButtonVisibility?.(on);
  } catch {
    // Elsewhere there are none to hide.
  }
}

/** Any shape again: for a window that is no longer only the book. */
export function unfit(win: Window): void {
  try {
    nativeWindow(win)?.setAspectRatio(0);
  } catch {
    // Nothing was held.
  }
}

/** Whether the pointer is over this window, asked of the system. The page cannot always
 *  say: over the strip a window is dragged by, or over its own buttons, the page hears
 *  nothing and believes the pointer has left. Null when the system cannot be asked. */
export function cursorInside(win: Window): boolean | null {
  const e = required<Record<string, { screen?: { getCursorScreenPoint(): { x: number; y: number } } }>>(win, 'electron');
  const screen = e?.remote?.screen;
  const native = nativeWindow(win);
  if (!screen || !native) return null;
  try {
    const p = screen.getCursorScreenPoint();
    const b = native.getBounds();
    return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  } catch {
    return null;
  }
}
