// The stylesheet still styles every piece of the reader. A careless edit once removed the
// selection bar, the sticky card and the note dots without anything noticing; this would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

// Obsidian sets overflow-x on code blocks, which makes them monolithic: a long listing
// then moves to the next page whole instead of carrying on overleaf.
test('a code block can be cut across pages', () => {
  const rule = css.match(/\.sb-flow\.sb-flow pre,[\s\S]{0,200}?\}/);
  assert.ok(rule, 'no rule that lets a code block break');
  assert.match(rule[0], /break-inside: auto/);
  assert.match(rule[0], /overflow: visible/);
});

test('every part of the reader has its styles', () => {
  const needed = [
    '.sb-desk', '.sb-page', '.sb-band', '.sb-foot', '.sb-flow', '.sb-bar', '.sb-toolmenu',
    'button.sb-check', '.sb-tick', 'mark.sb-hl', '.sb-note-dot', '.sb-selbar', '.sb-sticky',
    'textarea.sb-sticky-text', '.sb-contents', '.sb-find', '.sb-find-row', 'input.sb-find-input', 'button.sb-toc-check', '.sb-cover-page', '.sb-cont-line',
    'button.sb-fold', '.sb-chev', '.sb-away',
    '.sb-map-card', '.sb-viewer-bar', '.sb-ink-line', '.sb-ink-pad', '.sb-strip', '.sb-lib-book',
    '.sb-lib-reading', '.sb-lib-archived-head', 'body.sb-fs', '@keyframes sb-blink-mark',
    '.sb-snip', '.sb-snip-plan', '.sb-snip-code', '.sb-snip-eye', '.sb-snip-bar', '.sb-snip-file', '.sb-step-info', '.sb-step-note', '.sb-step-why',
    '.sb-snip-empty', '.sb-snip-gen', '.sb-snip-wait', '.sb-snip-bad',
  ];
  const missing = needed.filter(sel => !css.includes(sel));
  assert.deepEqual(missing, [], `no styles for: ${missing.join(', ')}`);
});

// A page turn draws the pages it is turning to one frame after it starts, by calling the
// reader's own show(). show() lands a page that is in the air before going anywhere —
// which, without this, cut off the very turn that asked for the pages, and the book
// changed pages with no paper moving at all.
test('a turn cannot cancel itself when it draws the pages it is turning to', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  const show = src.slice(src.indexOf('  show(pos: Pos) {'), src.indexOf('  turn(dir: number) {'));
  assert.match(show, /if \(!this\.laying && this\.turnLayer/, 'show() must leave a turn that is laying its own pages alone');
  // Both ways a turn draws them — before the first frame, and on the frame after — go
  // through layWith, which is what sets that flag.
  const play = src.slice(src.indexOf('private playTurn('), src.indexOf('private renderSpread()'));
  assert.equal((play.match(/this\.layWith\(lay\)/g) || []).length, 2);
  assert.doesNotMatch(play, /= lay\(\)/, 'a turn must not call lay() outside layWith');
});

