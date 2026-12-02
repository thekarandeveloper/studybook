// Bundles src/main.ts into main.js, the one script Obsidian loads.
//   node esbuild.config.mjs production   one build
//   node esbuild.config.mjs watch        rebuild on every save
import esbuild from 'esbuild';
import fs from 'node:fs';
import { builtinModules } from 'node:module';

// styles.css is built too: the embedded handwriting face (Kalam, SIL Open Font License,
// assets/fonts/OFL.txt) and then src/styles.css, so the plugin needs nothing from the
// network and works offline and on phones.
function writeStyles() {
  const face = (weight) => {
    const data = fs.readFileSync(`assets/fonts/kalam-${weight}.woff2`).toString('base64');
    return `@font-face{font-family:'StudyBook Kalam';font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2');}`;
  };
  // The font travels inside this file, so its licence notice travels with it: the OFL
  // asks that the copyright and permission notice go wherever the font goes.
  const head = [
    '/* StudyBook: built from src/styles.css by esbuild.config.mjs. Edit the source, not this file.',
    ' *',
    ' * Embedded typeface: Kalam, Copyright (c) 2014 Indian Type Foundry, licensed under the',
    ' * SIL Open Font License 1.1 (http://scripts.sil.org/OFL). Full text: assets/fonts/OFL.txt',
    ' * in the StudyBook repository, https://github.com/thekarandeveloper/studybook',
    ' */',
    '',
  ].join('\n');
  fs.writeFileSync('styles.css', head + face(400) + '\n' + face(700) + '\n' + fs.readFileSync('src/styles.css', 'utf8'));
}

const watch = process.argv[2] === 'watch';
const ctx = await esbuild.context({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'cjs',
  target: 'es2022',
  platform: 'browser',
  outfile: 'main.js',
  external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*', ...builtinModules],
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  banner: { js: '/* StudyBook: built from src/ by esbuild. Edit the source, not this file. */' },
  plugins: [{ name: 'styles', setup(b) { b.onEnd(() => writeStyles()); } }],
});
if (watch) fs.watch('src/styles.css', () => writeStyles());
if (watch) await ctx.watch();
else { await ctx.rebuild(); await ctx.dispose(); }
