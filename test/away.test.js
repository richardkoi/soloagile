// #330: a live away run on the page, a strip under the title with the card in hand, the
// cards done this run and the likely finish; gone once the run ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { awaySays, dueReport, endAway, readAway, startAway } from '../src/away.js';
import { parseBoard } from '../src/board.js';
import { buildProject } from '../src/build.js';
import { parseHistory } from '../src/history.js';

const PM = fileURLToPath(new URL('../bin/soloagile', import.meta.url));
const BOARD = `# Board
<!-- next-id: 20 -->
## Ideas
## Up next
- #12 Next one · M1 · 1 pt
- #13 Next two · M1 · 2 pts
## Doing
- #11 In hand · M1 · 1 pt · develop
## Needs your look
- #10 Built this run · M1 · 1 pt
- #9 Built before · M1 · 1 pt
## Needs your decision
## Done
`;
// Busy days of past cards, so a batch guess can be made, then this run's moves.
const past = [];
for (const day of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']) {
  for (let i = 0; i < 5; i++) {
    const id = 100 + past.length;
    past.push(`- ${day} 1${i}:00 · Doing · #${id} Old · M1 · 1 pt · develop`, `- ${day} 1${i}:20 · Needs your look · #${id} Old · M1 · 1 pt`);
  }
}
const HISTORY = `# History\n\n${past.join('\n')}
- 2026-12-10 08:00 · Needs your look · #9 Built before · M1 · 1 pt
- 2026-12-10 09:05 · Doing · #10 Built this run · M1 · 1 pt · develop
- 2026-12-10 09:30 · Needs your look · #10 Built this run · M1 · 1 pt
- 2026-12-10 09:31 · Doing · #11 In hand · M1 · 1 pt · develop
`;