// The bug this guards: laying a part of a note out calls applyGeo, applyGeo shut the open
// bookmark, and so every bookmark whose part was not laid out yet opened on an empty card.
test('a bookmark being opened is not shut by the book laying itself out', () => {
  const reader = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  const applyGeo = reader.slice(reader.indexOf('private applyGeo('), reader.indexOf('private applyGeo(') + 1000);
  assert.ok(!/this\.marks\?\.closePeek\(\)/.test(applyGeo), 'applyGeo must not close the peek outright');
  assert.ok(/sameGeometry\(this\.geo, g\)/.test(applyGeo), 'applyGeo compares the shape first');
  assert.ok(/if \(moved\) this\.marks\?\.geoChanged\(\)/.test(applyGeo), 'and only tells the marks when it changed');
  const marks = readFileSync(new URL('../src/ui/marks.ts', import.meta.url), 'utf8');
  assert.ok(/geoChanged\(\) \{\s*if \(this\.peeking && !this\.cutting\)/.test(marks), 'a piece still being cut is left alone');
  assert.ok(/this\.cutting = true;/.test(marks) && /finally \{\s*this\.cutting = false;/.test(marks), 'and the flag is always put down');
});

// The card of an opened bookmark starts at opacity 0 so it can fly in. Nothing put it
// back, so every bookmark opened on a blurred page with no card on it.
test('the card of an opened bookmark is actually shown', () => {
  assert.match(css, /\.sb-peek\.is-shown \.sb-peek-card \{ opacity: 1; \}/);
  assert.match(css, /\.sb-peek\.is-shown \.sb-peek-card\.sb-clear \{ opacity: 0; \}/);
});

// The book in a window of its own: a floating window is only floating while something
// keeps it on top, and on a Mac only the highest level shows over a full-screen app.
test('a floating window is kept over other applications, full screen and all', () => {
  const float = readFileSync(new URL('../src/ui/float.ts', import.meta.url), 'utf8');
  assert.match(float, /setAlwaysOnTop\(true, 'screen-saver', 1\)/);
  // The application has to become an accessory for this call, or macOS keeps the window off
  // other applications' full-screen desktops: the transform must not be skipped here.
  assert.match(float, /setVisibleOnAllWorkspaces\(true, \{ visibleOnFullScreen: true \}\)/);
  assert.ok(!/setVisibleOnAllWorkspaces\(true[^)]*skipTransformProcessType: true/.test(float));
  // A window that can go full screen cannot also be a guest on another full-screen desktop.
  assert.match(float, /setFullScreenable\?\.\(false\)/);
  // The Dock icon comes back without the focus being handed to the Dock and taken back.
  assert.match(float, /setActivationPolicy\('regular'\)/);
  // A window the system thinks is hidden stops its frames: the page would never turn.
  assert.match(float, /setBackgroundThrottling\(!on\)/);
  assert.match(css, /\.sb-mini \.sb-bar \.sb-bar-wide \{ display: none; \}/);
});

// The reader in a window of its own asks that window for everything that belongs to a
// window: a pointer dragged, what is selected, how big the screen is, the next frame.
test('the reader reaches for its own window, not the main one', () => {
  for (const f of ['src/ui/reader.ts', 'src/ui/annotate.ts', 'src/ui/ink.ts']) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    assert.ok(!/(?<![.\w])window\.(addEventListener|removeEventListener|getSelection|matchMedia|innerWidth|innerHeight|requestAnimationFrame)\b/.test(src),
      `${f} still reaches for the main window`);
    assert.ok(!/activeDocument\.(getSelection|elementFromPoint|elementsFromPoint|createRange)\b/.test(src),
      `${f} still reaches for the focused page`);
  }
});

// Obsidian builds a tab's view in the main window and then moves it into a new one, so a
// reader that only looked at its window when it opened set nothing up, and the floating
// window came up full of Obsidian with two tiny pages in it. It looks again when moved.
test('a reader moved into a window of its own becomes a floating book', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /this\.contentEl\.onWindowMigrated\(\(\) => \{ this\.watchSize\(\); this\.checkWindow\(\); \}\)/);
  assert.match(src, /relayout\(\) \{\s*this\.checkWindow\(\);/);
  // Read a page at a time the way a phone reads it, the notebook moving across with its
  // spiral, not laid out as a lone single page.
  assert.match(src, /this\.presenting \|\| this\.undoFloat \? 'double' : this\.plugin\.besideAsk\(\) \? 'single' : st\.layout/);
  assert.match(src, /if \(!g\?\.double \|\| !\(onPhone\(\) \|\| this\.undoFloat\)\) return false;/);
});

// The floating book: the glass is put on the page once its layout has settled, and the
// controls follow the pointer over the whole window, asked of the system when the page
// cannot tell (over the strip the window is dragged by).
test('a floating book settles on its page, and keeps its controls while the pointer is in', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /if \(this\.undoFloat\) this\.later\('floatsettle', 260, \(\) => this\.settleFloat\(\)\);/);
  assert.match(src, /if \(cursorInside\(win\)\) \{ hide\(\); return; \}/);
  assert.match(css, /\.sb-float:not\(\.sb-hovering\) \.sb-bar \{ opacity: 0; pointer-events: none; \}/);
  assert.ok(!/\.sb-float:not\(:hover\)/.test(css), 'not by :hover, which the edges of the window escape');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const fb = main.slice(main.indexOf('async floatBook('), main.indexOf('async floatBook(') + 2200);
  assert.ok(fb.indexOf('l.detach()') < fb.indexOf('await leaf.setViewState'), 'the book leaves Obsidian before it is drawn afloat');
});

// A note on the next point of a list is its own: a highlight joins only what it overlaps,
// or words beside it in the same block, never the point above across the line break.
test('a highlight does not join the one on the line before', () => {
  const src = readFileSync(new URL('../src/ui/annotate.ts', import.meta.url), 'utf8');
  assert.match(src, /!gap\.includes\('\\n'\)/);
  assert.match(src, /blockAt\(p\.body, Math\.min\(at\.start, start\)\) === blockAt\(p\.body, Math\.max\(at\.end, end\) - 1\)/);
});

// The floating book opens the same way each time, and keeps up with its window.
test('the floating book opens in the corner at one size, and follows a resize as it happens', () => {
  const fl = readFileSync(new URL('../src/ui/float.ts', import.meta.url), 'utf8');
  assert.match(fl, /FLOAT_SIZE = \{ width: 402, height: 508 \}/);
  assert.match(fl, /FLOAT_MIN = \{ width: 238, height: 301 \}/);
  assert.match(fl, /setMinimumSize\(FLOAT_MIN\.width, FLOAT_MIN\.height\)/);
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /size: \{ width: FLOAT_SIZE\.width, height: FLOAT_SIZE\.height \}/);
  assert.match(main, /hotkeys: \[\{ modifiers: \['Mod'\], key: 'h' \}\]/);
  assert.match(main, /if \(open\?\.ownWindow\) \{ void this\.dockBook\(open\); return; \}/);
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /if \(this\.undoFloat && this\.followWindow\(\)\)/);
  assert.match(css, /@container sb \(max-width: 300px\)/);
  assert.match(src, /const NARROW_BAR = 300;/);
});

