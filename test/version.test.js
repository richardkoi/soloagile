import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVED_FOLDER } from './isolate.js';
import { buildProject } from '../src/build.js';
import { refreshOldPage } from '../src/session.js';
import { ROOT, VERSION, builtBy, compareVersions, newerInstall } from '../src/version.js';

const PM = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const tmp = () => mkdtempSync(join(tmpdir(), 'pm-version-'));

function pmProject(parent = tmp(), name = 'alpha') {
  const repo = join(parent, name);
  mkdirSync(join(repo, 'pm'), { recursive: true });
  writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 2 -->\n## Up next\n- #1 A card · M1 · 1 pt\n## Done\n');
  writeFileSync(join(repo, 'pm', 'plan.md'), `# ${name}\n### M1 — First · in progress\n`);
  return repo;
}

// A fake plugin cache: one folder per version, each with a bin/soloagile.
function cache(...versions) {
  const dir = tmp();
  for (const v of versions) {
    mkdirSync(join(dir, v, 'bin'), { recursive: true });
    writeFileSync(join(dir, v, 'bin', 'soloagile'), '');
  }
  return dir;
}

test('versions compare by number, not as text', () => {
  assert.ok(compareVersions('0.1.10', '0.1.9') > 0);
  assert.ok(compareVersions('0.1.9', '1.0.0') < 0);
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
});

test('a newer version installed beside this one is found; an older or equal one is not', () => {
  const dir = cache('0.1.9', '0.1.10', '0.1.12', 'notes');
  assert.equal(newerInstall(join(dir, '0.1.10'), '0.1.10'), join(dir, '0.1.12', 'bin', 'soloagile'));
  assert.equal(newerInstall(join(dir, '0.1.12'), '0.1.12'), null);
});

test('a git checkout, whose folder is not a version, never hands off', () => {
  const dir = cache('9.9.9');
  mkdirSync(join(dir, 'soloagile'));
  assert.equal(newerInstall(join(dir, 'soloagile'), '0.1.0'), null);
});

test('an old copy hands the whole command to the newest one, stdin included', () => {
  const dir = tmp();
  cpSync(ROOT, join(dir, '0.1.1'), { recursive: true, filter: (f) => !/\/(\.git|pm|test)$/.test(f) });
  writeFileSync(join(dir, '0.1.1', 'package.json'), JSON.stringify({ version: '0.1.1', type: 'module' }));
  // The newer copy only says it was called, and echoes what came on stdin.
  mkdirSync(join(dir, '0.1.2', 'bin'), { recursive: true });
  const fake = join(dir, '0.1.2', 'bin', 'soloagile');
  // Its own package.json, so Node never reads a stray one higher up, such as /tmp/package.json.
  writeFileSync(join(dir, '0.1.2', 'package.json'), '{}');
  writeFileSync(fake, `#!/usr/bin/env node\nconst i = require('fs').readFileSync(0, 'utf8');\nconsole.log('newer ' + process.argv.slice(2).join(' ') + ' ' + i);\n`);
  chmodSync(fake, 0o755);
  const r = spawnSync(join(dir, '0.1.1', 'bin', 'soloagile'), ['hook'], { encoding: 'utf8', input: '{"cwd":"/"}' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'newer hook {"cwd":"/"}');
});

test('a page says which version built it', () => {
  const repo = pmProject();
  const { out } = buildProject(repo);
  assert.equal(builtBy(out), VERSION);
});

test('a session start rebuilds a page an older version built, and leaves a current one alone', () => {
  const repo = pmProject();
  const page = join(repo, 'pm', 'index.html');
  writeFileSync(page, '<html><meta name="generator" content="soloagile 0.0.1"></html>');
  assert.equal(refreshOldPage(repo), true);
  assert.equal(builtBy(page), VERSION);
  assert.equal(refreshOldPage(repo), false);
  // A page from before versions were written down counts as old.
  writeFileSync(page, '<html>old</html>');
  assert.equal(refreshOldPage(repo), true);
});

test('build-all rebuilds every project in the projects folder, then the home page', () => {
  const a = pmProject(SERVED_FOLDER, 'one');
  const b = pmProject(SERVED_FOLDER, 'two');
  mkdirSync(join(SERVED_FOLDER, 'not-a-project'));
  buildProject(a);
  // An old page, older than its Markdown or not, is rebuilt all the same.
  writeFileSync(join(a, 'pm', 'index.html'), 'old');
  utimesSync(join(a, 'pm', 'index.html'), new Date(), new Date(Date.now() + 60000));
  const r = spawnSync(PM, ['build-all'], { encoding: 'utf8', cwd: a });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /rebuilt 2 pages/);
  for (const repo of [a, b]) assert.equal(builtBy(join(repo, 'pm', 'index.html')), VERSION);
  assert.ok(!existsSync(join(SERVED_FOLDER, 'not-a-project', 'pm')));
  assert.match(readFileSync(join(process.env.SOLOAGILE_DIR, 'home.html'), 'utf8'), /one/);
});

