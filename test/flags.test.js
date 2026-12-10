// #346: one flag reader (util.parseArgs) and one git helper for every command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFlags } from '../src/flags.js';
import { git, gitOut } from '../src/git.js';

test('readFlags reads kinds, short forms, repeats and order, and lists unknown and missing flags (#346)', () => {
  const f = readFlags(['12', '-m', 'M3', '--note', 'a', '--note', '-b', '--top', '--zz', '--card'], { milestone: 'string:m', note: 'strings', top: 'boolean', card: 'string' });
  assert.deepEqual(f.positionals, ['12']);
  assert.equal(f.values.milestone, 'M3');
  assert.deepEqual(f.values.note, ['a', '-b']);
  assert.equal(f.values.top, true);
  assert.equal(f.values.card, undefined);
  assert.deepEqual(f.unknown, ['--zz']);
  assert.deepEqual(f.missing, ['--card']);
  assert.deepEqual(f.order.map((o) => o.name), ['milestone', 'note', 'note', 'top']);
});

test('one git helper: git gives the result, gitOut the output or a throw with git\'s words (#346)', () => {
  const here = new URL('..', import.meta.url).pathname;
  assert.equal(git(here, 'rev-parse', '--is-inside-work-tree').stdout.trim(), 'true');
  assert.throws(() => gitOut(here, 'rev-parse', 'no-such-ref-x'), /git rev-parse no-such-ref-x: /);
  for (const f of ['session', 'cleanup', 'history', 'testsfirst']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${f}.js`, import.meta.url), 'utf8'), /spawnSync\('git'/, `${f} uses the one helper`);
  }
});