// A floating window's page is watched, timed and placed by that window, not the main one:
// the main one's observers never see it, and its timers crawl while it is hidden.
test('the floating book is watched and timed by its own window', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /const RO = \(this\.win as Window & typeof globalThis\)\.ResizeObserver/);
  assert.match(src, /this\.timers\[name\] = \[win, win\.setTimeout\(/);
  assert.match(src, /win\.addEventListener\('resize', resized\)/);
  const cls = src.slice(src.indexOf('export class ReaderView'), src.indexOf('const wait = '));
  assert.ok(!/\bwindow\.setTimeout\(/.test(cls), 'no main-window timers in the reader');
  const ps = src.slice(src.indexOf('  private placeSide('), src.indexOf('  private placeSide(') + 300);
  assert.ok(ps.indexOf('syncFloatGeo()') < ps.indexOf('const g = this.geo'), 'the glass is placed for the size the window is now');
});

// Obsidian treats a floating window's size as a suggestion: the window puts itself in the
// corner at its size, and grows or shrinks from its bottom edge.
test('the floating window puts itself in the corner at its own size', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /resizable\(win\);[\s\S]{0,120}toCorner\(win\);/);
  const fl = readFileSync(new URL('../src/ui/float.ts', import.meta.url), 'utf8');
  assert.match(fl, /native\.setBounds\(at\)/);
  assert.match(fl, /y: b\.y \+ b\.height - height/);
});

// The sidebar keeps one library tab: a second, made while the first was being restored,
// is closed.
test('the library is one tab, never two', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /for \(const extra of have\.slice\(1\)\) extra\.detach\(\);/);
});

// Feedback is sent from the page, and only what the box holds.
test('feedback has a button the bar\'s size in the corner, and sends only what is written', () => {
  const src = readFileSync(new URL('../src/ui/reader.ts', import.meta.url), 'utf8');
  assert.match(src, /cls: 'sb-feedback'/);
  assert.match(src, /setTitle\('Send feedback'\)/);
  assert.match(css, /\.sb-root button\.sb-feedback \{[^}]*height: 46px;/);
  const fb = readFileSync(new URL('../src/ui/feedback.ts', import.meta.url), 'utf8');
  assert.match(fb, /if \(!FEEDBACK_FORM\)/);
  assert.match(fb, /export const FEEDBACK_FORM = '[a-z]{8}';/);
  assert.ok(!/app\.vault|getFiles|\.cachedRead\(/.test(fb), 'nothing from the vault');
});

// The code is never opened on the page: it is clipped to nothing there, and Show code
// opens the full-screen view instead. The block itself may be cut across two pages, so a
// long plan does not push itself whole on to the next page and leave this one empty; one
// part of the plan is what is never cut.
test('a snippet keeps its code clipped on the page, and runs on over a break', () => {
  const shut = css.match(/\.sb-flow \.sb-snip-code \{[\s\S]{0,120}?\}/);
  assert.ok(shut, 'no rule for a snippet\u2019s code');
  assert.match(shut[0], /height: 0/);
  assert.match(shut[0], /overflow: hidden/);
  assert.doesNotMatch(css, /\.sb-snip\.is-open/);
  assert.doesNotMatch(css, /\.sb-flow \.sb-snip \{ break-inside: avoid; \}/);
  assert.match(css, /\.sb-flow \.sb-snip \.callout,[\s\S]{0,120}\.sb-snip-part \{ break-inside: auto; \}/);
  assert.match(css, /\.sb-flow \.sb-snip \.sb-snip-label \{ break-after: avoid; \}/);
  const bar = css.match(/\.sb-flow \.sb-snip-bar \{[\s\S]{0,400}?\}/);
  assert.ok(bar, 'no rule for a snippet\u2019s bar');
  assert.match(bar[0], /break-after: avoid/);
  assert.match(bar[0], /background: color-mix/);
});

// Every info button and every note is one size, whatever it sits under: fixed sizes, not
// sizes that follow a table's smaller type.
test('a step note and its button are one size everywhere, and a flow tree never runs wide', () => {
  const btn = css.match(/button\.sb-step-info \{[\s\S]{0,1200}?\}/);
  assert.ok(btn);
  assert.match(btn[0], /height: 22px/);
  assert.match(btn[0], /font-size: 11px/);
  assert.match(css, /\.sb-flow \.sb-step-lines \{[\s\S]{0,120}font-size: 12px/);
  assert.match(css, /\.is-flow pre \{ overflow-x: auto; max-width: 100%; \}/);
});
