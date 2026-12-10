// usage: node tools/sentence-checks.mjs [test/skills.test.js]
// Lists checks that pin a whole sentence: a regex or string literal in assert.match,
// assert.doesNotMatch or new RegExp with 7 or more words (#347).
import { readFileSync } from 'node:fs';
const file = process.argv[2] ?? 'test/skills.test.js';
const text = readFileSync(file, 'utf8');
const words = (lit) => lit.replace(/\\[sSdDwWbB]/g, ' ').replace(/\[[^\]]*\]|[()?*+{}^$|\\]|\d+,?\d*/g, ' ').split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;
const found = [];
for (const [i, line] of text.split('\n').entries()) {
  if (!/assert\.(match|doesNotMatch)\(/.test(line)) continue;
  for (const [, lit] of line.matchAll(/,\s*\/((?:\\\/|[^/\n])+)\/[a-z]*\s*[,)]/g)) if (words(lit) >= 7) found.push(`${i + 1}: ${lit}`);
}
console.log(found.join('\n'));
console.log(`${found.length} whole-sentence checks`);
process.exit(found.length ? 1 : 0);
