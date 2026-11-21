// Reports gzip sizes of the initial side-panel load (entry + its static imports) vs lazy chunks.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = 'dist';
const html = readFileSync(join(dist, 'sidepanel.html'), 'utf8');
const entry = [...html.matchAll(/src="\.?\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const css = [...html.matchAll(/href="\.?\/?(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
const seen = new Set();
const walk = (f) => {
  if (seen.has(f)) return;
  seen.add(f);
  const src = readFileSync(join(dist, f), 'utf8');
  // static imports only (dynamic import() chunks are lazy)
  for (const m of src.matchAll(/(?:^|[;\n}])\s*import\s*(?:[\w*{}\s,$]+from\s*)?["']\.\/([^"']+\.js)["']/g)) walk(`assets/${m[1]}`);
};
entry.forEach(walk);
const gz = (f) => gzipSync(readFileSync(join(dist, f))).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const initial = [...seen, ...css];
const total = initial.reduce((s, f) => s + gz(f), 0);
console.log('Initial side panel load (gzip):');
for (const f of initial) console.log(`  ${f.padEnd(48)} ${kb(gz(f))}`);
console.log(`  TOTAL ${kb(total)}  (budget 500 KB)`);
const all = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js')).map((f) => `assets/${f}`);
const lazy = all.filter((f) => !seen.has(f));
console.log(`Lazy chunks: ${lazy.length}, total gzip ${kb(lazy.reduce((s, f) => s + gz(f), 0))}`);
for (const f of lazy.sort((a, b) => gz(b) - gz(a)).slice(0, 6)) console.log(`  ${f.padEnd(48)} ${kb(gz(f))}`);
console.log(`background.js gzip ${kb(gz('background.js'))}`);
const sz = statSync(join(dist, 'background.js')).size;
console.log(`dist total files: ${readdirSync(join(dist, 'assets')).length + 3}, background raw ${kb(sz)}`);
if (total > 500 * 1024) process.exitCode = 1;
