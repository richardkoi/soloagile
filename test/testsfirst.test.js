// #309: a helper commits its failing tests first, and the merge refuses a branch whose
// tests changed after that commit unless the card says why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { isTestFile, testsFirst } from '../src/testsfirst.js';

const PM = fileURLToPath(new URL('../bin/soloagile', import.meta.url));
const BOARD = (note = '') => `# Board\n<!-- next-id: 9 -->\n## Ideas\n## Up next\n## Doing\n- #7 A card · M1 · 1 pt · develop\n  done when: it works${note}\n## Needs your look\n## Needs your decision\n## Done\n`;

// A repo on main, and a helper branch card-7 made by the steps given.
function repo(steps) {
  const dir = mkdtempSync(join(tmpdir(), 'pm-tf-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'test'));
  mkdirSync(join(dir, 'pm'));
  writeFileSync(join(dir, 'src', 'a.js'), 'export const a = 1;\n');
  writeFileSync(join(dir, 'pm', 'board.md'), BOARD());
  git('add', '.');
  git('commit', '-qm', 'start');
  git('checkout', '-qb', 'card-7');
  for (const [msg, files] of steps) {
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    git('add', '.');
    git('commit', '-qm', msg);
  }
  git('checkout', '-q', 'main');
  return dir;
}
const TESTS = ['tests: #7 A card', { 'test/a.test.js': 'test a\n' }];
const CODE = ['A card (#7)', { 'src/a.js': 'export const a = 2;\n' }];

test('test files are known by their folder or name', () => {
  for (const f of ['test/a.test.js', 'tests/x.py', 'src/a.spec.ts', 'pkg/a_test.go', 'test_b.py', 'src/__tests__/c.js']) assert.ok(isTestFile(f), f);
  for (const f of ['src/a.js', 'skills/away/SKILL.md', 'latest/a.js']) assert.ok(!isTestFile(f), f);
});

test('tests committed first and left alone since: the branch may merge (#309)', () => {
  const r = testsFirst(repo([TESTS, CODE]), 'card-7', { card: 7 });
  assert.equal(r.ok, true, r.says);
  assert.match(r.says, /tests first \(1 file\), unchanged since/);
});

test('a test changed after the tests commit: refused, unless the card says why (#309)', () => {
  const dir = repo([TESTS, CODE, ['A card: loosen a test (#7)', { 'test/a.test.js': 'test a, looser\n' }]]);
  const r = testsFirst(dir, 'card-7', { card: 7 });
  assert.equal(r.ok, false);
  assert.match(r.says, /changed tests after its tests commit: test\/a\.test\.js/);
  const why = testsFirst(dir, 'card-7', { card: 7, why: 'the done when named the wrong file' });
  assert.equal(why.ok, true);
  assert.match(why.says, /the card says why: the done when named the wrong file/);
});

test('no tests commit first, or one that carries code: refused (#309)', () => {
  assert.match(testsFirst(repo([CODE, TESTS]), 'card-7', { card: 7 }).says, /first commit isn't "tests: #7 …"/);
  const mixed = repo([['tests: #7 A card', { 'test/a.test.js': 't\n', 'src/a.js': 'x\n' }]]);
  assert.match(testsFirst(mixed, 'card-7', { card: 7 }).says, /also changes code: src\/a\.js/);
});

test('soloagile tests-first reads the card\'s "tests changed:" line, and exits 1 without one (#309)', () => {
  const dir = repo([TESTS, CODE, ['loosen (#7)', { 'test/a.test.js': 'looser\n' }]]);
  const run = () => spawnSync(process.execPath, [PM, 'tests-first', 'card-7', '--card', '7'], { cwd: dir, encoding: 'utf8' });
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /no "tests changed:" line/);
  writeFileSync(join(dir, 'pm', 'board.md'), BOARD('\n  tests changed: the fixture was wrong'));
  const ok = run();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /the card says why: the fixture was wrong/);
});

test('the parallel skill has helpers commit tests first, and parks a refused branch while the run goes on (#309)', () => {
  const skill = readFileSync(fileURLToPath(new URL('../skills/parallel/SKILL.md', import.meta.url)), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(skill, /before any code, it writes a test for each "done when"[^,]*, runs them to see them fail, and commits only those test files as `tests: #<n> <title>`/);
  assert.match(skill, /`soloagile tests-first <branch> --card <n>`/);
  assert.match(skill, /`tests changed: <why>`/);
  assert.match(skill, /Exit 1: don't merge that branch[^.]*; note[^.]*move the card to Needs your decision[^.]*go on with the next branch/);
  assert.match(skill, /Bash\(soloagile tests-first:\*\)/);
});

// #380: a project names its own test folders in pm/settings.json, as "testFolders". Each
// repo gets a tools/checks folder, and the settings are left uncommitted on main.
function withFolders(settings, steps) {
  const dir = repo([['setup', { 'src/b.js': 'b\n' }]]);
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('branch', '-qD', 'card-7');
  git('checkout', '-qb', 'card-7');
  for (const [msg, files] of steps) {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), text);
    }
    git('add', ...Object.keys(files));
    git('commit', '-qm', msg);
  }
  git('checkout', '-q', 'main');
  if (settings !== undefined) writeFileSync(join(dir, 'pm', 'settings.json'), typeof settings === 'string' ? settings : JSON.stringify(settings));
  return dir;
}
const CHECK = ['tests: #7 A card', { 'tools/checks/a.gd': 'check a\n' }];
const NAMED = { testFolders: ['tools/checks/'] };

