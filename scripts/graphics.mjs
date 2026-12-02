// The pictures for the README and the plugin directory.
//
//   node scripts/graphics.mjs            every card in cards.json
//   node scripts/graphics.mjs hero ask   only those
//
// Each card is docs/images/src/card.html with its words and its screenshot, drawn by
// headless Chrome at twice the size (GitHub shows a README picture about 820 px wide, so
// 2x is what keeps it sharp) and written to docs/images/<name>.png with a receipt beside
// it saying exactly how it was made.
//
// A card whose screen is missing is drawn with an empty frame rather than skipped, so the
// set can be finished the moment a real screenshot arrives: drop it in docs/images/shots/
// and run this again.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const src = path.join(root, 'docs/images/src');
const out = path.join(root, 'docs/images');
const conf = JSON.parse(fs.readFileSync(path.join(src, 'cards.json'), 'utf8'));
const cards = conf.cards || [];
const shots = conf.shots || [];

const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].find(p => fs.existsSync(p));
if (!CHROME) {
  console.error('No Chrome, Chromium, Brave or Edge on this machine to draw with.');
  process.exit(1);
}

// The font the wordmark is set in, beside the page that asks for it.
const face = path.join(src, 'kalam-700.woff2');
if (!fs.existsSync(face)) fs.copyFileSync(path.join(root, 'assets/fonts/kalam-700.woff2'), face);

// The pieces of chrome that can be drawn from the stylesheet itself, on nothing, so a card
// can put its own light around them. A real screenshot of the same thing, dropped into
// docs/images/shots/, takes over: the card never knows the difference.
const shotDir = path.join(out, 'shots');
fs.mkdirSync(shotDir, { recursive: true });
const draw = (url, file, w, h, transparent) => execFileSync(CHROME, [
  '--headless', '--disable-gpu', '--hide-scrollbars',
  ...(transparent ? ['--default-background-color=00000000'] : []),
  '--force-device-scale-factor=2',
  `--window-size=${w},${h}`,
  `--screenshot=${file}`,
  url,
], { stdio: 'ignore' });

for (const s of shots) {
  const file = path.join(shotDir, `${s.piece}.png`);
  // A real screenshot is never overwritten by a drawing of the same thing.
  if (fs.existsSync(`${file}.source.json`) && !JSON.parse(fs.readFileSync(`${file}.source.json`, 'utf8')).drawn) continue;
  draw(`file://${path.join(src, 'ui.html')}?piece=${s.piece}`, file, s.w, s.h, true);
  fs.writeFileSync(`${file}.source.json`, `${JSON.stringify({
    tool: 'design-book/vector (headless Chrome)',
    made: new Date().toISOString().slice(0, 10),
    from: `docs/images/src/ui.html?piece=${s.piece}`,
    drawn: true,
    note: "The plugin's own stylesheet, rendered on nothing. Not a photograph of the running plugin.",
    size: `${s.w}x${s.h} at 2x`,
  }, null, 2)}\n`);
  console.log(`  drew shots/${s.piece}.png`);
}

const only = process.argv.slice(2);
const wanted = only.length ? cards.filter(c => only.includes(c.name)) : cards;
if (!wanted.length) {
  console.error(`Nothing called ${only.join(', ')} in cards.json.`);
  process.exit(1);
}

const commit = (() => {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); }
  catch { return 'unknown'; }
})();

for (const card of wanted) {
  const w = card.w || 1280;
  const h = card.h || (card.kind === 'hero' ? 640 : 720);
  const shot = card.screen ? path.join(out, card.screen) : '';
  const has = shot && fs.existsSync(shot);
  const q = new URLSearchParams({
    kind: card.kind || 'feature',
    title: card.title || '',
    line: card.line || '',
    tint: card.tint || '#7448b0',
    w: String(w),
    h: String(h),
  });
  if (card.bare) q.set('bare', '1');
  if (card.shotw) q.set('shotw', String(card.shotw));
  if (has) q.set('screen', path.relative(src, shot));
  const file = path.join(out, `${card.name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  draw(`file://${path.join(src, 'card.html')}?${q.toString()}`, file, w, h, false);
  // A listing that asks for a picture of an exact size gets one: drawn at twice the size
  // and brought down to it, which is sharper than drawing it at the size.
  if (card.exact) execFileSync('sips', ['-z', String(h), String(w), file], { stdio: 'ignore' });

  fs.writeFileSync(`${file}.source.json`, `${JSON.stringify({
    tool: 'design-book/vector (headless Chrome)',
    made: new Date().toISOString().slice(0, 10),
    from: 'docs/images/src/card.html',
    screen: has ? card.screen : null,
    note: has
      ? 'Product shot framed by the card template.'
      : 'Frame only: no screenshot in place yet.',
    words: [card.title, card.line].filter(Boolean).join(' — '),
    size: card.exact ? `${w}x${h} exactly, drawn at 2x` : `${w}x${h} at 2x`,
    commit,
    licence: 'MIT, with Kalam under the SIL Open Font License 1.1',
  }, null, 2)}\n`);

  const kb = Math.round(fs.statSync(file).size / 1024);
  console.log(`${has ? '✓' : '·'} ${card.name}.png  ${w}x${h}${card.exact ? '' : '@2x'}  ${kb} KB${has ? '' : '  (waiting for a screenshot)'}`);
}