test('the strip says the card in hand, the cards done since the run began and the likely finish (#330)', () => {
  const says = awaySays({ started: new Date('2026-12-10T09:00:00') }, parseBoard(BOARD), parseHistory(HISTORY), new Date('2026-12-10T09:40:00'));
  assert.match(says, /^Away · #11 in hand · 1 done · likely \d\d:\d\d$/);
  assert.equal(awaySays(null, parseBoard(BOARD), parseHistory(HISTORY)), null, 'no run, no strip');
});

test('between cards and with Up next empty, the strip says so (#330)', () => {
  const empty = BOARD.replace(/## Up next[\s\S]*?## Needs your look/, '## Up next\n## Doing\n## Needs your look');
  const says = awaySays({ started: new Date('2026-12-10T08:00:00') }, parseBoard(empty), parseHistory(HISTORY));
  assert.equal(says, 'Away · between cards · 2 done · Up next is empty');
});

function project() {
  const repo = mkdtempSync(join(tmpdir(), 'pm-away-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'board.md'), BOARD);
  writeFileSync(join(repo, 'pm', 'plan.md'), '# Plan\n### M1 — Start · in progress\n');
  return repo;
}

test('start leaves pm/away.json, the page shows the strip under the title, and end takes both away (#330)', () => {
  const repo = project();
  startAway(repo, new Date('2026-12-10T09:00:00'));
  assert.equal(readAway(repo).started.toISOString(), new Date('2026-12-10T09:00:00').toISOString());
  let html = readFileSync(buildProject(repo).out, 'utf8');
  assert.match(html, /<p class="header-subtitle">[\s\S]*?<\/div>\s*<p class="away-strip" role="status">[\s\S]*?Away · #11 in hand · \d+ done/);
  assert.equal(endAway(repo), true);
  assert.equal(endAway(repo), false, 'nothing left to end');
  html = readFileSync(buildProject(repo).out, 'utf8');
  assert.doesNotMatch(html, /class="away-strip"/);
});

test('soloagile away start and end rebuild the page with and without the strip (#330)', () => {
  const repo = project();
  const run = (what) => spawnSync(process.execPath, [PM, 'away', what], { cwd: repo, encoding: 'utf8' });
  assert.match(run('start').stdout, /away run started/);
  assert.ok(existsSync(join(repo, 'pm', 'away.json')));
  assert.match(readFileSync(join(repo, 'pm', 'index.html'), 'utf8'), /class="away-strip"/);
  assert.match(run('end').stdout, /away run ended/);
  assert.ok(!existsSync(join(repo, 'pm', 'away.json')));
  assert.doesNotMatch(readFileSync(join(repo, 'pm', 'index.html'), 'utf8'), /class="away-strip"/);
  assert.equal(run('nope').status, 1);
});

test('the desktop header gives the strip its own row under the title only while a run is on (#330)', () => {
  const head = readFileSync(fileURLToPath(new URL('../template/head.html', import.meta.url)), 'utf8');
  assert.match(head, /\.header:has\(\.away-strip\)\s*\{\s*grid-template-areas:\s*"title right"\s*"away right"\s*"nav right"/);
});

test('the away skill starts the strip after its plan line and ends it before saving (#330)', () => {
  const skill = readFileSync(fileURLToPath(new URL('../skills/away/SKILL.md', import.meta.url)), 'utf8');
  assert.ok(skill.indexOf('**2. Say the plan') < skill.indexOf('`soloagile away start`'));
  assert.ok(skill.indexOf('`soloagile away end`') < skill.indexOf('the save skill'));
  assert.match(skill, /Bash\(soloagile away:\*\)/);
});

test('on a phone the strip sits under the title, above the tabs, and wraps (#330)', () => {
  const head = readFileSync(fileURLToPath(new URL('../template/head.html', import.meta.url)), 'utf8');
  const phone = head.slice(head.indexOf('@media (max-width: 700px) {\n'));
  assert.match(phone, /\.header:has\(\.away-strip\)\s*\{\s*grid-template-areas:\s*"title right"\s*"away away"\s*"nav nav"/);
  assert.match(phone, /\.away-strip\s*\{[^}]*white-space:\s*normal/);
});

test('a dead away run clears itself: the file names its session, and a build that finds it gone drops the file and the strip (#339)', async () => {
  const { stopCheck } = await import('../src/stopcheck.js');
  const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim() * 1;
  const repo = project();
  startAway(repo, new Date(), process.pid);
  assert.equal(JSON.parse(readFileSync(join(repo, 'pm', 'away.json'), 'utf8')).pid, process.pid, 'names its session');
  assert.ok(readAway(repo), 'a live run');
  startAway(repo, new Date(), dead);
  assert.match(readFileSync(buildProject(repo).out, 'utf8'), /<body/);
  assert.equal(existsSync(join(repo, 'pm', 'away.json')), false, 'the build removed the dead run');
  assert.doesNotMatch(readFileSync(buildProject(repo).out, 'utf8'), /class="away-strip"/);
  // A file from before #339 names no session, and is taken as live.
  writeFileSync(join(repo, 'pm', 'away.json'), JSON.stringify({ started: new Date().toISOString() }));
  assert.ok(readAway(repo));
  // The Stop hook, with its habit on, is no longer switched off by a dead run's file.
  writeFileSync(join(repo, 'pm', 'settings.json'), JSON.stringify({ habits: { 'check-on-stop': true } }));
  startAway(repo, new Date(), dead);
  await stopCheck({ cwd: repo, session_id: 's' });
  assert.equal(existsSync(join(repo, 'pm', 'away.json')), false, 'the Stop hook cleared it too');
});

test('a long run gets a status report every 30 minutes, and not before (#387)', () => {
  const repo = project();
  writeFileSync(join(repo, 'pm', 'history.md'), HISTORY);
  const at = (t) => new Date(`2026-12-10T${t}:00`);
  assert.equal(dueReport(repo, at('09:40')), null, 'no run, no report');
  startAway(repo, at('09:00'));
  assert.equal(dueReport(repo, at('09:29')), null);
  const said = dueReport(repo, at('09:40'));
  assert.match(said, /^Status at 09:40, 40 min in:/);
  assert.match(said, /Now: #11 In hand/);
  assert.match(said, /Next: #12 Next one/);
  assert.match(said, /Ready: 1 this run \(#10\)/);
  assert.match(said, /Left: 2 in Up next and 1 in Doing · likely/);
  assert.match(said, /Waiting on the user: 2 looks/);
  assert.equal(dueReport(repo, at('10:09')), null, 'counted from the last report');
  assert.match(dueReport(repo, at('10:10')), /^Status at 10:10/);
  assert.equal(readAway(repo).started.toISOString(), at('09:00').toISOString(), 'the run keeps its start');
});

test('soloagile usage prints the report when it is due, and the skills pass it on (#387)', () => {
  const repo = project();
  startAway(repo, new Date(Date.now() - 31 * 60000));
  const run = () => spawnSync(process.execPath, [PM, 'usage'], { cwd: repo, encoding: 'utf8' }).stdout;
  assert.match(run(), /Status at \d\d:\d\d, 31 min in:/);
  assert.doesNotMatch(run(), /Status at/);
  const skill = readFileSync(fileURLToPath(new URL('../skills/away/SKILL.md', import.meta.url)), 'utf8').replace(/\s+/g, ' ');
  assert.match(skill, /Every 30 minutes it also prints a short status report: say it in the chat/);
});

test('the strip and the report count cards done on their check, and pass over approved and held-back cards (#381, #384, #387)', () => {
  const repo = project();
  const approved = '- #8 Said yes · M1 · 1 pt · release\n  approved 2026-12-10: waits for its merge and checks\n';
  const board = BOARD.replace('## Doing\n', `## Doing\n${approved}`).replace('- #12 Next one · M1 · 1 pt\n', '- #12 Next one · M1 · 1 pt\n  not before 2027-01-15\n');
  const history = `${HISTORY}- 2026-12-10 09:35 · Done · #14 Unseen · M1 · 1 pt\n`;
  writeFileSync(join(repo, 'pm', 'board.md'), board);
  writeFileSync(join(repo, 'pm', 'history.md'), history);
  const started = new Date('2026-12-10T09:00:00');
  assert.match(awaySays({ started }, parseBoard(board), parseHistory(history), new Date('2026-12-10T09:40:00')), /#11 in hand · 2 done/);
  startAway(repo, started);
  const said = dueReport(repo, new Date('2026-12-10T09:40:00'));
  assert.match(said, /Now: #11 In hand\n/);
  assert.match(said, /Next: #13 Next two\n/);
  assert.match(said, /Approved, to merge: #8 Said yes\n/);
});
