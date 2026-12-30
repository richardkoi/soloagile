// The Your hands lane (#383): jobs only the user can do, by place and tool, on the page, the
// home page, the session start, `soloagile next`, `board --json` and the Flow chart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import './isolate.js';
import { parseBoard } from '../src/board.js';
import { buildProject, readTemplate } from '../src/build.js';
import { parseHistory } from '../src/history.js';
import { listProjects, renderHome } from '../src/home.js';
import { boardJson } from '../src/json.js';
import * as nextMod from '../src/next.js';
import { renderPage } from '../src/page.js';
import { burnup, flow } from '../src/reports.js';
import { startSummary } from '../src/session.js';
import { findBrowser, withPage } from '../src/shots.js';

const builtAt = new Date(2026, 11, 30, 12, 0);
const TODAY = '2026-12-30';
const noBrowser = { skip: !findBrowser() && 'no browser here' };
const template = readTemplate('page.html');

// geiger's jobs, out of order on purpose: the multimeter job sits among the calipers ones,
// and a Bench job comes after the Desk one.
const JOBS = [
  [54, 'Measure the USB-A plugs', 'M2', 'Bench · calipers'],
  [82, 'Volts at P3', 'M12', 'Bench · multimeter'],
  [55, 'Measure standoffs', 'M2', 'Bench · calipers'],
  [38, 'Plug the Freenove into the desktop', 'M4', 'Desk · USB cable'],
  [72, "Measure the speaker's real depth", 'M11', 'Bench · calipers'],
  [85, 'Power draw of each board', 'M12', 'Bench · USB meter'],
  [41, 'Boot the meter with no Wi-Fi', 'M6', 'Away from Wi-Fi'],
];
const jobs = (list = JOBS) => list.map(([id, title, ms, place]) => `- #${id} ${title} · ${ms} · 1 pt · asked 2026-12-20\n  done when: measured\n  place: ${place}`).join('\n');
const DECIDE = '- #73 Tray magnet pockets? · M11 · asked 2026-12-28\n  a) yes';
const boardMd = ({ hands = jobs(), decide = DECIDE, doing = '', next = '', look = '' } = {}) => `# Board
<!-- next-id: 200 -->
## Ideas
- #91 Web server in its own task · M10 · 2 pts
## Up next
${next}
## Doing
${doing}
## Needs your look
${look}
## Needs your decision
${decide}
${hands === null ? '' : `## Your hands\n${hands}\n`}## Done
`;
const PLAN = `# Geiger\n${[2, 4, 6, 10, 11, 12].map((n) => `### M${n} — Milestone ${n} · in progress`).join('\n')}\n`;
const page = (board) => renderPage({ name: 'geiger', md: { board, plan: PLAN, releases: '', overview: '', decisions: '', links: '' }, builtAt, template });
const lanesOf = (html) => [...html.matchAll(/<section class="lane lane-([a-z-]+)"/g)].map((m) => m[1]);
const lane = (html, key) => html.split(`<section class="lane lane-${key}"`)[1].split('</section>')[0];
const groupsOf = (html) => [...lane(html, 'hands').matchAll(/<li class="hand-group">.*?<\/li>/g)].map((m) => m[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

function project(board, root = mkdtempSync(join(tmpdir(), 'pm-hands-'))) {
  const repo = join(root, 'geiger');
  mkdirSync(join(repo, 'pm'), { recursive: true });
  writeFileSync(join(repo, 'pm', 'board.md'), board);
  writeFileSync(join(repo, 'pm', 'plan.md'), PLAN);
  return { root, repo, out: buildProject(repo, builtAt).out };
}

test('the lane sits right after Waiting on you, its cards grouped by place, then tool, in order of first appearance (#383)', () => {
  const { html, problems } = page(boardMd());
  assert.deepEqual(problems, []);
  assert.deepEqual(lanesOf(html), ['waiting', 'hands', 'doing', 'up-next', 'ideas', 'done']);
  assert.match(lane(html, 'hands'), /<h2 class="lane-name">Your hands<\/h2><span class="lane-count">7<\/span>/);
  assert.match(lane(html, 'hands'), /jobs only you can do/);
  assert.deepEqual(groupsOf(html), ['Bench · calipers 3', 'Bench · multimeter 1', 'Bench · USB meter 1', 'Desk · USB cable 1', 'Away from Wi-Fi · no tool 1']);
  const ids = [...lane(html, 'hands').matchAll(/data-id="(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(ids, [54, 55, 72, 82, 85, 38, 41]);
  assert.match(lane(html, 'hands'), /<li class="card-x card-hands"[^>]*><div class="card-top"><span class="st st-hands">.*?Hands<\/span>/);
});

test("a hands job's face doesn't repeat its place, which its heading says; its pop-up does (#383)", () => {
  const { html } = page(boardMd({ hands: '- #41 Boot it · M6 · 1 pt\n  place: Desk · USB cable\n  done when: it boots' }));
  assert.match(lane(html, 'hands'), /<p class="card-note">done when: it boots<\/p>/);
  assert.match(lane(html, 'hands'), /<b class="detail-label">place:<\/b> Desk · USB cable/);
});

test("hands jobs are not in Waiting on you, nor in the Board tab's badge (#383)", () => {
  const { html } = page(boardMd());
  assert.match(lane(html, 'waiting'), /<span class="lane-count">1<\/span>/);
  assert.doesNotMatch(lane(html, 'waiting'), /#54|#82/);
  assert.match(html, /<span class="badge">1</);
});

test('a board with no hands jobs keeps its five lanes, with or without the empty heading (#383)', () => {
  for (const hands of [null, '']) {
    const { html, problems } = page(boardMd({ hands }));
    assert.deepEqual(problems, []);
    assert.deepEqual(lanesOf(html), ['waiting', 'doing', 'up-next', 'ideas', 'done']);
  }
});

test("the key has a Hands row, and names the lane's colour (#383)", () => {
  const key = page(boardMd()).html.match(/<section class="key"[^]*?<\/section>/)[0];
  assert.match(key, /<span class="st st-hands">[^]*?Hands<\/span><\/span><span class="key-name">Hands<\/span>/);
  assert.match(key, /<i class="card-hands"><\/i>/);
  assert.match(key, /teal/);
});

test('an approved Doing card wears an "Approved, to merge" chip on its face and in its pop-up; another does not (#383)', () => {
  const { html } = page(boardMd({ doing: "- #12 Built · M2 · 1 pt · release\n  done when: x\n  approved 2026-12-29: waits for its merge and checks\n- #13 Building · M2 · 1 pt\n  done when: approved 2026-12-29: not at the line's start" }));
  const chip = /<span class="tag st-go">(?:(?!<\/span>).)*Approved, to merge<\/span>/g;
  const [first, second] = lane(html, 'doing').split('data-id="13"');
  assert.equal(first.match(chip)?.length, 2, 'the face and the pop-up');
  assert.doesNotMatch(second, chip);
  const waiting = page(boardMd({ look: '- #14 Look · M2 · 1 pt · live 2026-12-29\n  tested: x\n  approved 2026-12-29: waits for its merge and checks' }));
  assert.doesNotMatch(waiting.html, chip, 'only in Doing');
});

test('the home page counts hands jobs apart from what waits (#383)', () => {
  const { root } = project(boardMd());
  const [p] = listProjects(root, TODAY);
  assert.equal(p.hands, 7);
  assert.equal(p.decide, 1);
  const home = (projects) => renderHome({ projects, builtAt, template: readTemplate('home.html') }).html;
  assert.match(home([p]), /<span class="st st-hands">.*?7 Hands<\/span>/);
  assert.match(home([p]), /1 project · <b>1 waiting on you<\/b> · 7 jobs for your hands/);

  const only = listProjects(project(boardMd({ decide: '', hands: jobs(JOBS.slice(0, 1)) })).root, TODAY);
  const html = home(only);
  assert.match(html, /1 Hands/);
  assert.match(html, /1 project · 1 job for your hands/);
  assert.doesNotMatch(html, /nothing waiting/i);
  assert.match(html, /<a class="proj" /, 'the amber rail is for decisions and looks');
});

const GROUPS = 'Bench · calipers #54 #55 #72; Bench · multimeter #82; Bench · USB meter #85; Desk · USB cable #38; Away from Wi-Fi #41';

test('session start: the lane in one line for Claude, and its count for the user (#383)', () => {
  const { message, context } = startSummary(project(boardMd()).repo, { today: TODAY });
  assert.match(message, /^Geiger · 1 decision waiting on you · 7 jobs for your hands · /);
  assert.ok(context.split('\n').includes(`Your hands (jobs only the user can do, not a decision or look): ${GROUPS}`), context);
  const only = startSummary(project(boardMd({ decide: '' })).repo, { today: TODAY }).message;
  assert.match(only, /^Geiger · 7 jobs for your hands · say/);
  const none = startSummary(project(boardMd({ hands: null })).repo, { today: TODAY });
  assert.doesNotMatch(none.message + none.context.split('Board for')[1], /your hands/i);
});

test('soloagile next: the lane in one line, and only when it has jobs (#383)', () => {
  const next = (md) => nextMod.nextText(parseBoard(md), { name: 'Geiger', today: TODAY });
  assert.ok(next(boardMd()).split('\n').includes(`Your hands: ${GROUPS}`));
  assert.match(next(boardMd()), /^Geiger · 1 decision, 0 looks, 0 doing, 0 up next, 7 for your hands$/m);
  assert.doesNotMatch(next(boardMd({ hands: null })), /hands/);
});

test('board --json: the lane is listed when the board has it, and always counted (#383)', () => {
  const json = (md) => boardJson({ boardMd: md, planMd: PLAN, name: 'geiger', today: TODAY, page: 'x' });
  const j = json(boardMd());
  assert.deepEqual(j.lanes.map((l) => l.name), ['Ideas', 'Up next', 'Doing', 'Needs your look', 'Needs your decision', 'Your hands']);
  assert.equal(j.lanes.at(-1).cards.length, 7);
  assert.equal(j.counts.hands, 7);
  assert.equal(j.counts.waiting, 1);
  assert.equal(json(boardMd({ hands: null })).counts.hands, 0);
  assert.ok(j.milestones.some((m) => m.id === 'M4'), 'a milestone with only a hands job is still open');
});

test('Flow counts a hands job as waiting on the user, and the burn-up keeps its points when it is done (#383)', () => {
  const log = parseHistory([
    '- 2026-12-01 09:00 · Up next · #1 Measure · M1 · 3 pts',
    '- 2026-12-01 10:00 · Your hands · #1 Measure · M1 · 3 pts',
    '- 2026-12-01 11:00 · Done · #1 Measure · M1',
  ].join('\n'));
  assert.deepEqual(flow(log).map((s) => s.waiting), [0, 1, 0]);
  const { total, built, approved } = burnup(log).at(-1);
  assert.deepEqual([total, built, approved], [3, 3, 3]);
});

test("a look that can't happen yet says why: its held line before its date (#381)", () => {
  const card = (tail, details = []) => ({ ...parseBoard(`## Needs your look\n- #5 A look · M1 · ${tail}\n`).columns[0].cards[0], details });
  assert.equal(nextMod.laterWhy(card('from 2027-01-05')), 'from 2027-01-05');
  assert.equal(nextMod.laterWhy(card('live 2026-12-20', ['tested: x', 'held: until the next match'])), 'held: until the next match');
  assert.equal(nextMod.laterWhy(card('from 2026-12-01', ['held: until the next match'])), 'held: until the next match');
});

// ---------- in a browser ----------

const at = (out, width, fn) => withPage(pathToFileURL(out).href, async (p) => {
  await p.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
  await new Promise((ok) => setTimeout(ok, 300));
  return fn(async (expression) => (await p.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value, p);
});

test('six lanes in one row on a desktop, folded or not, each name in full at 1400px; second on a phone (#383)', noBrowser, async () => {
  const { out } = project(boardMd({ next: Array.from({ length: 12 }, (_, i) => `- #${100 + i} Next ${i} · M6 · 2 pts\n  done when: x`).join('\n') }));
  const look = `(() => {
    const ls = [...document.querySelectorAll('.lane')].map((l) => ({ l, r: l.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    return { order: ls.map(({ l }) => l.querySelector('.lane-name').textContent).join(', '), rows: new Set(ls.map(({ r }) => r.top)).size,
      wide: document.documentElement.scrollWidth > innerWidth,
      right: Math.max(...ls.map(({ r }) => Math.round(r.right))), edge: Math.round(document.querySelector('.lanes').getBoundingClientRect().right),
      narrow: ls.filter(({ r }) => r.width < 60).map(({ l }) => l.querySelector('.lane-name').textContent).join(', '),
      heads: new Set(ls.filter(({ r }) => r.width > 60).map(({ l }) => Math.round(l.querySelector('.lane-head').getBoundingClientRect().height))).size,
      cut: ls.filter(({ l, r }) => { const n = l.querySelector('.lane-name'); return r.width > 60 && n.scrollWidth > n.clientWidth; }).map(({ l }) => l.querySelector('.lane-name').textContent).join(', ') };
  })()`;
  const fold = (key) => `document.querySelector('.lane-${key} .lane-fold').click()`;
  const seen = await at(out, 1400, async (run) => {
    const steps = { open: await run(look) };
    await run(fold('ideas'));
    steps.ideas = await run(look);
    await run(fold('done'));
    steps.both = await run(look);
    await run(fold('ideas'));
    steps.done = await run(look);
    return steps;
  });
  for (const [step, narrow] of [['open', ''], ['ideas', 'Ideas'], ['both', 'Done, Ideas'], ['done', 'Done']]) {
    const s = seen[step];
    assert.equal(s.order, 'Waiting on you, Your hands, Doing, Up next, Done, Ideas', step);
    assert.equal(s.rows, 1, `${step}: one row`);
    assert.equal(s.narrow, narrow, `${step}: only a folded lane is a strip`);
    assert.equal(s.right, s.edge, `${step}: the lanes fill the row`);
    assert.equal(s.heads, 1, `${step}: the first cards line up`);
    assert.equal(s.cut, '', `${step}: no lane name is cut`);
    assert.equal(s.wide, false, step);
  }
  const phone = await at(out, 360, (run) => run(look));
  assert.equal(phone.order, 'Waiting on you, Your hands, Doing, Up next, Ideas, Done');
  assert.equal(phone.wide, false);
});

test("six in a row, nothing on a card's face runs past its edge, and a milestone's number is never cut (#383)", noBrowser, async () => {
  const { repo, out } = project(boardMd({ decide: `${DECIDE}\n  b) no\n  c) later`, look: '- #64 No false alarms · M10 · 3 pts · live 2026-12-08\n  tested: x', doing: '- #12 Built · M12 · 3 pts · ~40 min · release\n  done when: x\n  approved 2026-12-29: waits for its merge and checks' }));
  // geiger's own #73, a question with a picture of each option, ran its number over the edge.
  const pic = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  mkdirSync(join(repo, 'pm', 'designs'), { recursive: true });
  for (const o of ['a', 'b', 'c']) writeFileSync(join(repo, 'pm', 'designs', `73-${o}.png`), pic);
  writeFileSync(join(repo, 'pm', 'plan.md'), PLAN.replace(/^### M11 .*$/m, '$&\nshort: Case review fixes'));
  buildProject(repo, builtAt);
  const over = `[...document.querySelectorAll('.lane-body > .card-x')].flatMap((card) => {
    const edge = card.getBoundingClientRect().right;
    const past = [...card.querySelectorAll(':scope > :not(dialog), :scope > :not(dialog) *')].filter((e) => e.getBoundingClientRect().right > edge).map((e) => e.className || e.tagName);
    const ms = card.querySelector('.card-top .tag-proj');
    return [...past, ...(ms.scrollWidth > ms.clientWidth ? ['cut ' + ms.textContent] : [])].map((w) => card.dataset.id + ' ' + w);
  }).join(', ')`;
  // Its tags take two rows at most, not three, so the milestone's name gives way to its number.
  const rows = `new Set([...document.querySelector('.lane-waiting [data-id="73"] .card-top').children].map((e) => Math.round(e.getBoundingClientRect().top / 12))).size`;
  for (const width of [1400, 1280]) {
    assert.equal(await at(out, width, (run) => run(over)), '', `at ${width}px`);
    assert.ok(await at(out, width, (run) => run(rows)) <= 2, `two rows of tags at ${width}px`);
  }
});

test("the milestone menu, Show all and search work around the lane's headings (#383)", noBrowser, async () => {
  const many = Array.from({ length: 12 }, (_, i) => [100 + i, i === 11 ? 'Zebra job' : `Job ${i}`, i < 9 ? 'M2' : 'M4', i < 3 ? 'Bench · calipers' : i < 11 ? 'Desk · USB cable' : 'Roof · ladder']);
  const { out } = project(boardMd({ hands: jobs(many) }));
  const state = `({ groups: [...document.querySelectorAll('.lane-hands .hand-group')].filter((g) => g.offsetHeight > 0).map((g) => g.innerText.replace(/\\s+/g, ' ').trim()),
    cards: [...document.querySelectorAll('.lane-hands .card-x')].filter((c) => c.offsetHeight > 0).length,
    count: document.querySelector('.lane-hands .lane-count').textContent,
    more: document.querySelector('.lane-hands .lane-more')?.offsetParent ? document.querySelector('.lane-hands .lane-more').textContent : '' })`;
  const pick = (ms) => `(() => { const m = document.querySelector('.ms-filter select'); m.value = '${ms}'; m.dispatchEvent(new Event('change')); })()`;
  const type = (q) => `(() => { const b = document.querySelector('.card-find input'); b.value = '${q}'; b.dispatchEvent(new Event('input')); })()`;
  const steps = await at(out, 1400, async (run) => {
    const s = { start: await run(state) };
    await run(pick('M4'));
    s.m4 = await run(state);
    await run(pick('M10'));
    s.none = await run(state);
    await run(pick(''));
    await run(type('zebra'));
    s.zebra = await run(state);
    await run(type(''));
    await run(`document.querySelector('.lane-hands .lane-more').click()`);
    s.all = await run(state);
    return s;
  });
  const all = ['Bench · calipers 3', 'Desk · USB cable 8', 'Roof · ladder 1'];
  assert.deepEqual(steps.start, { groups: all.slice(0, 2), cards: 10, count: '12', more: 'Show all 12' });
  assert.deepEqual(steps.m4, { groups: ['Desk · USB cable 2', 'Roof · ladder 1'], cards: 3, count: '3', more: '' });
  assert.deepEqual(steps.none, { groups: [], cards: 0, count: '0', more: '' });
  assert.deepEqual([steps.zebra.groups, steps.zebra.cards], [all, 12], 'while searching every card shows');
  assert.deepEqual(steps.all, { groups: all, cards: 12, count: '12', more: 'Show the first 10' });
  const phone = await at(out, 360, (run) => run(state));
  assert.deepEqual([phone.cards, phone.more], [5, 'Show all 12']);
});

test('the Hands pill and the Approved chip read at 4.5:1 or better on their cards, light and dark (#383)', noBrowser, async () => {
  const { out } = project(boardMd({ doing: '- #12 Built · M2 · 1 pt\n  done when: x\n  approved 2026-12-29: waits for its merge and checks' }));
  // Paints each background from the page in to the pill, one over the other, then its text.
  const contrast = (sel) => `(() => {
    const el = document.querySelector('${sel}'), c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const paint = (colour) => { c.fillStyle = colour; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const up = []; for (let e = el; e; e = e.parentElement) up.unshift(e);
    let bg; for (const e of up) bg = paint(getComputedStyle(e).backgroundColor);
    const [a, b] = [lum(bg), lum(paint(getComputedStyle(el).color))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  })()`;
  const seen = await at(out, 1400, async (run, p) => {
    const got = {};
    for (const theme of ['light', 'dark']) {
      await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      got[`${theme} hands`] = await run(contrast('.lane-hands .st-hands'));
      got[`${theme} approved`] = await run(contrast('.lane-doing .st-go'));
    }
    return got;
  });
  for (const [what, ratio] of Object.entries(seen)) assert.ok(ratio >= 4.5, `${what}: ${ratio}`);
});

// From Milo's review.
test('a place or an approval is left off the face only where the lane shows it another way (#383, #384)', () => {
  const YES = 'approved 2026-12-29: waits for its merge and checks';
  const { html } = page(boardMd({ next: '- #40 Queued · M6 · 1 pt\n  place: Desk · USB cable\n  done when: seen', doing: `- #41 Built · M6 · 1 pt · ~8 min (4-13 min) · release\n  ${YES}\n  done when: seen`, hands: '- #54 Measure · M2 · 1 pt · asked 2026-12-20\n  place: Bench' }));
  const note = (key) => lane(html, key).match(/<p class="card-note">(.*?)<\/p>/)?.[1];
  assert.equal(note('up-next'), 'place: Desk · USB cable');
  assert.match(note('doing'), /^done when/);
  assert.match(lane(html, 'doing'), /Approved, to merge/);
  assert.doesNotMatch(lane(html, 'doing'), /card-due/);
  assert.equal(note('hands'), undefined);
});
