// #344: pm files are written to a temporary file, then renamed, through one helper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { writeWhole } from '../src/write.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('a reader never sees half a file while another process rewrites it (#344)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pm-write-'));
  const file = join(dir, 'board.md');
  const big = (c) => c.repeat(2_000_000);
  writeWhole(file, big('a'));
  const writer = spawn(process.execPath, ['--input-type=module', '-e', `
    import { writeWhole } from ${JSON.stringify(new URL('../src/write.js', import.meta.url).href)};
    for (let i = 0; i < 60; i++) writeWhole(${JSON.stringify(file)}, (i % 2 ? 'a' : 'b').repeat(2_000_000));
  `]);
  const done = new Promise((ok) => writer.on('exit', ok));
  let reads = 0, ended = false;
  done.then(() => (ended = true));
  while (!ended) {
    const text = readFileSync(file, 'utf8');
    reads++;
    assert.equal(text.length, 2_000_000, `read ${reads} was whole`);
    assert.ok(text === big('a') || text === big('b'), `read ${reads} was one version`);
    await new Promise((ok) => setImmediate(ok));
  }
  assert.ok(reads > 1);
  assert.deepEqual(readdirSync(dir), ['board.md'], 'no temporary file is left');
});

test('board, plan, decisions, history, finished cards and the pages all go through writeWhole (#344)', () => {
  const read = (f) => readFileSync(join(ROOT, f), 'utf8');
  assert.match(read('src/archive.js'), /writeWhole\(join\(dir, ARCHIVE\)/);
  assert.match(read('src/archive.js'), /writeWhole\(file, r\.board\)/);
  assert.match(read('src/history.js'), /writeWhole\(file, `\$\{HEADER\}/);
  assert.match(read('src/build.js'), /writeWhole\(out, page\.html\)/);
  assert.match(read('src/home.js'), /writeWhole\(out, html\)/);
  const bin = read('bin/soloagile');
  assert.doesNotMatch(bin, /writeFileSync\([^)]*'(board|plan|decisions)\.md'/);
  assert.doesNotMatch(bin, /writeFileSync\(file, r\.board\)/);
});
