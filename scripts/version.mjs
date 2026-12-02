// One version in three places: package.json is the one you change, this copies it into
// manifest.json and records which Obsidian it needs in versions.json.
//
//   npm version patch   → runs this, stages the three files
import { readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const versions = JSON.parse(readFileSync('versions.json', 'utf8'));

if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) {
  console.error(`StudyBook: ${pkg.version} is not x.y.z, which is all Obsidian reads.`);
  process.exit(1);
}

manifest.version = pkg.version;
versions[pkg.version] = manifest.minAppVersion;

writeFileSync('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync('versions.json', `${JSON.stringify(versions, null, 2)}\n`);
console.log(`StudyBook ${pkg.version} (needs Obsidian ${manifest.minAppVersion})`);
