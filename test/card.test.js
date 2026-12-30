import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { parseBoard, parsePlan, placeOf } from '../src/board.js';
import { Refused, addDecision, runCard, cardCommits } from '../src/card.js';

const PM = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const PLAN = '# Demo\n## Milestones\n### M1 — Start · done 2026-10-01\n### M2 — Now · in progress\n';
const BOARD = `# Board
<!-- next-id: 9 -->

## Ideas
- #3 An idea with no milestone · 2 pts

## Up next
- #8 Queued · M2 · 2 pts
  done when: it is done

## Doing
- #7 In hand · M2 · 3 pts · develop
  the short line

## Needs your look

## Needs your decision

## Done
- #6 Finished · M2 · 1 pt · 2026-10-13
`;
const ARCHIVE = '# Finished cards, in full\n\n- #6 Finished · M2 · 1 pt · 2026-10-13\n  what was built\n  tested: 4 pass\n- #2 Long gone · M1 · 2026-10-01\n';
const today = '2026-10-13';
// The fixture's own known faults: #3 has no milestone, #7 no done when.
const known = (p) => !p.includes('#3') && !p.includes('#7 has no "done when');
const run = (words, board = BOARD) => runCard(words, { board, plan: PLAN, archive: ARCHIVE, today });
const refused = (words, why, board = BOARD) => assert.throws(() => run(words, board), (e) => e instanceof Refused && why.test(e.message), words.join(' '));
const lane = (board, name) => parseBoard(board).columns.find((c) => c.name === name).cards;

test('add: a new card gets the next number, its milestone, points and finish line, in Up next', () => {
  const r = run(['add', 'Night vision mode', '--milestone', 'M2', '--points', '3', '--done-when', 'seen at night', '--note', 'asked today']);
  assert.equal(r.said, 'added #9 to Up next');
  assert.ok(r.board.includes('<!-- next-id: 10 -->'));
  assert.ok(r.board.includes('  done when: it is done\n- #9 Night vision mode · M2 · 3 pts\n  asked today\n  done when: seen at night\n\n## Doing'));
  assert.deepEqual(parseBoard(r.board).problems.filter(known), []);
});

test('add: other lanes; an idea needs no finish line, a question has options and no points', () => {
  assert.equal(lane(run(['add', 'Maybe later', '-m', 'M2', '-p', '5', '--lane', 'ideas']).board, 'Ideas').at(-1).id, 9);
  assert.ok(run(['add', 'Start now', '-m', 'M2', '-p', '1', '--lane', 'doing', '--done-when', 'x']).board.includes('- #9 Start now · M2 · 1 pt · develop\n'));
  const q = run(['add', 'Which colour?', '-m', 'M2', '--lane', 'decision', '--option', 'Green (recommended)', '--option', 'Something else: tell Claude']).board;
  assert.ok(q.includes('- #9 Which colour? · M2 · asked 2026-10-13\n  a) Green (recommended)\n  b) Something else: tell Claude\n'));
  const d = run(['add', 'Stage strip', '-m', 'M2', '-p', '5', '--lane', 'decision', '--design', '--option', 'A', '--option', 'B']).board;
  assert.ok(d.includes('- #9 Stage strip · M2 · 5 pts · design · asked 2026-10-13\n'));
});

