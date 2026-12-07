// The page, and how large it is shown.
//
// A book is laid out once, on a page of a fixed size, and never reflows: a page holds the
// same text whatever the pane, the zoom or one page or two, so page numbers and the
// learning order never move. The page is then shown scaled to fit the pane (a smaller pane,
// smaller type; a larger one, larger), times the reader's zoom.
//
// On a phone the same book is shown: the same page, the same two facing pages, every
// heading and every line where it is on the desktop, scaled to fit and read by pinching
// in. A phone page of its own proportions is still there for whoever wants the text set
// again to the width of the phone, but it is a choice now, because it moves everything.

export interface Geometry {
  double: boolean;
  /** One page in layout pixels, outside edge to outside edge. */
  pageW: number;
  pageH: number;
  /** Space either side of the text. Checkboxes hang in it. */
  margin: number;
  /** The text column, in layout pixels. */
  colW: number;
  colH: number;
  /** From the page's top edge to the text. */
  bodyTop: number;
  band: number;
  foot: number;
  /** Where the spread sits in the desk, in screen pixels. */
  left: number;
  top: number;
  /** Layout pixels to screen pixels. */
  scale: number;
  /** Whether the zoomed book is larger than the desk, which then scrolls. */
  overflow: boolean;
  /** Size of the scrollable area when it does. */
  scrollW: number;
  scrollH: number;
  font: number;
  /** Checkboxes hang in the margin when there is room, else sit inline. */
  hang: boolean;
  /** Which layout the pages were counted for. Changes only with the phone layout or typeface. */
  sig: string;
  chromeTop: number;
}

/** Whether the book is the same shape as it was. A piece cut out of a page was cut to
 *  the sizes of that moment, so what has already been cut is only stale when this is false;
 *  laying another part of a note out, which happens while a bookmark is being opened, goes
 *  through the same code and must not be mistaken for a resize. */
export function sameGeometry(a: Geometry | null, b: Geometry | null): boolean {
  if (!a || !b) return a === b;
  const keys = Object.keys(a) as (keyof Geometry)[];
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k]);
}

type Opts = { layout: 'auto' | 'single' | 'double'; justify: boolean; zoom: number; text?: number; phone?: 'book' | 'reflow'; onPhone?: boolean; reserve?: number };

/** The text sizes the reader steps through, in pixels of the book page (18 is the book's own). */
export const TEXT_SIZES = [15, 16, 18, 20, 22, 24];

const BOOK = { name: 'book', font: 18, colW: 640, margin: 52, ratio: 0.77, band: 32, gap: 36, foot: 52 };
const PHONE = { name: 'phone', font: 17, colW: 340, margin: 20, ratio: 0.58, band: 28, gap: 18, foot: 40 };

/** Height kept free under the book for the floating toolbar. */
export function toolbarRoom(deskW: number, deskH: number): number {
  return deskW < 640 || deskH < 560 ? 62 : 84;
}

export function computeGeometry(deskW: number, deskH: number, opts: Opts): Geometry {
  // A phone is a phone in either orientation: held sideways it is wider than 600 pixels,
  // and was being given a desktop's single page. Obsidian says which it is; the width is
  // only the guess for when it does not.
  const narrow = opts.onPhone ?? deskW < 600;
  const L = narrow && opts.phone === 'reflow' ? PHONE : BOOK;
  // The reader's text size, on the same page: larger type, fewer words to a page. The phone
  // keeps its own a point smaller.
  const font = Math.round((opts.text || 18) * L.font / 18);
  const pageW = L.colW + 2 * L.margin;
  const pageH = Math.round(pageW / L.ratio);
  const colH = pageH - L.band - L.gap - L.foot;

  const small = L === PHONE;
  const padX = narrow ? 6 : Math.max(28, Math.round(deskW * 0.03));
  const padTop = deskH < 560 ? 6 : Math.max(16, Math.round(deskH * 0.025));
  // Under the book: room for the toolbar, and on a phone for the app's own bar, which
  // lies over the bottom of the view rather than beside it.
  const padBottom = toolbarRoom(deskW, deskH) + (opts.reserve || 0);
  const availW = Math.max(120, deskW - 2 * padX);
  const availH = Math.max(160, deskH - padTop - padBottom);

  // One page leaves room on its left for the spiral binding.
  const fitOne = Math.min((availW - 22) / pageW, availH / pageH);
  const fitTwo = Math.min(availW / (2 * pageW), availH / pageH);
  let double: boolean;
  if (small || opts.layout === 'single') double = false;
  // The book's own page on a phone is always the spread: that is the point of keeping it.
  else if (opts.layout === 'double' || narrow) double = true;
  // Two pages only while they stay comfortably readable: type at least about 13 pixels.
  else double = fitTwo * font >= 13;

  const pages = double ? 2 : 1;
  const zoom = Math.max(0.5, Math.min(2.5, opts.zoom || 1));
  const scale = (double ? fitTwo : fitOne) * zoom;
  const shownW = pageW * pages * scale, shownH = pageH * scale;
  const overflow = shownW > deskW - 2 * padX + 1 || shownH > availH + 1;
  const left = overflow && shownW > deskW - 2 * padX ? padX + (double ? 0 : 22) : Math.floor((deskW - shownW) / 2) + (double ? 0 : 11);
  const top = overflow && shownH > availH ? padTop : padTop + Math.floor((availH - shownH) / 2);

  return {
    double,
    pageW,
    pageH,
    margin: L.margin,
    colW: L.colW,
    colH,
    bodyTop: L.band + L.gap,
    band: L.band,
    foot: L.foot,
    left,
    top,
    scale,
    overflow,
    scrollW: Math.ceil(Math.max(deskW, left + shownW + padX)),
    scrollH: Math.ceil(Math.max(deskH, top + shownH + padBottom)),
    font,
    hang: L.margin >= Math.round(font * 1.6),
    sig: `${L.name}${opts.justify ? 'j' : ''}${font === L.font ? '' : '-' + font}`,
    chromeTop: 0,
  };
}