test("after an update, the first session start rebuilds every project's old page, not only its own (#108)", () => {
  const here = pmProject(SERVED_FOLDER, 'upd-here');
  const other = pmProject(SERVED_FOLDER, 'upd-other');
  const current = pmProject(SERVED_FOLDER, 'upd-current');
  const old = '<html><meta name="generator" content="soloagile 0.0.1"></html>';
  writeFileSync(join(here, 'pm', 'index.html'), old);
  writeFileSync(join(other, 'pm', 'index.html'), old);
  buildProject(current);
  const kept = statSync(join(current, 'pm', 'index.html')).mtimeMs;
  assert.equal(refreshOldPage(here, { others: 'now' }), true);
  assert.equal(builtBy(join(here, 'pm', 'index.html')), VERSION);
  assert.equal(builtBy(join(other, 'pm', 'index.html')), VERSION, "another project's old page shows the new look too");
  assert.equal(statSync(join(current, 'pm', 'index.html')).mtimeMs, kept, 'a current page is left alone');
});

test('the session start builds its own page at once and the other old pages in the background: under 3 s with 43 projects (#341)', async () => {
  const parent = join(SERVED_FOLDER);
  const old = '<html><meta name="generator" content="soloagile 0.0.1"></html>';
  const many = Array.from({ length: 43 }, (_, i) => pmProject(parent, `many-${i}`));
  for (const repo of many) writeFileSync(join(repo, 'pm', 'index.html'), old);
  const t0 = Date.now();
  assert.equal(refreshOldPage(many[0]), true);
  const took = Date.now() - t0;
  assert.ok(took < 3000, `the hook's part took ${took} ms`);
  assert.equal(builtBy(join(many[0], 'pm', 'index.html')), VERSION, 'its own page at once');
  const until = Date.now() + 60000;
  let left = many;
  while (Date.now() < until && (left = left.filter((r) => builtBy(join(r, 'pm', 'index.html')) !== VERSION)).length) await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(left, [], 'every other page rebuilt within a minute');
});

// Found on 2026-12-14: /clear kept 1.37.0's skills after 1.38.0 was installed, and nothing said so.
test('a window that loaded an older soloagile is told both versions and /reload-plugins; a current one is not (#369)', () => {
  const repo = pmProject();
  // What Claude Code says is installed: one entry per scope.
  const install = (...versions) => {
    const dir = join(process.env.CLAUDE_CONFIG_DIR, 'plugins');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'installed_plugins.json'), JSON.stringify({ plugins: { 'other@shop': [{ version: '50.0.0' }], 'soloagile@soloagile': versions.map((version) => ({ version })) } }));
  };
  const start = (root, source = 'clear') => {
    const r = spawnSync(PM, ['session-start'], { input: JSON.stringify({ cwd: repo, source }), encoding: 'utf8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: root } });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    return { message: out.systemMessage, context: out.hookSpecificOutput.additionalContext };
  };
  const cached = (v) => `/cache/soloagile/soloagile/${v}`;
  install('2.0.0');
  const old = start(cached('1.9.0'));
  for (const text of [old.message, old.context]) {
    assert.ok(text.includes('1.9.0') && text.includes('2.0.0'), text);
    assert.match(text, /\/reload-plugins/);
    assert.doesNotMatch(text, /new window/, 'one fix, the one seen to work (#374)');
  }
  const current = start(cached('2.0.0'));
  const quiet = (other, why) => {
    assert.doesNotMatch(other.message + other.context, /reload-plugins/, why);
    assert.equal(other.context, current.context, why);
  };
  quiet(current, 'the installed one');
  quiet(start(cached('3.0.0')), 'a newer one');
  quiet(start('/src/soloagile'), 'a checkout');
  quiet(start(''), 'no plugin folder');
  // From the code review: a compaction comes in the middle of work, maybe in an away run.
  quiet(start(cached('1.9.0'), 'compact'), 'a compaction');
  // And after going back a version, or with one project on its own, the window is right as it is.
  install('1.9.0');
  quiet(start(cached('1.9.0')), 'gone back to 1.9.0, with newer folders left in the cache');
  install('2.0.0', '1.9.0');
  quiet(start(cached('1.9.0')), 'this one is installed too');
  install();
  quiet(start(cached('1.9.0')), 'nothing known to be installed');
});

test("the tests read no plugin folder from the session that runs them (#369)", () => {
  assert.equal(process.env.CLAUDE_PLUGIN_ROOT, undefined);
});
