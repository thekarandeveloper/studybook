// Drives a running Obsidian over Chrome's debugging protocol, for checking the reader
// without clicking through it by hand. Obsidian has to be started with a debug port:
//
//   open -a Obsidian --args --remote-debugging-port=9222
//
//   node scripts/cdp.mjs eval "app.vault.getName()"
//   node scripts/cdp.mjs shot /tmp/reader.png
//   node scripts/cdp.mjs size 1600 1000          the window's content size
//
// Uses Node's own WebSocket, so it needs nothing installed.
const PORT = process.env.CDP_PORT || 9222;
const [cmd, ...args] = process.argv.slice(2);

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find(t => t.type === 'page' && /obsidian/i.test(t.url)) || targets.find(t => t.type === 'page');
if (!page) { console.error('No Obsidian window found on the debug port.'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let next = 1;
const waiting = new Map();
ws.onmessage = m => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
};
const send = (method, params = {}) => new Promise(res => {
  const id = next++;
  waiting.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});

if (cmd === 'eval') {
  const r = await send('Runtime.evaluate', { expression: args.join(' '), awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) { console.error(JSON.stringify(r.result.exceptionDetails, null, 2)); process.exitCode = 1; }
  else console.log(JSON.stringify(r.result?.result?.value, null, 2));
} else if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('node:fs');
  fs.writeFileSync(args[0], Buffer.from(r.result.data, 'base64'));
  console.log(`saved ${args[0]}`);
} else if (cmd === 'size') {
  const [w, h] = args.map(Number);
  const win = await send('Browser.getWindowForTarget', {});
  const r = await send('Browser.setWindowBounds', { windowId: win.result?.windowId, bounds: { width: w, height: h, windowState: 'normal' } });
  console.log(JSON.stringify(r.error || 'ok'));
} else {
  console.error('usage: cdp.mjs eval <js> | shot <file.png> | size <w> <h>');
  process.exitCode = 2;
}
ws.close();
