import { test } from 'node:test';
import assert from 'node:assert/strict';
import './isolate.js';
import { readUsage } from '../src/usage.js';

const answer = (json) => async () => ({ json: async () => json });

test("the week's usage: read from the address, a stop at 98% unless set, and plain words when it can't be read", async () => {
  const set = { usageUrl: 'http://u.test/budget', usagePath: 'windows.seven_day.used_pct' };
  assert.deepEqual(await readUsage(set, answer({ windows: { seven_day: { used_pct: 50 } } })), { pct: 50, pcts: { week: 50 }, stop: false, said: 'the week is 50% used; away mode stops at 98%' });
  assert.equal((await readUsage(set, answer({ windows: { seven_day: { used_pct: 98 } } }))).stop, true);
  assert.equal((await readUsage({ ...set, usageStop: 90 }, answer({ windows: { seven_day: { used_pct: 91 } } }))).stop, true);
  assert.match((await readUsage({}, answer({}))).said, /no usage address set/);
  assert.match((await readUsage(set, answer({}))).said, /gave no number/);
  assert.match((await readUsage(set, async () => { throw new Error('refused'); })).said, /couldn't read .*refused/);
});

test('the 5 hours as well as the week: each named, and a stop when either reaches it (#157)', async () => {
  const set = { usageUrl: 'http://u.test/budget', usagePaths: { week: 'windows.seven_day.used_pct', '5 hours': 'windows.five_hour.used_pct' } };
  const both = (week, five) => answer({ windows: { seven_day: { used_pct: week }, five_hour: { used_pct: five } } });
  assert.deepEqual(await readUsage(set, both(51, 77)), { pct: 77, pcts: { week: 51, '5 hours': 77 }, stop: false, said: 'the week is 51% used, the 5 hours 77%; away mode stops at 98%' });
  const five = await readUsage(set, both(51, 98));
  assert.equal(five.stop, true);
  assert.equal(five.said, 'the week is 51% used, the 5 hours 98%; the 5 hours is past the 98% stop, so stop after the card in hand');
  assert.equal((await readUsage(set, both(99, 10))).stop, true);
  assert.match((await readUsage(set, both(99, 99))).said, /the week and the 5 hours are past/);
  assert.equal((await readUsage({ ...set, usageStop: 80 }, both(51, 81))).stop, true);
  // one missing still checks the other, and says which gave nothing
  const half = await readUsage(set, answer({ windows: { five_hour: { used_pct: 98 } } }));
  assert.equal(half.stop, true);
  assert.match(half.said, /gave no number at windows\.seven_day\.used_pct/);
});

test('usage that can\'t be read is flagged unread, soloagile usage exits 4, and away stops after two in a row (#336)', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const set = { usageUrl: 'http://u.test/budget', usagePath: 'windows.seven_day.used_pct' };
  assert.equal((await readUsage(set, async () => { throw new Error('refused'); })).unread, true, 'the address failed');
  assert.equal((await readUsage(set, answer({}))).unread, true, 'no number at its path');
  assert.equal((await readUsage(set, answer({ windows: { seven_day: { used_pct: 40 } } }))).unread, undefined, 'a reading');
  assert.equal((await readUsage({}, answer({}))).unread, undefined, 'no address set is not unread');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const own = mkdtempSync(join(process.env.TMPDIR, 'usage-'));
  // Port 9 on 127.0.0.1 answers with a refusal at once.
  writeFileSync(join(own, 'settings.json'), JSON.stringify({ usageUrl: 'http://127.0.0.1:9/budget' }));
  const run = spawnSync(join(root, 'bin', 'soloagile'), ['usage'], { cwd: own, encoding: 'utf8', env: { ...process.env, SOLOAGILE_DIR: own } });
  assert.equal(run.status, 4, run.stdout + run.stderr);
  assert.match(run.stdout, /couldn't read/);
  const away = readFileSync(join(root, 'skills', 'away', 'SKILL.md'), 'utf8');
  assert.match(away, /4 when the address gives no reading/);
  assert.match(away, /Two 4s in\s+a row mean stop/);
});
