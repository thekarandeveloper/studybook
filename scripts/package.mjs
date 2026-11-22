// Packs a release: the three files Obsidian needs, and a zip of them.
//   npm run package   ->  release/studybook-<version>/  and  release/studybook-<version>.zip
// Upload those three files to a GitHub release to publish; see README, "Packaging".
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(here, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));
if (pkg.version !== version) {
  console.error(`manifest.json says ${version} but package.json says ${pkg.version}. Make them agree first.`);
  process.exit(1);
}
const dir = path.join(here, 'release', `studybook-${version}`);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
for (const f of ['main.js', 'manifest.json', 'styles.css']) fs.copyFileSync(path.join(here, f), path.join(dir, f));
const zip = path.join(here, 'release', `studybook-${version}.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-qj', zip, ...['main.js', 'manifest.json', 'styles.css'].map(f => path.join(dir, f))]);
console.log(`release/studybook-${version}/ and release/studybook-${version}.zip`);
