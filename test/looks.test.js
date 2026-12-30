// How a look is cleared (M58): on its check (#381), by milestone when old (#382), with a yes
// that sticks through the merge (#384), and held when its thing isn't ready (#385).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { isLater, parseBoard, parseCardLine } from '../src/board.js';
import { Refused, runCard } from '../src/card.js';
import { builtCards, cardsLeft, dueTimes, leftSays, overrunning } from '../src/guess.js';
import { HABITS, habitStates, habitsText } from '../src/habits.js';
import { parseHistory } from '../src/history.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PM = join(ROOT, 'bin', 'soloagile');
const PLAN = '# Demo\n## Milestones\n### M1 — Start · done 2026-10-01\n### M2 — Now · in progress\n';
const BOARD = `# Board
<!-- next-id: 20 -->

## Ideas

## Up next
- #8 Queued · M2 · 2 pts
  done when: it is done

## Doing
- #7 In hand · M2 · 3 pts · develop
  done when: it works

## Needs your look

## Needs your decision

## Done
`;
const today = '2026-10-13';
const run = (words, board = BOARD, onCheck = false) => runCard(words, { board, plan: PLAN, archive: '', today, onCheck });
const refused = (words, why, board = BOARD) => assert.throws(() => run(words, board), (e) => e instanceof Refused && why.test(e.message), words.join(' '));
const lane = (board, name) => parseBoard(board).columns.find((c) => c.name === name).cards;
const looks = (board) => lane(board, 'Needs your look');
const card = (board, id) => parseBoard(board).columns.flatMap((c) => c.cards).find((c) => c.id === id);
// A throwaway project, for the command itself.
function project(board) {
  const repo = mkdtempSync(join(tmpdir(), 'pm-looks-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'plan.md'), PLAN);
  writeFileSync(join(repo, 'pm', 'board.md'), board);
  const read = (f) => (existsSync(join(repo, 'pm', f)) ? readFileSync(join(repo, 'pm', f), 'utf8') : '');
  return { repo, read, soloagile: (...args) => spawnSync(PM, args, { cwd: repo, encoding: 'utf8' }) };
}
const TESTED = BOARD.replace('  done when: it works', '  done when: it works\n  tested: 4 pass');
const UNSEEN = TESTED.replace('  tested: 4 pass', '  tested: 4 pass\n  to look: nothing to see: a refactor');
const EYES = TESTED.replace('  tested: 4 pass', '  tested: 4 pass\n  to look: needs your eyes: the sky');

// ---- #381 ----
test('nothing-to-see is a habit of its own, on in every project unless switched off (#381)', () => {
  const { repo, soloagile } = project(BOARD);
  const state = () => habitStates(repo).find((h) => h.key === 'nothing-to-see');
  assert.deepEqual([state().on, state().from], [true, 'default']);
  assert.ok(habitsText(habitStates(repo)).includes('soloagile card move <n> done --nothing-to-see "<check>"'));
  const game = HABITS.find((h) => h.key === 'game');
  assert.doesNotMatch(`${game.what} ${game.rule}`, /nothing[ -]to[ -]see/i, 'the game habit keeps its other two rules');
  soloagile('set', 'nothing-to-see', 'off');
  assert.equal(state().on, false);
});

test('with the game habit off a nothing-to-see card goes to Done on its check; with the nothing-to-see habit off it is refused (#381)', () => {
  const { read, soloagile } = project(UNSEEN);
  const finish = () => soloagile('card', 'move', '7', 'done', '--nothing-to-see', 'node --test');
  soloagile('set', 'nothing-to-see', 'off');
  soloagile('set', 'game', 'on');
  const before = read('board.md');
  const no = finish();
  assert.equal(no.status, 1, 'the game habit no longer switches it');
  assert.match(no.stderr, /nothing-to-see habit on/);
  assert.equal(read('board.md'), before);
  soloagile('set', 'game', 'off');
  soloagile('set', 'nothing-to-see', 'on');
  const yes = finish();
  assert.equal(yes.status, 0, yes.stderr);
  assert.match(read('board.md'), /- #7 In hand · M2 · 3 pts · checked /);
});

test('a look with no "to look:" line is refused, saying how to add one (#381)', () => {
  const how = /#7 has no "to look:" line[^\n]+soloagile card note 7 "to look: needs your eyes: …"[^\n]+"to look: nothing to see: …"/;
  refused(['move', '7', 'look'], how, TESTED);
  refused(['move', '7', 'look', '--from', '2026-10-20'], how, TESTED);
  refused(['move', '7', 'look'], how, TESTED.replace('tested: 4 pass', 'tested: 4 pass\n  to look:'));
  assert.equal(looks(run(['move', '7', 'look'], EYES).board).length, 1);
});

test('a nothing-to-see card moved to look gets a hint, only when the habit is on and the command would work (#381)', () => {
  const hint = (board, onCheck = true) => run(['move', '7', 'look'], board, onCheck).hint;
  assert.ok(hint(UNSEEN).includes('soloagile card move 7 done --nothing-to-see "<the check that passed>"'));
  assert.equal(hint(UNSEEN, false), null);
  assert.equal(hint(EYES), null);
  assert.equal(hint(UNSEEN.replace('a refactor', 'a refactor\n  needs your eyes: one button')), null);
  const { soloagile } = project(UNSEEN);
  assert.match(soloagile('card', 'move', '7', 'look').stdout, /--nothing-to-see "<the check that passed>"/);
  assert.equal(soloagile('card', 'move', '7', 'done', '--nothing-to-see', 'node --test').status, 0, 'the advice works');
});

test('a card done on its check can be brought back for a look in one move (#381)', () => {
  const { read, soloagile } = project(UNSEEN);
  assert.equal(soloagile('card', 'move', '7', 'done', '--nothing-to-see', 'node --test').status, 0);
  const back = soloagile('card', 'move', '7', 'look');
  assert.equal(back.status, 0, back.stderr);
  const { details } = looks(read('board.md'))[0];
  assert.ok(details.some((d) => d.startsWith('to look: needs your eyes: ')), 'the user asked to see it');
  assert.ok(!details.some((d) => d.startsWith('nothing to see:')));
});

// ---- #382 ----
const look = (id, ms, date, ...lines) => [`- #${id} Card ${id} · ${ms} · 2 pts · ${date}`, '  tested: 4 pass', `  to look: needs your eyes: page ${id}`, ...lines.map((l) => `  ${l}`)].join('\n');
const OLD = BOARD.replace('## Needs your look\n', `## Needs your look\n${[
  look(10, 'M2', 'live 2026-09-20'),
  look(11, 'M1', 'live 2026-09-10'),
  look(12, 'M2', 'live 2026-09-15', 'note: kept'),
  look(13, 'M2', 'live 2026-09-29'), // 14 days: not over 14
  look(14, 'M2', 'live 2026-09-01', 'held: the printer'),
  look(15, 'M2', 'from 2026-10-20'),
  look(16, 'M2', 'from 2026-09-28'), // 15 days since it could happen
].join('\n')}\n`);

test('old-looks prints the looks over 14 days old by milestone, the longest-waiting group first (#382)', () => {
  assert.equal(run(['old-looks'], OLD).print, `Looks waiting over 14 days: 4, by milestone, the longest-waiting first.

M1 Start (1)
- #11 Card 11 · 33 days · to look: needs your eyes: page 11

M2 Now (3)
- #12 Card 12 · 28 days · to look: needs your eyes: page 12
- #10 Card 10 · 23 days · to look: needs your eyes: page 10
- #16 Card 16 · 15 days · to look: needs your eyes: page 16
`);
  assert.equal(run(['old-looks']).print, 'No look has waited over 14 days.\n');
});

test('old-looks approve finishes the group, or the cards named, archived as single moves are (#382)', () => {
  // The clock is the real one in these two.
  const one = project(OLD);
  const many = project(OLD);
  for (const id of ['10', '12']) one.soloagile('card', 'move', id, 'done');
  const r = many.soloagile('card', 'old-looks', 'M2', 'approve', '#10', '12');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /#10, #12 of M2 are in Done/);
  assert.equal(many.read('board.md'), one.read('board.md'));
  const kept = (md) => parseBoard(`## Done\n${md.slice(md.indexOf('- #'))}`).columns[0].cards.map((c) => [c.id, c.details]).sort((a, b) => a[0] - b[0]);
  assert.equal(kept(many.read('finished-cards.md')).length, 2);
  assert.deepEqual(kept(many.read('finished-cards.md')), kept(one.read('finished-cards.md')));
  assert.deepEqual(looks(run(['old-looks', 'M2', 'approve', '10', '12', '16'], OLD).board).map((c) => c.id), [11, 13, 14, 15]);
});

test('old-looks drop keeps each card and the reason in the decisions; park holds each until its thing is ready (#382)', () => {
  const { read, soloagile } = project(OLD);
  const r = soloagile('card', 'old-looks', 'M2', 'drop', '10', '12', '--why', 'overtaken by M5');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read('decisions.md').match(/\*\*Why:\*\* overtaken by M5/g).length, 2);
  assert.match(read('decisions.md'), /#12 dropped: Card 12\n/);
  assert.match(read('decisions.md'), /note: kept/);
  assert.ok(!read('board.md').includes('#12'));
  const parked = run(['old-looks', 'M2', 'park', '10', '12', '16', '--waits-for', 'the new screen'], OLD).board;
  assert.deepEqual(looks(parked).filter((c) => c.details.includes('held: the new screen')).map((c) => c.id), [10, 12, 16]);
  assert.match(run(['old-looks'], parked).print, /: 1, by milestone/, 'a parked card is not asked again');
});

test('old-looks refuses the whole call when one card is wrong, and writes nothing (#382)', () => {
  const { read, soloagile } = project(OLD);
  const before = read('board.md');
  assert.equal(soloagile('card', 'old-looks', 'M2', 'approve', '10', '11').status, 1);
  assert.equal(read('board.md'), before);
  // Another milestone's, in Doing, too new, held, dated later, not there at all.
  for (const id of ['11', '7', '13', '14', '15', '99']) refused(['old-looks', 'M2', 'approve', '10', id], new RegExp(`#${id} is not an old look of M2`), OLD);
  refused(['old-looks', 'M2', 'approve', 'ten'], /"ten" is not a card number/, OLD);
  refused(['old-looks', 'M9', 'approve'], /M9 has no look waiting over 14 days/, OLD);
  refused(['old-looks', 'M2'], /approve, drop or park/, OLD);
  refused(['old-looks', 'M2', 'drop'], /--why/, OLD);
  // Milo's finding: with no numbers it must never mean all of them.
  refused(['old-looks', 'M2', 'approve'], /name the cards the user answered for: .*approve 12 10 16/, OLD);
  refused(['old-looks', 'M2', 'drop', '--why', 'x'], /name the cards/, OLD);
  refused(['old-looks', 'M2', 'park', '--waits-for', 'x'], /name the cards/, OLD);
  refused(['old-looks', 'M2', 'park'], /--waits-for/, OLD);
  // A number a hand edit used twice: the first card with it is in Doing, and must not be touched.
  refused(['old-looks', 'M2', 'approve', '10'], /#10/, OLD.replace('- #7 In hand', '- #10 In hand'));
});

test('a parked look from before the to look: line can be let go again (#382, #385)', () => {
  const bare = OLD.replace('  tested: 4 pass\n  to look: needs your eyes: page 12\n', '');
  const parked = run(['old-looks', 'M2', 'park', '12', '--waits-for', 'the printer'], bare).board;
  const back = looks(run(['move', '12', 'look'], parked).board).find((c) => c.id === 12);
  assert.ok(!back.details.some((d) => d.startsWith('held:')));
  assert.deepEqual(back.date, { label: 'live', value: today });
});

test('a held: note from the build does not hide the card when it comes to a look (#385)', () => {
  const b = run(['move', '7', 'look'], EYES.replace('  tested: 4 pass', '  tested: 4 pass\n  held: two retries')).board;
  assert.equal(isLater(looks(b).find((c) => c.id === 7), 'Needs your look', today), false);
  assert.ok(card(b, 7).details.includes('note: held: two retries'), 'and the note is kept');
});

// ---- #384 ----
const YES = 'approved 2026-10-13: waits for its merge and checks';
const approved = () => run(['move', '7', 'doing', '--approved'], run(['move', '7', 'look'], EYES).board).board;

test('an approved card waits in Doing for its merge, then goes to Done with no second look (#384)', () => {
  const b = approved();
  assert.equal(lane(b, 'Doing')[0].stage, 'release');
  assert.ok(card(b, 7).details.includes(YES));
  assert.ok(card(run(['move', '7', 'doing', 'test'], b).board, 7).details.includes(YES), 'a new stage keeps the yes');
  refused(['move', '7', 'done'], /soloagile card move 7 done --merged "<the check that passed>"/, b);
  const done = run(['move', '7', 'done', '--merged', 'node --test'], b);
  const finished = lane(done.board, 'Done')[0];
  assert.deepEqual(finished.date, { label: null, value: today });
  assert.ok(finished.details.includes('approved 2026-10-13, merged 2026-10-13: node --test passed'));
  assert.ok(!done.board.includes(YES));
});

test('--approved is only from a look and --merged only for an approved card; leaving Doing drops the yes (#384)', () => {
  const b = approved();
  refused(['move', '7', 'doing', '--approved'], /only a card in Needs your look/, EYES);
  refused(['move', '7', 'doing', '--approved'], /only a card in Needs your look/, b);
  refused(['move', '7', 'next', '--approved'], /--approved is for/, EYES);
  refused(['move', '7', 'done', '--merged', 'x'], /has no yes waiting for its merge/, EYES);
  refused(['move', '7', 'done', '--merged', ' '], /name the check that passed/, b);
  refused(['move', '7', 'look', '--merged', 'x'], /--merged is for/, b);
  for (const to of ['look', 'next', 'ideas']) assert.ok(!run(['move', '7', to], b).board.includes('waits for its merge'), to);
});

test("an approved card's wait starts no cost reading, and its check is kept with its text (#384)", () => {
  const { read, soloagile } = project(EYES);
  soloagile('card', 'move', '7', 'look');
  assert.equal(soloagile('card', 'move', '7', 'doing', '--approved').status, 0);
  assert.equal(read('runs/7/usage-start.json'), '');
  assert.equal(soloagile('card', 'move', '7', 'done', '--merged', 'node --test').status, 0);
  assert.match(read('finished-cards.md'), /, merged \d{4}-\d{2}-\d{2}: node --test passed\n/);
});

test("an approved card's wait for its merge counts neither as build time nor as work left (#384)", () => {
  const at = (t, where, stage = '') => `- 2026-11-11 ${t} · ${where} · #7 Seven · M1 · 2 pts · ~30 min (20-40 min)${stage}`;
  const events = parseHistory([at('10:00', 'Doing', ' · develop'), at('10:30', 'Needs your look'), at('11:00', 'Doing', ' · release'), at('19:00', 'Done')].join('\n'));
  assert.equal(builtCards(events)[0].minutes, 30);
  const board = (line) => parseBoard(`## Up next\n\n## Doing\n- #7 Seven · M1 · 2 pts · ~30 min (20-40 min) · release\n${line}`);
  const [waiting, building] = [board('  approved 2026-11-11: waits for its merge and checks\n'), board('')];
  const soFar = events.slice(0, 3);
  const evening = new Date(2026, 10, 11, 18, 0);
  assert.deepEqual([overrunning(soFar, building, evening).length, dueTimes(soFar, building).size, cardsLeft(building, 'M1')], [1, 1, 1]);
  assert.deepEqual([overrunning(soFar, waiting, evening).length, dueTimes(soFar, waiting).size, cardsLeft(waiting, 'M1')], [0, 0, 0]);
  assert.equal(leftSays(soFar, waiting), "What's left: nothing in Up next or Doing.");
});

// ---- #385 ----
test('skip-look counts the first "Not looked yet" and holds the card on the second (#385)', () => {
  const seen = run(['move', '7', 'look'], EYES).board;
  const later = (b) => isLater(card(b, 7), 'Needs your look', today);
  const once = run(['skip-look', '7'], seen).board;
  assert.ok(card(once, 7).details.includes('not looked yet: once, 2026-10-13'));
  assert.equal(later(once), false);
  refused(['skip-look', '7'], /say what it waits for: soloagile card skip-look 7 "…"/, once);
  const held = run(['skip-look', '7', 'the S23 build'], once).board;
  assert.ok(card(held, 7).details.includes('held: the S23 build'));
  assert.ok(!held.includes('not looked yet'));
  assert.equal(later(held), true);
  refused(['skip-look', '7', 'x'], /is held already/, held);
  refused(['skip-look', '8'], /#8 is in Up next/, held);
  const ready = run(['move', '7', 'look'], held).board;
  assert.ok(!ready.includes('held:'), 'moving it to look again lifts the hold');
  assert.equal(later(ready), false);
  assert.ok(!run(['move', '7', 'look'], once).board.includes('not looked yet'), 'and starts the count again');
  assert.ok(run(['skip-look', '7', 'the S23 build'], seen).board.includes('not looked yet: once, 2026-10-13 (waits for the S23 build)'));
});

test('a look with a held: line is for later, in the look lane only (#385)', () => {
  const held = { ...parseCardLine('#7 Page · M1 · live 2026-10-05'), details: ['held: the printer'] };
  assert.equal(isLater(held, 'Needs your look', today), true);
  assert.equal(isLater(held, 'Doing', today), false);
  assert.equal(isLater({ ...held, details: ['note: held: no'] }, 'Needs your look', today), false);
});

// ---- The skills ----
const skill = (name) => readFileSync(join(ROOT, 'skills', name, 'SKILL.md'), 'utf8');
const flat = (name) => skill(name).replace(/\n\s*/g, ' ');

test('needs asks old looks by milestone and applies each answer with one command (#382)', () => {
  assert.ok(skill('needs').includes('!`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" card old-looks'));
  const text = flat('needs');
  for (const option of ['"Approve all', '"Pick some"', '"Drop them"', '"Park them"']) assert.ok(text.includes(option), option);
  for (const verb of ['approve', 'drop', 'park']) assert.ok(text.includes(`soloagile card old-looks <M> ${verb} <numbers>`), verb);
  assert.match(text, /multiSelect/);
  assert.match(text, /only from the user's own answer/);
  assert.match(text, /Your hands/);
  assert.match(text, /what did you measure/);
});

test('needs keeps a yes on a card not merged yet, and records each "Not looked yet" (#384, #385)', () => {
  assert.ok(flat('needs').includes('`soloagile card move <number> doing --approved`'));
  assert.ok(flat('needs').includes('`soloagile card skip-look <number>'));
});

test('parallel finishes approved cards after their merge, and nothing-to-see cards on their check (#381, #384)', () => {
  assert.ok(flat('parallel').includes('`soloagile card move <n> done --merged "<the check that passed>"`'));
  assert.match(flat('parallel'), /changes what the user saw/);
  assert.match(flat('parallel'), /--nothing-to-see/);
});

test("the game skill says the nothing-to-see rule is every project's (#381)", () => {
  assert.match(flat('game'), /every project/);
  assert.match(flat('game'), /soloagile set nothing-to-see off/);
});

// ---- From the code review of 1.40.0 ----

test('nothing-to-see is refused when any "to look:" line gives something to look at, or the look is held (#381)', () => {
  const move = ['move', '7', 'done', '--nothing-to-see', 'node --test'];
  const why = (board, re) => assert.throws(() => run(move, board, true), (e) => e instanceof Refused && re.test(e.message));
  const only = /gives something to look at/;
  why(UNSEEN.replace('  to look: nothing', '  to look: press Greeting and listen\n  to look: nothing'), only);
  why(UNSEEN.replace('nothing to see: a refactor', 'nothing to see here on the desktop; check the sound on the phone'), only);
  const held = run(['move', '7', 'look'], UNSEEN).board.replace('  to look: nothing to see: a refactor', '  to look: nothing to see: a refactor\n  held: the next build');
  why(held, /is held/);
  assert.equal(run(move, UNSEEN, true).column, 'Done');
});

test('building an approved card again drops its yes, and every move that drops one says so (#384)', () => {
  const again = run(['move', '7', 'doing', 'develop'], approved());
  assert.ok(!again.board.includes(YES));
  assert.match(again.said, /its yes no longer stands/);
  assert.equal(again.waited, false, 'it is a build again');
  refused(['move', '7', 'done', '--merged', 'node --test'], /has no yes waiting/, again.board);
  assert.match(run(['move', '7', 'look'], approved()).said, /its yes no longer stands/);
  assert.doesNotMatch(run(['move', '7', 'done', '--merged', 'x'], approved()).said, /no longer stands/);
});

test('letting go of a held look leaves its build cost as it was (#385)', () => {
  const { repo, read } = project(EYES);
  const home = mkdtempSync(join(tmpdir(), 'pm-looks-home-'));
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ usageUrl: 'data:application/json,{"used_pct":9}' }));
  const card = (...args) => spawnSync(PM, ['card', ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, SOLOAGILE_DIR: home } }).stdout;
  card('move', '7', 'doing', 'develop');
  assert.match(card('move', '7', 'look'), /#7's cost is in/, 'the build is logged once');
  const costs = read('runs/costs.md');
  card('skip-look', '7');
  card('skip-look', '7', 'the next build');
  const again = card('move', '7', 'look');
  assert.match(again, /#7 is in Needs your look/);
  assert.doesNotMatch(again, /cost is in/);
  assert.equal(read('runs/costs.md'), costs);
});

test('card add refuses --place and --tool, which it would have dropped (#383)', () => {
  refused(['add', 'Measure it', '--milestone', 'M2', '--points', '1', '--done-when', 'known', '--place', 'Bench', '--tool', 'iron'], /soloagile card move <n> hands --place/);
});

test('saving and committing finish an approved card on its check, not with a second look (#384)', () => {
  for (const name of ['save', 'commit']) assert.match(flat(name), /`approved <date>` line[^.]*soloagile card move <n(umber)?> done --merged/, name);
  assert.match(skill('away'), /allowed-tools:.*Bash\(git merge:\*\)/);
});
