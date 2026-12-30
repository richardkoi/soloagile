// #332: projects take turns on shared things through a machine-wide lock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { freeLock, listLocks, lockDir, locksText, readLock, sessionPid, takeLock } from '../src/lock.js';

const PM = fileURLToPath(new URL('../bin/soloagile', import.meta.url));
const project = (name) => {
  const repo = join(mkdtempSync(join(tmpdir(), 'pm-lock-')), name);
  mkdirSync(join(repo, 'pm'), { recursive: true });
  return repo;
};
// A process that lives while the test needs it, standing in for another Claude session.
const live = () => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
// A process id that has ended.
const dead = () => spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim() * 1;

test('a lock names the project, the card and the session, and is a file under the locks folder (#332)', () => {
  const a = project('alpha');
  const other = live();
  try {
    const r = takeLock('godot', { repo: a, card: 12, pid: other.pid });
    assert.equal(r.ok, true);
    assert.ok(existsSync(join(lockDir(), 'godot.json')));
    assert.deepEqual([readLock('godot').project, readLock('godot').card, readLock('godot').pid], ['alpha', 12, other.pid]);
    assert.match(locksText(listLocks()), /^godot is held by alpha #12 since \d\d:\d\d$/);
    assert.equal(freeLock('godot', { repo: a }), 'freed');
    assert.equal(readLock('godot'), null);
    assert.equal(freeLock('godot', { repo: a }), 'none');
  } finally {
    other.kill();
  }
});

test("a second project can't take a live lock, and can't free it without --force (#332)", () => {
  const [a, b] = [project('alpha'), project('beta')];
  const other = live();
  try {
    takeLock('gpu', { repo: a, card: 3, pid: other.pid });
    const r = takeLock('gpu', { repo: b, card: 9, pid: process.pid });
    assert.equal(r.ok, false);
    assert.equal(r.lock.project, 'alpha');
    assert.deepEqual(freeLock('gpu', { repo: b }).held.project, 'alpha');
    assert.equal(takeLock('gpu', { repo: a, card: 4, pid: other.pid }).ok, true, 'the holder may take it again');
    assert.equal(freeLock('gpu', { repo: b, force: true }), 'freed');
  } finally {
    other.kill();
  }
});

test('a stale lock from a dead session is cleared by the next taker (#332)', () => {
  const [a, b] = [project('alpha'), project('beta')];
  takeLock('laptop', { repo: a, card: 1, pid: dead() });
  assert.equal(listLocks().find((l) => l.name === 'laptop').stale, true);
  assert.match(locksText(listLocks()), /laptop is held by alpha #1 since \d\d:\d\d \(stale/);
  const r = takeLock('laptop', { repo: b, card: 2, pid: process.pid });
  assert.equal(r.ok, true);
  assert.equal(r.cleared.project, 'alpha');
  assert.equal(readLock('laptop').project, 'beta');
  freeLock('laptop', { repo: b });
});

test('a lock name is one plain word (#332)', () => {
  assert.throws(() => takeLock('../etc', { repo: project('alpha') }), /isn't a lock name/);
});

test('the session is the nearest claude process above the command, else its parent (#332)', () => {
  const pid = sessionPid(process.pid);
  const comm = (p) => { try { return readFileSync(`/proc/${p}/comm`, 'utf8').trim(); } catch { return null; } };
  assert.ok(pid === process.pid || comm(pid) === 'claude', `a claude process or the start (${pid}: ${comm(pid)})`);
  const gone = dead();
  assert.equal(sessionPid(gone), gone, 'a process that has ended: the start is kept');
});

test('soloagile lock and unlock: a second project is refused with exit 2 and the holder named (#332)', () => {
  const [a, b] = [project('alpha'), project('beta')];
  const run = (cwd, ...args) => spawnSync(process.execPath, [PM, ...args], { cwd, encoding: 'utf8' });
  // The CLI's session is the test runner here, which stays alive while it runs.
  const took = run(a, 'lock', 'godot', '--card', '12');
  assert.equal(took.status, 0, took.stderr);
  assert.match(took.stdout, /locked godot for alpha #12/);
  const refused = run(b, 'lock', 'godot', '--card', '7');
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /godot is held by alpha #12/);
  assert.match(run(a, 'lock').stdout, /godot is held by alpha #12/);
  assert.equal(run(b, 'unlock', 'godot').status, 2);
  const freed = run(a, 'unlock', 'godot');
  assert.equal(freed.status, 0);
  assert.match(freed.stdout, /freed godot/);
  assert.equal(run(b, 'lock', 'godot').status, 0);
  run(b, 'unlock', 'godot');
});

test('the away skill locks what a card needs, builds another card while it is held, and frees it after the commit (#332)', () => {
  const skill = readFileSync(fileURLToPath(new URL('../skills/away/SKILL.md', import.meta.url)), 'utf8').replace(/\n\s*/g, ' ');
  assert.match(skill, /`needs: <name>` line/);
  assert.match(skill, /`soloagile lock <name> --card <n>`/);
  assert.match(skill, /exits 2[^.]*another project holds it[^.]*build the next card/);
  assert.match(skill, /`soloagile unlock <name>` once the card is committed/);
  assert.match(skill, /Bash\(soloagile lock:\*\)/);
});

test('a lock ends with its card: moving it to look, decision or done frees it, and away parks a card after 6 tries (#338)', async () => {
  const { writeFileSync, readFileSync } = await import('node:fs');
  for (const lane of ['look', 'decision', 'done']) {
    const repo = project('lockcard');
    writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 8 -->\n\n## Ideas\n\n## Up next\n\n## Doing\n- #7 Godot scene · M1 · 1 pt · develop\n  done when: x\n  tested: y\n  to look: needs your eyes: the scene\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n');
    writeFileSync(join(repo, 'pm', 'plan.md'), '# P\n\n## Milestones\n\n### M1 — One · in progress\nshort: One\nCards: #7\nDone when: x\n');
    const other = takeLock('gpu', { repo: project('elsewhere'), card: 7, pid: process.pid });
    assert.ok(other.ok);
    assert.ok(takeLock('godot', { repo, card: 7, pid: process.pid }).ok);
    const args = lane === 'decision' ? ['card', 'move', '7', 'decision', '--option', 'a', '--option', 'b'] : ['card', 'move', '7', lane];
    const r = spawnSync(PM, args, { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /freed the godot lock #7 held/, lane);
    assert.equal(readLock('godot'), null, `${lane} frees it`);
    assert.ok(readLock('gpu'), "another project's lock for a card of the same number stays");
    freeLock('gpu', { repo: '/x/elsewhere', force: true });
  }
  const away = readFileSync(fileURLToPath(new URL('../skills/away/SKILL.md', import.meta.url)), 'utf8');
  assert.match(away, /After 6 tries, about an hour, park the card in Needs your decision/);
});