test('a check committed first in a folder the project names passes (#380)', () => {
  const r = testsFirst(withFolders(NAMED, [CHECK, CODE]), 'card-7', { card: 7 });
  assert.equal(r.ok, true, r.says);
  assert.match(r.says, /tests first \(1 file\), unchanged since/);
});

test('with a folder named, a branch that does not commit its check first still fails (#380)', () => {
  const r = testsFirst(withFolders(NAMED, [CODE, CHECK]), 'card-7', { card: 7 });
  assert.equal(r.ok, false);
  assert.match(r.says, /first commit isn't "tests: #7 …"/);
  const mixed = withFolders(NAMED, [['tests: #7 A card', { 'tools/checks/a.gd': 'c\n', 'src/a.js': 'x\n' }]]);
  assert.match(testsFirst(mixed, 'card-7', { card: 7 }).says, /also changes code: src\/a\.js$/);
});

test('a check in a named folder changed after the tests commit is refused (#380)', () => {
  const dir = withFolders(NAMED, [CHECK, CODE, ['loosen (#7)', { 'tools/checks/a.gd': 'looser\n' }]]);
  const r = testsFirst(dir, 'card-7', { card: 7 });
  assert.equal(r.ok, false);
  assert.match(r.says, /changed tests after its tests commit: tools\/checks\/a\.gd/);
});

test('a named folder may drop its slash or lead with ./ (#380)', () => {
  for (const name of ['tools/checks', './tools/checks/', './tools/checks']) {
    const r = testsFirst(withFolders({ testFolders: [name] }, [CHECK, CODE]), 'card-7', { card: 7 });
    assert.equal(r.ok, true, `${name}: ${r.says}`);
  }
});

test('a named folder counts only at the root, and never as the start of another name (#380)', () => {
  for (const f of ['tools/checks-old/a.gd', 'game/tools/checks/a.gd', 'tools/checks.gd']) {
    const r = testsFirst(withFolders(NAMED, [['tests: #7 A card', { [f]: 'c\n' }]]), 'card-7', { card: 7 });
    assert.equal(r.ok, false, f);
    assert.match(r.says, /also changes code/, f);
  }
});

test('no setting, one naming everything, or a broken one changes nothing (#380)', () => {
  const bad = [undefined, {}, '{not json', 'null', { testFolders: 'tools/checks/' }, { testFolders: [7, null] }, { testFolders: ['', '.', './', '/', '..'] }];
  for (const settings of bad) {
    const r = testsFirst(withFolders(settings, [CHECK, CODE]), 'card-7', { card: 7 });
    assert.equal(r.ok, false, JSON.stringify(settings));
    assert.match(r.says, /also changes code: tools\/checks\/a\.gd/, JSON.stringify(settings));
    const usual = testsFirst(withFolders(settings, [TESTS, CODE]), 'card-7', { card: 7 });
    assert.equal(usual.ok, true, `${JSON.stringify(settings)}: ${usual.says}`);
  }
});
