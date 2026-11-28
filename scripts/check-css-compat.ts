// `npm run check:css`, after `npm run build`: fails when the built CSS uses
// something the restaurant's SUNMI till cannot show (see scripts/css-compat.ts).
// CI runs it after every build.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findCssCompatProblems } from './css-compat.ts';

const assets = path.resolve('dist', 'assets');
let files: string[] = [];
try {
  files = readdirSync(assets).filter((name) => name.endsWith('.css'));
} catch {
  // No dist/: reported below.
}
if (files.length === 0) {
  console.error('check:css: no CSS in dist/assets. Run `npm run build` first.');
  process.exit(1);
}

let failed = false;
for (const name of files) {
  const problems = findCssCompatProblems(readFileSync(path.join(assets, name), 'utf8'));
  if (problems.length === 0) {
    console.log(`check:css: ${name} is fine for the SUNMI till.`);
    continue;
  }
  failed = true;
  for (const problem of problems) console.error(`check:css: ${name}: ${problem}`);
}
process.exit(failed ? 1 : 0);