test('add: a card that would be wrong is refused, with what to do', () => {
  refused(['add', 'No milestone', '--points', '3'], /needs a milestone: --milestone M3/);
  refused(['add', 'Unknown milestone', '-m', 'M9', '-p', '3'], /pm\/plan\.md has no M9 \(it has M1, M2\); add the milestone there first/);
  refused(['add', 'No points', '-m', 'M2'], /needs story points: --points 1, 2, 3, 5, 8 or 13/);
  refused(['add', 'Odd points', '-m', 'M2', '-p', '4', '--done-when', 'x'], /needs story points/);
  refused(['add', 'No finish line', '-m', 'M2', '-p', '3'], /needs its finish line: --done-when/);
  refused(['add', 'A question?', '-m', 'M2', '--lane', 'decision'], /needs its options/);
  refused(['add', 'Built already', '-m', 'M2', '-p', '1', '--lane', 'look'], /can't start in Needs your look/);
  refused(['add', '', '-m', 'M2', '-p', '1'], /needs a title/);
});

test('add: the number is above every card, even when next-id was left behind', () => {
  assert.equal(run(['add', 'X', '-m', 'M2', '-p', '1', '--lane', 'ideas'], BOARD.replace('next-id: 9', 'next-id: 4')).id, 9);
});

test('move: through the lanes, with the stage and the date each one carries', () => {
  let b = run(['move', '8', 'doing']).board;
  assert.ok(b.includes('- #8 Queued · M2 · 2 pts · develop\n  done when: it is done\n\n## Needs your look'), 'it goes to the foot of Doing, with its lines');
  assert.ok(!b.includes('## Up next\n- #8'));
  b = run(['move', '8', 'doing', 'test'], b).board;
  assert.ok(b.includes('- #8 Queued · M2 · 2 pts · test\n'));
  b = run(['note', '8', 'tested: 12 pass'], b).board;
  b = run(['note', '8', 'to look: needs your eyes: the queue'], b).board;
  const look = run(['move', '#8', 'look'], b);
  assert.equal(look.said, '#8 is in Needs your look, live 2026-10-13');
  assert.ok(look.board.includes('## Needs your look\n- #8 Queued · M2 · 2 pts · live 2026-10-13\n  done when: it is done\n  tested: 12 pass\n'));
  assert.ok(run(['move', '8', 'look', '--from', '2026-10-20'], b).board.includes('- #8 Queued · M2 · 2 pts · from 2026-10-20\n'));
  const done = run(['move', '8', 'done'], look.board);
  assert.equal(done.column, 'Done');
  assert.ok(done.board.includes('- #8 Queued · M2 · 2 pts · 2026-10-13\n'));
  assert.deepEqual(parseBoard(look.board).problems.filter(known), []);
});

test('move: a wrong move is refused and says why', () => {
  refused(['move', '7', 'look'], /#7 has no "tested:" line; say what was checked first: soloagile card note 7 "tested: …"/);
  refused(['move', '3', 'next'], /#3 has no milestone; give it the closest one in pm\/plan\.md: soloagile card set 3 --milestone M3/);
  refused(['move', '7', 'decision'], /#7 needs at least two options.*--option/);
  refused(['move', '7', 'doing', 'testing'], /"testing" is not a stage; use design, develop, test or release/);
  refused(['move', '7', 'next', 'test'], /only a Doing card has a stage/);
  refused(['move', '7', 'waiting'], /there is no "waiting" lane; use ideas, next, doing, look, decision, hands or done/);
  refused(['move', '7'], /say which lane/);
  refused(['move', '99', 'doing'], /there is no card #99 on the board/);
  refused(['move', '2', 'doing'], /#2 is finished and off the board; `soloagile finished 2` prints it/);
  refused(['move', 'seven', 'doing'], /"seven" is not a card number/);
  refused(['move', '8', 'next'], /has no story points/, BOARD.replace('- #8 Queued · M2 · 2 pts', '- #8 Queued · M2'));
});

test('move: a design goes to decision with its options, and a finished card comes back with its text', () => {
  let b = run(['note', '7', 'a) Tabs (recommended)'], BOARD).board;
  b = run(['note', '7', 'b) Something else: tell Claude'], b).board;
  assert.ok(run(['move', '7', 'decision', '--design'], b).board.includes('- #7 In hand · M2 · 3 pts · design · asked 2026-10-13\n  the short line\n  a) Tabs (recommended)\n'));
  const back = run(['move', '6', 'doing']).board;
  assert.ok(back.includes('- #6 Finished · M2 · 1 pt · develop\n  what was built\n  tested: 4 pass\n'));
});

test('note, set and show', () => {
  assert.ok(run(['note', '7', 'fix: the label is cut off', '--first']).board.includes('- #7 In hand · M2 · 3 pts · develop\n  fix: the label is cut off\n  the short line\n'));
  refused(['note', '7'], /say what to note/);
  const set = run(['set', '3', '--milestone', 'M2', '--points', '5', '--title', 'An idea, placed']);
  assert.ok(set.board.includes('- #3 An idea, placed · M2 · 5 pts\n'));
  assert.deepEqual(parseBoard(set.board).problems.filter(known), []);
  refused(['set', '3'], /say what to set/);
  refused(['set', '3', '--milestone', 'M7'], /pm\/plan\.md has no M7/);
  assert.equal(run(['show', '7']).print, 'Doing\n- #7 In hand · M2 · 3 pts · develop\n  the short line\n');
  assert.equal(run(['show', '6']).print, 'Done\n- #6 Finished · M2 · 1 pt · 2026-10-13\n  what was built\n  tested: 4 pass\n');
  refused(['show', '99'], /there is no card #99/);
  refused(['bump', '7'], /there is no "card bump"/);
  refused(['move', '7', 'doing', '--stage', 'test'], /there is no --stage here/);
});

test('choose: the options become one "chosen" line, and a wrong pick is refused', () => {
  const q = run(['add', 'Which colour?', '-m', 'M2', '--lane', 'decision', '--note', 'for the header', '--option', 'Green (recommended)', '--option', 'Blue', '--option', 'Something else: tell Claude']).board;
  const r = run(['choose', '9', 'b'], q);
  assert.equal(r.said, '#9: chosen b) Blue');
  assert.equal(r.column, 'Needs your decision', 'it stays in its lane');
  assert.ok(r.board.includes('- #9 Which colour? · M2 · asked 2026-10-13\n  for the header\n  chosen 2026-10-13: b) Blue\n\n## Done'));
  assert.ok(!r.board.includes('a) Green'));
  assert.ok(run(['choose', '9', 'C)'], q).board.includes('  chosen 2026-10-13: c) Something else: tell Claude\n'));
  refused(['choose', '9', 'd'], /"d" is not one of #9's options; it has a, b or c: soloagile card choose 9 a/, q);
  refused(['choose', '9'], /say which option; it has a, b or c/, q);
  refused(['choose', '7', 'a'], /#7 has no options to choose from/);
  refused(['choose', '99', 'a'], /there is no card #99 on the board/);
});

test('the command writes the board and the page, archives a finished card, and writes nothing when it refuses', () => {
  const repo = mkdtempSync(join(tmpdir(), 'pm-card-'));
  mkdirSync(join(repo, 'pm'));
  const d = new Date();
  const now = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  writeFileSync(join(repo, 'pm', 'board.md'), BOARD.replace('- #3 An idea with no milestone · 2 pts', '- #3 An idea · M2 · 2 pts').replace('  the short line\n', '  the short line\n  done when: it works\n').replaceAll('2026-10-13', now));
  writeFileSync(join(repo, 'pm', 'plan.md'), PLAN);
  const card = (...args) => spawnSync(PM, ['card', ...args], { cwd: repo, encoding: 'utf8' });
  const board = () => readFileSync(join(repo, 'pm', 'board.md'), 'utf8');

  const before = board();
  const no = card('move', '7', 'look');
  assert.equal(no.status, 1);
  assert.match(no.stderr, /^soloagile: refused: #7 has no "tested:" line/);
  assert.equal(board(), before);

  const add = card('add', 'A new one', '--milestone', 'M2', '--points', '2', '--done-when', 'seen');
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /^soloagile: added #9 to Up next\n/);
  assert.equal(add.stderr, '', 'the board it leaves has nothing for the checker to say');
  assert.ok(readFileSync(join(repo, 'pm', 'index.html'), 'utf8').includes('A new one'));
  assert.match(readFileSync(join(repo, 'pm', 'history.md'), 'utf8'), /· Up next · #9 A new one · M2 · 2 pts/);

  card('note', '7', 'tested: 3 pass');
  card('note', '7', 'to look: needs your eyes: the page');
  card('move', '7', 'look');
  const done = card('move', '7', 'done');
  assert.match(done.stdout, /#7 is in Done\nsoloagile: 2 finished cards are in pm\/finished-cards\.md/, "#6 had no entry yet, so it is kept too");
  assert.ok(board().includes(`- #7 In hand · M2 · 3 pts · ${now}\n`));
  assert.ok(!board().includes('tested: 3 pass'));
  assert.ok(readFileSync(join(repo, 'pm', 'finished-cards.md'), 'utf8').includes('  the short line\n  done when: it works\n  tested: 3 pass\n'));
  assert.match(card('show', '7').stdout, /^Done\n- #7 .*\n  the short line\n  done when: it works\n  tested: 3 pass\n/);
  assert.match(card().stdout, /soloagile card add "<title>"/);
  assert.match(card().stdout, /soloagile card choose <number> <letter>/);
});

test('a card takes a guessed build time on add and set, written after its points', () => {
  const r = run(['add', 'Night vision mode', '--milestone', 'M2', '--points', '3', '--guess', '40', '--done-when', 'seen at night']);
  assert.ok(r.board.includes('- #9 Night vision mode · M2 · 3 pts · ~40 min\n'));
  assert.equal(lane(r.board, 'Up next').at(-1).guess, 40);
  const s = run(['set', '7', '--guess', '2.5h']);
  assert.ok(s.board.includes('- #7 In hand · M2 · 3 pts · ~2.5 h · develop\n'));
  assert.ok(run(['set', '7', '--guess', '90 min']).board.includes('- #7 In hand · M2 · 3 pts · ~90 min · develop\n'));
  refused(['set', '7', '--guess', 'soon'], /--guess takes a time/);
  refused(['add', 'Which way?', '--milestone', 'M2', '--lane', 'decision', '--option', 'a', '--option', 'b', '--guess', '20'], /a question has no size, so no guess/);
});

test('a milestone counts its cards on the board and finished, each once', async () => {
  const { milestoneCount } = await import('../src/card.js');
  const board = '# Board\n## Up next\n- #3 C · M2 · 1 pt\n- #4 D · M1 · 1 pt\n## Done\n- #1 A · M2 · 1 pt · 2026-10-01\n';
  const archive = '# Finished cards\n- #1 A · M2 · 1 pt · 2026-10-01\n  done when: x\n- #2 B · M2 · 2 pts · 2026-10-01\n';
  assert.equal(milestoneCount(board, archive, 'M2'), 3);
  assert.equal(milestoneCount(board, '', 'M1'), 1);
});

test('reword and unnote change or remove one detail line, found by how it starts', () => {
  const b = run(['note', '8', 'not before 2026-10-27'], BOARD).board;
  const r = run(['reword', '8', 'done when', 'done when: it is done, and tested'], b);
  assert.equal(r.said, '#8: reworded "done when: it is done, and tested"');
  assert.ok(r.board.includes('- #8 Queued · M2 · 2 pts\n  done when: it is done, and tested\n  not before 2026-10-27\n'));
  const u = run(['unnote', '8', 'NOT before'], b);
  assert.equal(u.said, '#8: removed "not before 2026-10-27"');
  assert.ok(u.board.includes('- #8 Queued · M2 · 2 pts\n  done when: it is done\n\n'));
  refused(['reword', '8', 'tested', 'tested: x'], /#8 has no detail line starting "tested"; its lines start: done when: it is done/);
  refused(['reword', '8', 'done when'], /say the start and the new line/);
  refused(['unnote', '8'], /say how the line starts/);
  const two = run(['note', '8', 'done when: again'], BOARD).board;
  refused(['unnote', '8', 'done'], /2 of #8's lines start "done"; say more of it/, two);
  refused(['unnote', '99', 'x'], /there is no card #99 on the board/);
});

test('drop takes a card off the board, and its reason goes in the decisions', () => {
  const r = run(['drop', '8', 'folded into #7'], BOARD);
  assert.equal(r.said, '#8 is off the board: folded into #7');
  assert.ok(!/#8 /.test(r.board));
  assert.equal(r.decision, '## 2026-10-13 · #8 dropped: Queued\n**Why:** folded into #7\n**The card:** Queued · M2 · 2 pts\n  done when: it is done\n');
  refused(['drop', '8'], /say why: soloagile card drop 8 "…"/);
  refused(['drop', '99', 'x'], /there is no card #99 on the board/);
  const md = '# Decisions\n\nNewest first.\n\n## 2026-10-01 · Old\n**Answer:** yes\n';
  assert.equal(addDecision(md, '## new\n'), '# Decisions\n\nNewest first.\n\n## new\n\n## 2026-10-01 · Old\n**Answer:** yes\n');
  assert.equal(addDecision('', '## new\n'), '# Decisions\n\n## new\n');
});

test('soloagile card drop writes the decision into pm/decisions.md', () => {
  const repo = mkdtempSync(join(tmpdir(), 'soloagile-drop-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'board.md'), BOARD);
  const r = spawnSync(PM, ['card', 'drop', '8', 'not needed'], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(repo, 'pm', 'decisions.md'), 'utf8'), /^## \d{4}-\d\d-\d\d · #8 dropped: Queued\n\*\*Why:\*\* not needed$/m);
});

test('move to decision can bring its options in the same step (#184)', () => {
  const r = run(['move', '7', 'decision', '--option', 'Tabs (recommended)', '--option', 'Something else: tell Claude']);
  assert.ok(r.board.includes('- #7 In hand · M2 · 3 pts · asked 2026-10-13\n  the short line\n  a) Tabs (recommended)\n  b) Something else: tell Claude\n'));
  // Options already on the card keep their letters; new ones follow on.
  const one = run(['note', '7', 'a) Tabs'], BOARD).board;
  assert.ok(run(['move', '7', 'decision', '--option', 'Other'], one).board.includes('  a) Tabs\n  b) Other\n'));
  refused(['move', '7', 'decision', '--option', 'Only one'], /needs at least two options/);
  refused(['move', '7', 'look', '--option', 'x'], /--option is for a question or design going to decision/);
});

test('reword can change the title, and set takes --done-when (#185)', () => {
  const t = run(['reword', '7', 'In hand', 'In hand, renamed']);
  assert.ok(t.board.includes('- #7 In hand, renamed · M2 · 3 pts · develop\n  the short line\n'));
  refused(['reword', '7', 'In hand'], /say the start and the new line.*set 7 --title/);
  // A detail line that starts the same way still wins over the title.
  assert.ok(run(['reword', '7', 'the', 'the new line']).board.includes('- #7 In hand · M2 · 3 pts · develop\n  the new line\n'));
  const d = run(['set', '8', '--done-when', 'done when: it ships']);
  assert.ok(d.board.includes('- #8 Queued · M2 · 2 pts\n  done when: it ships\n'));
  assert.ok(run(['set', '7', '--done-when', 'it works']).board.includes('  the short line\n  done when: it works\n'));
});

test('cardCommits lists the commits that name a card, not a longer number (#172)', () => {
  const log = '2026-10-29 aaa111 Two cards at once (#17, #172)\n2026-10-28 bbb222 Only #1720\n2026-10-27 ccc333 Start #172\n';
  assert.equal(cardCommits(log, 172), 'Commits:\n- 2026-10-29 aaa111 Two cards at once (#17, #172)\n- 2026-10-27 ccc333 Start #172\n');
  assert.equal(cardCommits(log, 9), 'Commits: none name this card\n');
});

test('move --top, --before and --after set a card\'s place in Up next, and the next move follows (#204)', async () => {
  const { nextText } = await import('../src/next.js');
  const three = BOARD.replace('- #8 Queued · M2 · 2 pts\n  done when: it is done\n', '- #8 Queued · M2 · 2 pts\n  done when: it is done\n- #10 Second · M2 · 1 pt\n  done when: two\n- #11 Third · M2 · 1 pt\n  done when: three\n').replace('## Doing\n- #7 In hand · M2 · 3 pts · develop\n  the short line\n', '## Doing\n');
  const order = (b) => lane(b, 'Up next').map((c) => c.id);
  const top = run(['move', '11', '--top'], three);
  assert.deepEqual(order(top.board), [11, 8, 10]);
  assert.equal(top.said, '#11 is first in Up next');
  assert.ok(top.board.includes('## Up next\n- #11 Third · M2 · 1 pt\n  done when: three\n- #8'), 'its lines come with it');
  assert.match(nextText(parseBoard(top.board), { name: 'Demo', today }), /Next move: start #11 Third/);
  assert.deepEqual(order(run(['move', '8', '--after', '11'], three).board), [10, 11, 8]);
  assert.deepEqual(order(run(['move', '#11', '--before', '#10'], three).board), [8, 11, 10]);
  // An idea comes into Up next at a place when the lane is named.
  const idea = three.replace('- #3 An idea with no milestone · 2 pts', '- #3 An idea · M2 · 2 pts');
  assert.deepEqual(order(run(['move', '3', 'next', '--before', '10'], idea).board), [8, 3, 10, 11]);
  refused(['move', '3', '--top'], /is in Ideas, not Up next; .*card move 3 next --top/, idea);
  refused(['move', '11', 'doing', '--top'], /a place in Up next only/, three);
  refused(['move', '11', '--before', '6'], /#6 is not in Up next \(it is in Done\)/, three);
  refused(['move', '11', '--after', '11'], /next to itself/, three);
  refused(['move', '11', '--top', '--after', '8'], /give one place/, three);
});

test('milestone move reorders pm/plan.md, Up next follows, and a new card joins its milestone\'s group (#205)', async () => {
  const { moveMilestone, orderUpNext } = await import('../src/card.js');
  const plan = '# Demo\n\n## Milestones\n\n### M1 — One · not started\nshort: One\nCards: #1\n\n### M2 — Two · not started\nshort: Two\n\nDone when: two.\n\n\n### M3 — Three · not started\nshort: Three\n\n## Notes\nkept\n';
  const board = '# Board\n<!-- next-id: 9 -->\n\n## Ideas\n\n## Up next\n- #1 a · M1 · 1 pt\n  done when: a\n- #2 b · M3 · 1 pt\n  done when: b\n- #3 c · M2 · 1 pt\n  done when: c\n- #4 d · M1 · 1 pt\n  done when: d\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n';
  const order = (b) => lane(b, 'Up next').map((c) => c.id);
  const heads = (p) => [...p.matchAll(/^### (M\d+)/gm)].map((m) => m[1]);
  assert.deepEqual(order(orderUpNext(board, plan)), [1, 4, 3, 2], 'grouped by the plan\'s order, each keeping its place in its group');
  const top = moveMilestone(plan, board, { id: 'M3', top: true });
  assert.deepEqual(heads(top.plan), ['M3', 'M1', 'M2']);
  assert.ok(top.plan.includes('### M3 — Three · not started\nshort: Three\n\n### M1 — One'), 'the section moves whole');
  assert.ok(top.plan.endsWith('Done when: two.\n\n## Notes\nkept\n'), 'what follows the milestones is kept');
  assert.deepEqual(order(top.board), [2, 1, 4, 3]);
  assert.equal(top.said, 'M3 is first in pm/plan.md; Up next follows the new order');
  assert.deepEqual(heads(moveMilestone(plan, board, { id: 'M1', after: 'M2' }).plan), ['M2', 'M1', 'M3']);
  assert.deepEqual(heads(moveMilestone(plan, board, { id: 'M3', before: 'M2' }).plan), ['M1', 'M3', 'M2']);
  assert.deepEqual(parsePlan(top.plan).milestones.map((m) => m.short), ['Three', 'One', 'Two']);
  for (const [opts, why] of [[{ id: 'M9', top: true }, /no M9 \(it has M1, M2, M3\)/], [{ id: 'M1' }, /give one place/], [{ id: 'M1', after: 'M1' }, /next to itself/], [{ id: 'M1', before: 'M7' }, /no M7/]]) {
    assert.throws(() => moveMilestone(plan, board, opts), (e) => e instanceof Refused && why.test(e.message));
  }
  // card add: the end of its milestone's group, or before the first later milestone.
  const add = (b, m) => runCard(['add', 'new', '--milestone', m, '--points', '1', '--done-when', 'x'], { board: b, plan, archive: '', today }).board;
  const grouped = orderUpNext(board, plan);
  assert.deepEqual(order(add(grouped, 'M1')), [1, 4, 9, 3, 2]);
  assert.deepEqual(order(add(grouped, 'M2')), [1, 4, 3, 9, 2]);
  assert.deepEqual(order(add(grouped.replace('- #3 c · M2 · 1 pt\n  done when: c\n', ''), 'M2')), [1, 4, 9, 2], 'no M2 card yet: before the first later one');
  assert.deepEqual(order(add(grouped, 'M3')), [1, 4, 3, 2, 9], 'the last milestone: the foot');
});

test('add --still-works: each becomes a "still works:" line after the done when (#320)', () => {
  const r = run(['add', 'Night vision mode', '--milestone', 'M2', '--points', '3', '--done-when', 'seen at night', '--still-works', 'day mode keeps its colours', '--still-works', 'the clock still ticks']);
  assert.ok(r.board.includes('- #9 Night vision mode · M2 · 3 pts\n  done when: seen at night\n  still works: day mode keeps its colours\n  still works: the clock still ticks\n'));
  const card = lane(r.board, 'Up next').find((c) => c.id === 9);
  assert.deepEqual(card.details, ['done when: seen at night', 'still works: day mode keeps its colours', 'still works: the clock still ticks']);
});

test('a move takes the whole card, blank lines and all; card note drops blank lines; a title with a line break is refused (#343)', () => {
  const plan = '# P\n\n## Milestones\n\n### M1 — One · in progress\nshort: One\nCards: #1, #2\nDone when: x\n';
  const board = '# Board\n<!-- next-id: 3 -->\n\n## Ideas\n\n## Up next\n- #1 First · M1 · 1 pt\n  done when: a\n- #2 Second · M1 · 1 pt\n  done when: b\n  tested: a\n\n  more detail\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n';
  const moved = runCard(['move', '2', 'doing'], { board, plan, archive: '', today: '2026-12-10' }).board;
  const doing = parseBoard(moved).columns.find((c) => c.name === 'Doing').cards;
  assert.deepEqual(doing[0].details, ['done when: b', 'tested: a', 'more detail'], 'every line went with it');
  const next = parseBoard(moved).columns.find((c) => c.name === 'Up next').cards;
  assert.deepEqual(next.map((c) => [c.id, c.details]), [[1, ['done when: a']]], 'nothing was left behind on #1');
  const noted = runCard(['note', '1', 'tested: a\n\nmore'], { board, plan, archive: '', today: '2026-12-10' }).board;
  assert.match(noted, /  done when: a\n  tested: a\n  more\n- #2/);
  for (const argv of [['add', 'Two\n## Doing', '--milestone', 'M1', '--points', '1', '--done-when', 'x'], ['set', '1', '--title', 'A\nB'], ['reword', '1', 'First', 'A\nB']]) {
    assert.throws(() => runCard(argv, { board, plan, archive: '', today: '2026-12-10' }), /title is one line/, argv[0]);
  }
});

test('a milestone moves to in progress when its first card starts (#288)', async () => {
  const { startMilestone } = await import('../src/card.js');
  const plan = '# P\n\n## Milestones\n\n### M1 — One · in progress\nshort: One\n\n### M2 — Two · not started\nshort: Two\n';
  assert.match(startMilestone(plan, 'M2'), /### M2 — Two · in progress\n/);
  assert.equal(startMilestone(plan, 'M1'), null, 'already started');
  assert.equal(startMilestone(plan, 'M9'), null, 'not there');
  const repo = mkdtempSync(join(tmpdir(), 'pm-start-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'plan.md'), plan);
  writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 3 -->\n\n## Ideas\n\n## Up next\n- #2 A card · M2 · 1 pt\n  done when: x\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n');
  const PM = fileURLToPath(new URL('../bin/soloagile', import.meta.url));
  const r = spawnSync(PM, ['card', 'move', '2', 'doing'], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /M2 is in progress/);
  assert.match(readFileSync(join(repo, 'pm', 'plan.md'), 'utf8'), /### M2 — Two · in progress/);
});

test("move to done: the card's to look line goes, and every other line stays (#371)", () => {
  const board = BOARD.replace('## Needs your look\n', '## Needs your look\n- #5 Built · M2 · 2 pts · live 2026-10-12\n  done when: it works\n  tested: 4 pass\n  To look: open the page\n  note: it has a place to look at\n');
  const lines = run(['move', '5', 'done'], board).board.split('\n');
  const at = lines.findIndex((l) => l.startsWith('- #5 '));
  assert.deepEqual(lines.slice(at + 1, at + 4), ['  done when: it works', '  tested: 4 pass', '  note: it has a place to look at']);
  assert.doesNotMatch(lines.join('\n'), /open the page/);
  assert.match(run(['move', '5', 'doing'], board).board, /To look: open the page/, 'a card sent back keeps it');
});

// #373, #381: the nothing-to-see habit lets a card nobody needs to see go to Done on its check.
test('move done --nothing-to-see: only with its habit on, only to Done, never a needs-your-eyes card (#373)', () => {
  const game = (words, board = BOARD) => runCard(words, { board, plan: PLAN, archive: ARCHIVE, today, onCheck: true });
  const ready = BOARD.replace('  the short line', '  the short line\n  tested: 4 pass\n  to look: nothing to see: a refactor');
  const r = game(['move', '7', 'done', '--nothing-to-see', 'node --test'], ready);
  const done = lane(r.board, 'Done').find((c) => c.id === 7);
  assert.deepEqual(done.date, { label: 'checked', value: today });
  assert.match(r.board, /- #7 In hand · M2 · 3 pts · checked 2026-10-13\n {2}the short line\n {2}tested: 4 pass\n {2}nothing to see: done when node --test passed, without a look/);
  assert.match(r.said, /#7 is in Done, checked 2026-10-13/);
  assert.throws(() => game(['move', '7', 'look', '--nothing-to-see', 'x'], ready), /--nothing-to-see is for a card going to Done/);
  assert.throws(() => game(['move', '7', 'done', '--nothing-to-see', ' '], ready), /name the check that passed/);
  const eyes = BOARD.replace('  the short line', '  tested: 4 pass\n  to look: needs your eyes: the new sky');
  assert.throws(() => game(['move', '7', 'done', '--nothing-to-see', 'node --test'], eyes), /needs the user's eyes, so it waits for their look/);

});

test('still works: with the nothing-to-see habit off a card needs the user\'s yes for Done; a plain move to Done is unchanged (#373)', () => {
  refused(['move', '7', 'done', '--nothing-to-see', 'node --test'], /only the user's yes moves a card to Done here; --nothing-to-see works only with the nothing-to-see habit on/);
  const plain = lane(run(['move', '7', 'done']).board, 'Done').find((c) => c.id === 7);
  assert.deepEqual(plain.date, { label: null, value: today });
});

test('a game project warns when a second milestone starts while one is open (#373)', async () => {
  const { openMilestones } = await import('../src/card.js');
  const plan = '# P\n\n## Milestones\n\n### M1 — One · in progress\nshort: One\n\n### M2 — Two · not started\nshort: Two\n\n### M3 — Three · done 2026-10-01\n';
  assert.deepEqual(openMilestones(plan), ['M1']);
  const repo = mkdtempSync(join(tmpdir(), 'pm-game-'));
  mkdirSync(join(repo, 'pm'));
  const board = '# Board\n<!-- next-id: 4 -->\n\n## Ideas\n\n## Up next\n- #2 A card · M2 · 1 pt\n  done when: x\n- #3 Another · M2 · 1 pt\n  done when: x\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n';
  const fresh = () => { writeFileSync(join(repo, 'pm', 'plan.md'), plan); writeFileSync(join(repo, 'pm', 'board.md'), board); };
  const move = () => spawnSync(PM, ['card', 'move', '2', 'doing'], { cwd: repo, encoding: 'utf8' });
  fresh();
  assert.doesNotMatch(move().stdout, /warning/, 'without the game habit, no warning');
  fresh();
  spawnSync(PM, ['set', 'game', 'on'], { cwd: repo });
  const r = move();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /M2 is in progress\nsoloagile: warning: M1 is in progress too; a game keeps one milestone open at a time/);
  const again = spawnSync(PM, ['card', 'move', '3', 'doing'], { cwd: repo, encoding: 'utf8' });
  assert.doesNotMatch(again.stdout, /warning/, 'a milestone already open says nothing new');
  spawnSync(PM, ['card', 'note', '2', 'tested: 4 pass'], { cwd: repo });
  spawnSync(PM, ['card', 'note', '2', 'to look: nothing to see: a check'], { cwd: repo });
  const shots = join(tmpdir(), 'pm-shots-game373');
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, 'for.json'), JSON.stringify({ repo: realpathSync(repo), cards: [2] }));
  const done = spawnSync(PM, ['card', 'move', '2', 'done', '--nothing-to-see', 'node --test'], { cwd: repo, encoding: 'utf8' });
  assert.equal(existsSync(shots), false, "a card done on its check has its shots folders cleared, as a look's are");
  assert.equal(done.status, 0, done.stderr);
  assert.match(readFileSync(join(repo, 'pm', 'board.md'), 'utf8'), /- #2 A card · M2 · 1 pt · checked \d{4}-\d{2}-\d{2}\n/);
});

// Code review of #373: the nothing-to-see move fails closed.
test('--nothing-to-see needs a built card: from Doing or a look, with a tested: line and a "nothing to see" line; any "needs your eyes" refuses (#373 review)', () => {
  const game = (words, board) => runCard(words, { board, plan: PLAN, archive: ARCHIVE, today, onCheck: true });
  const with7 = (lines) => BOARD.replace('  the short line', lines.map((l) => `  ${l}`).join('\n'));
  const go = (board) => game(['move', '7', 'done', '--nothing-to-see', 'node --test'], board);
  assert.match(go(with7(['tested: 4 pass', 'to look: nothing to see: a refactor'])).board, /checked 2026-10-13/);
  assert.throws(() => go(with7(['to look: nothing to see: a refactor'])), /no "tested:" line/);
  assert.throws(() => go(with7(['tested: 4 pass'])), /no "to look: nothing to see" line/);
  assert.throws(() => go(with7(['tested: 4 pass', 'to look: nothing to see', 'needs your eyes: the Heat button'])), /needs the user's eyes/);
  assert.throws(() => go(with7(['tested: 4 pass', 'to look, needs your eyes: the sky'])), /needs the user's eyes/);
  const queued = BOARD.replace('  done when: it is done', '  done when: it is done\n  tested: 4 pass\n  to look: nothing to see');
  assert.throws(() => game(['move', '8', 'done', '--nothing-to-see', 'node --test'], queued), /only a card built in Doing or waiting for a look/);
});

// #383: a job for the user's hands.
const HANDS_BOARD = '# Board\n<!-- next-id: 9 -->\n\n## Ideas\n\n## Up next\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n- #7 Measure the plugs · M1 · 1 pt · asked 2026-12-01\n  a) I will measure\n  b) Skip\n- #8 Boot it · M1 · 1 pt · asked 2026-12-01\n  a) Yes\n  b) No\n\n## Done\n';
test('a job for the hands gets its own lane, brought by its first card (#383)', () => {
  const at = (argv, board = HANDS_BOARD) => runCard(argv, { board, plan: '', archive: '', today: '2026-12-30' });
  const one = at(['move', '7', 'hands', '--place', 'Bench', '--tool', 'calipers']);
  const two = at(['move', '8', 'hands', '--place', 'Desk'], one.board);
  const { columns, problems } = parseBoard(two.board);
  assert.deepEqual(problems, []);
  assert.deepEqual(columns.slice(-2).map((c) => c.name), ['Your hands', 'Done']);
  assert.deepEqual(columns.at(-2).cards.map((c) => [c.id, placeOf(c)]), [[7, { place: 'Bench', tool: 'calipers' }], [8, { place: 'Desk', tool: null }]]);
  const again = at(['move', '7', 'hands', '--place', 'Desk', '--tool', 'ruler'], two.board);
  assert.equal(again.board.match(/place: /g).length, 2);
  assert.throws(() => at(['move', '7', 'hands']), /say where the job is done/);
  assert.throws(() => at(['move', '7', 'next', '--place', 'Bench']), /for a job for the user's hands/);
  assert.ok(parseBoard(two.board.replace('  place: Desk\n', '')).problems.some((p) => p.includes('no "place:" line')));
});
