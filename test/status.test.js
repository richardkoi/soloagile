// soloagile status (#386): four lines from the board, its history and the clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { parseBoard } from '../src/board.js';
import { parseHistory } from '../src/history.js';
import { statusText } from '../src/status.js';

const PM = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const NOW = new Date('2026-12-10T10:04:00');
const board = (l) => `# Board\n<!-- next-id: 99 -->\n## Ideas\n## Up next\n${l.next ?? ''}## Doing\n${l.doing ?? ''}## Needs your look\n${l.look ?? ''}## Needs your decision\n${l.decision ?? ''}## Your hands\n${l.hands ?? ''}## Done\n`;
const DOING = '- #11 In hand · M1 · 2 pts · ~10 min (5-20 min) · develop\n';
const history = (...lines) => parseHistory(lines.map((l) => `- 2026-12-10 ${l}\n`).join(''));
const status = (lanes, events = [], now = NOW) => statusText(parseBoard(board(lanes)), events, now);

test('status: four lines, with the card in hand, the next that can start, the time and what is blocked', () => {
  const said = status({
    doing: DOING,
    next: '- #12 After the match · M1 · 1 pt\n  not before: the next match\n- #13 Next one · M1 · 1 pt · ~6 min (4-12 min)\n',
    decision: '- #14 Which? · M1 · asked 2026-12-09\n  a) This\n',
    look: '- #15 Look · M1 · 1 pt · live 2026-12-09\n- #16 Look too · M1 · 1 pt · live 2026-12-09\n',
    hands: '- #17 Solder · M1 · 1 pt\n',
  }, history('10:00 · Doing · #11 In hand · M1 · 2 pts · develop'));
  assert.deepEqual(said.split('\n'), [
    'Now: #11 In hand (develop)',
    'Next: #13 Next one',
    'Next build ready: #11 about 10:10, likely by 10:20',
    'Blocked: on you: 1 decision (#14), 2 looks (#15, #16), 1 job for your hands (#17); waiting for its time: #12 (the next match)',
  ]);
});

test('status: the time counts minutes in Doing only, not a design waiting on the user', () => {
  const events = history('08:00 · Needs your decision · #11 In hand · M1 · 2 pts · design', '09:00 · Up next · #11 In hand · M1 · 2 pts', '10:00 · Doing · #11 In hand · M1 · 2 pts · develop');
  assert.match(status({ doing: DOING }, events), /ready: #11 about 10:10/);
  assert.match(status({ doing: DOING }, events, new Date('2026-12-10T10:15:00')), /ready: #11 any minute now, likely by 10:20/);
  assert.match(status({ doing: DOING }, events, new Date('2026-12-10T10:30:00')), /ready: #11 is late: 30 min so far, and cards here usually take up to 20 min/);
  const twice = history('09:00 · Doing · #11 In hand · M1 · 2 pts · develop', '09:06 · Up next · #11 In hand · M1 · 2 pts', '10:00 · Doing · #11 In hand · M1 · 2 pts · develop');
  assert.match(status({ doing: DOING }, twice), /ready: #11 about 10:04|ready: #11 any minute now/, '6 minutes before and 4 now make its 10');
});

test('status: nothing in Doing gives the next card from now, and an empty board says so', () => {
  assert.match(status({ next: '- #13 Next one · M1 · 1 pt · ~6 min (4-12 min)\n' }), /^Now: nothing is being built\nNext: #13 Next one\nNext build ready: #13 about 10:10 if it starts now\nBlocked: nothing$/);
  assert.equal(status({}), 'Now: nothing is being built\nNext: nothing that can start\nNext build ready: nothing is being built\nBlocked: nothing');
});

test('soloagile status runs in a project, and says so without a board', () => {
  const repo = mkdtempSync(join(tmpdir(), 'pm-status-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'board.md'), board({ doing: DOING }));
  const r = spawnSync(PM, ['status', repo], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Now: #11 In hand \(develop\)\n/);
  const none = spawnSync(PM, ['status', tmpdir()], { encoding: 'utf8' });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no pm\/board\.md/);
});

test('status: a late card does not hide the next one ready, and one sent back from a look starts again', () => {
  const two = `${DOING}- #12 Other · M1 · 2 pts · ~10 min (5-20 min) · develop\n`;
  assert.match(status({ doing: two }, history('09:00 · Doing · #11 In hand · M1 · 2 pts · develop', '09:59 · Doing · #12 Other · M1 · 2 pts · develop')), /ready: #12 about 10:09, likely by 10:19; #11 is late: 64 min so far/);
  const back = history('09:00 · Doing · #11 In hand · M1 · 2 pts · develop', '09:25 · Needs your look · #11 In hand · M1 · 2 pts', '10:03 · Doing · #11 In hand · M1 · 2 pts · develop');
  assert.match(status({ doing: DOING }, back), /ready: #11 about 10:13/);
});
