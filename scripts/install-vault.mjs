// Copies the built plugin into a vault and switches it on there.
//
//   npm run install-vault                     the Study vault in iCloud
//   STUDYBOOK_VAULT=/path/to/vault npm run install-vault
//
// It copies rather than links: iCloud Drive does not sync a symlink, so a linked plugin
// would exist on this Mac and nowhere else. Your data.json (progress, positions) is never
// touched. Reload Obsidian, or toggle the plugin, to pick up a new build.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const vault = process.env.STUDYBOOK_VAULT ||
  path.join(os.homedir(), 'Library/Mobile Documents/com~apple~CloudDocs/Study');
const config = path.join(vault, '.obsidian');
if (!fs.existsSync(config)) {
  console.error(`No Obsidian vault at ${vault} (no .obsidian folder). Set STUDYBOOK_VAULT.`);
  process.exit(1);
}
const { id } = JSON.parse(fs.readFileSync(path.join(here, 'manifest.json'), 'utf8'));
const dest = path.join(config, 'plugins', id);
fs.mkdirSync(dest, { recursive: true });
for (const f of ['main.js', 'manifest.json', 'styles.css']) {
  fs.copyFileSync(path.join(here, f), path.join(dest, f));
  console.log(`copied ${f}`);
}

const listFile = path.join(config, 'community-plugins.json');
const list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : [];
if (!list.includes(id)) {
  list.push(id);
  fs.writeFileSync(listFile, JSON.stringify(list, null, 2));
  console.log(`switched ${id} on in community-plugins.json`);
}
console.log(`installed into ${dest}`);
