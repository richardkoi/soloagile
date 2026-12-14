// #366: a long Docs tab is in the page gzipped, and is unpacked when the tab is first opened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import './isolate.js';
import { buildProject } from '../src/build.js';
import { PACK_OVER, packed } from '../src/page.js';
import { findBrowser, withPage } from '../src/shots.js';

const skip = !findBrowser() && 'no browser here';
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The answers are numbered, so the last is the proof that the whole tab is there.
function project(answers) {
  const repo = mkdtempSync(join(tmpdir(), 'pm-packed-'));
  mkdirSync(join(repo, 'pm'));
  const decisions = Array.from({ length: answers }, (_, i) => `## 2026-12-01 · Answer ${i + 1}\nPicked “the blue one” & <b>not</b> the red one, number ${i + 1}.\n`).join('\n');
  writeFileSync(join(repo, 'pm', 'decisions.md'), `# Decisions\n\n${decisions}`);
  writeFileSync(join(repo, 'pm', 'plan.md'), '# Plan\n### M1 — One · in progress\n### M2 — Two · in progress\n');
  writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 9 -->\n## Ideas\n## Up next\n- #1 Paint the fence · M1\n- #3 Oil the gate · M2\n## Doing\n## Needs your look\n## Needs your decision\n## Done\n- #2 Mend the gate · M2 · 2026-12-14\n  tested: the hinge swings\n');
  return buildProject(repo, new Date('2026-12-14T12:00:00.000Z')).out;
}

test('a short tab stays plain HTML, and a long one packs and unpacks to the same text', () => {
  const short = '<p>short</p>';
  assert.equal(packed(short), short);
  const long = '<p>é “long” &amp; </p>'.repeat(PACK_OVER / 10);
  const html = packed(long);
  assert.ok(html.length < long.length / 5, 'it is far smaller');
  const body = html.match(/data-packed>([^<]+)<\/script>/)[1];
  assert.equal(gunzipSync(Buffer.from(body, 'base64')).toString(), long);
  assert.match(readFileSync(project(3), 'utf8'), /number 3\./, 'a small project can still be read without a script');
});

test('a long Docs tab opens whole, only when opened, and keeps its place over a reload', { skip }, async () => {
  const out = project(900);
  assert.doesNotMatch(readFileSync(out, 'utf8'), /number 900\./, 'it is packed');
  const url = pathToFileURL(out).href;
  await withPage(url, async (page) => {
    const run = async (expression) => (await page.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    const docs = `document.querySelector('.tab-docs')`;
    assert.equal(await run(`${docs}.querySelectorAll('h2').length`), 0, 'the board pays nothing for it');
    await run(`location.hash = '#docs'`);
    await pause(500);
    const text = await run(`${docs}.innerText`);
    assert.match(text, /Picked “the blue one” & <b>not<\/b> the red one, number 900\./);
    assert.doesNotMatch(text, /Opening…/);
    assert.equal(await run(`${docs}.querySelectorAll('h2.dated').length`), 900);
    await run(`window.scrollTo(0, 20000)`);
    await pause(200);
    const y = await run('window.scrollY');
    assert.ok(y > 10000, `the tab is long enough to scroll: ${y}`);
    await page.send('Page.reload');
    await pause(1200);
    assert.equal(await run(`${docs}.querySelectorAll('h2.dated').length`), 900, 'opened straight at #docs');
    assert.ok(Math.abs((await run('window.scrollY')) - y) < 5, 'the place is kept');
  });
});

test('search, the milestone menu and the pop-up still find a finished card', { skip }, async () => {
  await withPage(pathToFileURL(project(900)).href, async (page) => {
    const run = async (expression) => (await page.send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    const card = `document.querySelector('.lane-done .card-x[data-id="2"]')`;
    const type = (words) => run(`(() => { const b = document.querySelector('.card-find input'); b.value = '${words}'; b.dispatchEvent(new Event('input')); })()`);
    await type('hinge');
    assert.equal(await run(`${card}.classList.contains('find-hit')`), true);
    await type('');
    await run(`(() => { const m = document.querySelector('.ms-filter select'); m.value = 'M2'; m.dispatchEvent(new Event('change')); })()`);
    assert.equal(await run(`${card}.hidden`), false);
    assert.equal(await run(`document.querySelector('.lane-up-next .card-x').hidden`), true);
    await type('#2');
    await run(`document.querySelector('.card-find input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`);
    assert.match(await run(`document.querySelector('.card-modal[open]').innerText`), /the hinge swings/);
  });
});
