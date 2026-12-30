// A card whose "not before" day has come is named on its project's row of the home page (#385).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import './isolate.js';
import { readTemplate } from '../src/build.js';
import { buildHome, listProjects, renderHome } from '../src/home.js';
import { parseBoard } from '../src/board.js';
import { overdue } from '../src/next.js';
import { findBrowser, withPage } from '../src/shots.js';

const TODAY = '2026-12-30';
const builtAt = new Date(2026, 11, 30, 12, 0);
const GEIGER = '- #40 Check the 7 D history with 7 full days of readings · M6 · 1 pt\n  done when: all seven days show\n  not before 2026-12-12';

function home(next, ideas = '') {
  const root = mkdtempSync(join(tmpdir(), 'pm-overdue-'));
  const pm = join(root, 'geiger', 'pm');
  mkdirSync(pm, { recursive: true });
  writeFileSync(join(pm, 'board.md'), `# Board\n<!-- next-id: 99 -->\n## Ideas\n${ideas}\n## Up next\n${next}\n## Doing\n## Needs your look\n## Needs your decision\n## Done\n`);
  writeFileSync(join(pm, 'index.html'), 'page');
  return root;
}
const htmlOf = (root) => renderHome({ projects: listProjects(root, TODAY), builtAt, template: readTemplate('home.html') }).html;
const linesOf = (html) => [...html.matchAll(/<p class="proj-overdue">(.*?)<\/p>/g)].map((m) => m[1].replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

test("the home page names geiger's card with a passed 'not before' date, and how long since (#385)", () => {
  assert.deepEqual(linesOf(htmlOf(home(GEIGER))), ['#40 Check the 7 D history with 7 full days of readings due 18 days ago']);
});

test('a day that comes today counts; one still to come, an event, or no line does not; Ideas count too (#385)', () => {
  const next = '- #1 Today · M1\n  not before 2026-12-30: reason\n- #2 Later · M1\n  not before 2026-12-31\n- #3 Event · M1\n  not before: the next match\n- #4 Free · M1';
  assert.deepEqual(linesOf(htmlOf(home(next, '- #5 Idea · M1\n  not before 2026-12-29'))), ['#5 Idea due 1 day ago', '#1 Today due today']);
  assert.deepEqual(linesOf(htmlOf(home('- #2 Later · M1\n  not before 2026-12-31'))), []);
});

test('with several, the oldest two are named and the rest counted (#385)', () => {
  const next = [10, 3, 20, 7, 5].map((d) => `- #${d} Card ${d} · M1\n  not before 2026-12-${String(d).padStart(2, '0')}`).join('\n');
  assert.deepEqual(linesOf(htmlOf(home(next))), ['#3 Card 3 due 27 days ago', '#5 Card 5 due 25 days ago +3 more']);
});

test("a title's Markdown shows as plain text in the row, which is one link (#385)", () => {
  const html = htmlOf(home('- #1 Run `x` <b>now</b> · M1\n  not before 2026-12-20'));
  assert.match(html, /Run x &lt;b&gt;now&lt;\/b&gt;/);
});

test('long titles stay on one line each, and the page never scrolls sideways on a phone (#385)', { skip: !findBrowser() && 'no browser here' }, async () => {
  const long = 'A title that goes on for far longer than any phone is wide, and then some more words after that';
  const root = home([1, 2, 3].map((d) => `- #${d} ${long} · M1\n  not before 2026-12-0${d}`).join('\n'));
  const out = join(root, 'home.html');
  buildHome({ root, out, builtAt });
  const seen = await withPage(pathToFileURL(out).href, async (p) => {
    await p.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true });
    await new Promise((ok) => setTimeout(ok, 300));
    const expression = `({ heights: [...document.querySelectorAll('.proj-overdue')].map((e) => e.offsetHeight), wide: document.documentElement.scrollWidth > innerWidth,
      ages: [...document.querySelectorAll('.proj-overdue-age')].map((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth) })`;
    return (await p.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  });
  assert.equal(seen.heights.length, 2);
  for (const h of seen.heights) assert.ok(h > 0 && h < 30, `one line high: ${h}`);
  assert.deepEqual(seen.ages, [true, true], 'the age is never cut');
  assert.equal(seen.wide, false);
});

test('a day that does not exist is not overdue (#385)', () => {
  assert.deepEqual(overdue(parseBoard(`# Board\n## Up next\n- #1 A · M1 · 1 pt\n  not before 2026-12-00\n- #2 B · M1 · 1 pt\n  not before 2026-02-30\n- #3 C · M1 · 1 pt\n  not before 2026-12-12\n`), TODAY).map((c) => c.id), [3]);
});
