// The book in a window of its own, floating over whatever else is on the screen.
//
// Obsidian can put any tab in a window of its own; what it cannot do is keep that window
// above other applications. That is the window's own doing, and a plugin can ask for it
// through the same door `shot.ts` photographs the page through: Electron's own handle on
// the window this code is running in. Everything here answers false or null when that door
// is shut (Obsidian on a phone, a build without it), and the book is then an ordinary
// window that the next application covers.
//
// On a Mac a full-screen application takes a desktop of its own, and since macOS 10.14 a
// window shows on another application's full-screen desktop only if all of this holds:
//
//   - it is at the highest "always on top" level, the one above full-screen applications;
//   - it may join every desktop, full-screen ones included ("full-screen auxiliary"), and is
//     not itself a window that can go full screen, which is the opposite behaviour and wins;
//   - its application is an accessory (no Dock icon) at the moment it says so. Electron
//     makes the application one for that call by hiding the Dock icon; passing
//     `skipTransformProcessType` skips exactly this, and the book then stays behind on its
//     own desktop, which is what it used to do.
//
// The Dock icon is then put back, and the window keeps its place over full-screen
// applications. Where a Mac will not keep it there that way, `keepDock: false` leaves
// Obsidian an accessory for as long as the book floats: no Dock icon and no menu bar, until
// the book goes back, when both return.

/** What Electron hands back for a window. Only what is used here is named. */
interface NativeWindow {
  setAlwaysOnTop(on: boolean, level?: string, relativeLevel?: number): void;
  setFullScreenable?(on: boolean): void;
  isVisibleOnAllWorkspaces?(): boolean;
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

/** Electron's own application, for putting Obsidian's Dock icon back. */
interface ElectronApp {
  setActivationPolicy?(policy: 'regular' | 'accessory' | 'prohibited'): void;
  dock?: { show(): Promise<void> | void; isVisible?(): boolean };
}
function appOf(win: Window): ElectronApp | null {
  return required<{ remote?: { app?: ElectronApp } }>(win, 'electron')?.remote?.app ?? null;
}

/** Whether Obsidian is in the Dock now; null when the system cannot be asked. */
function inDock(win: Window): boolean | null {
  try {
    return appOf(win)?.dock?.isVisible?.() ?? null;
  } catch {
    return null;
  }
}

/** When the Dock icon was last put back. Electron ignores hiding it again within a second of
 *  that (two quick turns leave a second Dock icon behind), so pinning waits that second out. */
let dockShown = 0;

/** Obsidian back in the Dock, if it is out of it. Set straight on the application rather
 *  than through `dock.show()`, which hands the focus to the Dock and takes it back a second
 *  later — from whatever the reader has gone on to type in by then. */
function showDock(win: Window) {
  const app = appOf(win);
  if (!app || inDock(win) !== false) return;
  try {
    if (app.setActivationPolicy) app.setActivationPolicy('regular');
    else void app.dock?.show();
    dockShown = Date.now();
  } catch {
    // It comes back when Obsidian is next started.
  }
}

/** Keep this window over every other application, full-screen ones included, or stop.
 *  Returns whether it is pinned now. With `keepDock`, Obsidian's Dock icon is put back
 *  straight after; without it, Obsidian stays out of the Dock until `pin(win, false)`. */
export function pin(win: Window, on: boolean, keepDock = true): boolean {
  const native = nativeWindow(win);
  if (!native) return false;
  try {
    // A window the system thinks is hidden has its timers slowed to a crawl and its frames
    // stopped: a book floating over a full-screen editor is exactly that window, and the
    // page would turn once a second.
    native.webContents?.setBackgroundThrottling(!on);
    if (!on) {
      native.setAlwaysOnTop(false);
      native.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: false, skipTransformProcessType: true });
      native.setFullScreenable?.(true);
      showDock(win);
      return false;
    }
    // A window that can go full screen is the primary window of a full-screen desktop, and
    // macOS will not also let it be a guest on another one.
    native.setFullScreenable?.(false);
    // 'screen-saver' is the level above a full-screen application; the ordinary 'floating'
    // level sits under one.
    native.setAlwaysOnTop(true, 'screen-saver', 1);
    const join = () => {
      if (native.isDestroyed()) return;
      // No `skipTransformProcessType`: the Dock icon goes for this call, which is what lets
      // the window onto other applications' full-screen desktops at all.
      native.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      // Back in the Dock once the system has taken the window as one for every desktop: the
      // change of kind is made in the background, so it is waited for, not assumed.
      if (!keepDock) return;
      let tries = 0;
      const back = () => {
        if (inDock(win) === false) { showDock(win); return; }
        if (++tries < 12) win.setTimeout(back, 200);
      };
      win.setTimeout(back, 300);
    };
    const wait = 1100 - (Date.now() - dockShown);
    if (wait > 0) win.setTimeout(join, wait); else join();
    return true;
  } catch {
    return false;
  }
}

/** What the system says of a pinned window, for the floating book's trace. */
export function pinState(win: Window): Record<string, boolean | null> {
  const native = nativeWindow(win);
  try {
    return {
      onTop: native?.isAlwaysOnTop() ?? null,
      allDesktops: native?.isVisibleOnAllWorkspaces?.() ?? null,
      inDock: inDock(win),
    };
  } catch {
    return {};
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
