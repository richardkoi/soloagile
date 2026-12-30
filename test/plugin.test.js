import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (...path) => JSON.parse(readFileSync(join(ROOT, ...path), 'utf8'));

test('the five hooks ship in the plugin, and run its own commands', () => {
  const { hooks } = json('hooks', 'hooks.json');
  assert.deepEqual(Object.keys(hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionEnd', 'SessionStart', 'Stop']);
  // The guard, the test trim and the rebuild go through the shell gate, which starts Node only when there is work (#347).
  assert.equal(hooks.PreToolUse[0].hooks[0].command, 'sh "${CLAUDE_PLUGIN_ROOT}"/hooks/gate.sh guard', 'the fleet guard (#234)');
  assert.equal(hooks.PostToolUse[0].hooks[0].command, 'sh "${CLAUDE_PLUGIN_ROOT}"/hooks/gate.sh rebuild');
  delete hooks.PreToolUse;
  delete hooks.PostToolUse;
  const run = { SessionStart: 'session-start', SessionEnd: 'session-end', Stop: 'stop-check' };
  for (const [event, [entry]] of Object.entries(hooks)) {
    assert.equal(entry.hooks[0].command, `"\${CLAUDE_PLUGIN_ROOT}"/bin/soloagile ${run[event]}`);
  }
  assert.match(hooks.SessionStart[0].matcher, /compact/, 'the rules are given again after a compaction, which would drop them');
});

test('saving at session end is an install option, off unless chosen', () => {
  const option = json('.claude-plugin', 'plugin.json').userConfig.save_at_session_end;
  assert.equal(option.type, 'boolean');
  assert.equal(option.default, false);
});

test('no CLAUDE.md at the plugin root: Claude Code would not load it, so the rules are in rules.md', () => {
  assert.ok(!existsSync(join(ROOT, 'CLAUDE.md')));
  assert.match(readFileSync(join(ROOT, 'rules.md'), 'utf8'), /^# soloagile rules/);
});

test('the rules and the spec carry the three lessons from the first retro', () => {
  for (const file of ['rules.md', 'SPEC.md']) {
    const text = readFileSync(join(ROOT, file), 'utf8').replace(/\s+/g, ' ');
    assert.match(text, /fact from docs[^.]*(try|tries) it for real/i, `${file}: try a docs fact before planning on it`);
    assert.match(text, /special set-up[^.]*first card/i, `${file}: set up the clean test first`);
    assert.match(text, /departs from the option the user picked[^.]*at once/i, `${file}: say at once when a build departs`);
  }
});

test('the rules and the spec carry the lessons from the M9, M15 and M17 retros', () => {
  for (const file of ['rules.md', 'SPEC.md']) {
    const text = readFileSync(join(ROOT, file), 'utf8').replace(/\s+/g, ' ');
    assert.match(text, /after a milestone's work is done[^.]*new milestone/i, `${file}: late cards get a new milestone (#162)`);
    assert.match(text, /phone[^.]*before[^.]*Needs your look/i, `${file}: phone shots come before the look (#163)`);
    assert.match(text, /only projects on this machine/i, `${file}: a done when names only projects here (#165)`);
    assert.doesNotMatch(text, /3dweather/, `${file}: 3dweather isn't on this machine (#165)`);
  }
});

test('the rules and the spec keep board upkeep cheap (M20)', () => {
  for (const file of ['rules.md', 'SPEC.md']) {
    const text = readFileSync(join(ROOT, file), 'utf8').replace(/\s+/g, ' ');
    assert.match(text, /card commands[^.]*same turn as[^.]*other work/i, `${file}: card commands ride along with real work (#176)`);
    assert.match(text, /never a turn of their own/i, `${file}: no turn just for the board (#176)`);
    assert.match(text, /card note is one short line[^.]*100 characters[^.]*commit message/i, `${file}: short card notes (#178)`);
  }
});

test('tested: says what ran, not tested: says what didn\'t, in the rules, SPEC and save (#166)', () => {
  for (const file of ['rules.md', 'SPEC.md', 'skills/save/SKILL.md']) {
    assert.match(readFileSync(join(ROOT, file), 'utf8'), /`not tested:`/, `${file} names the not tested: line`);
  }
});

test('each project keeps its checks under ## Checks in pm/overview.md; the rules and commit skill point there (#167)', () => {
  assert.match(readFileSync(join(ROOT, 'starter/pm/overview.md'), 'utf8'), /^## Checks$/m);
  for (const file of ['rules.md', 'skills/commit/SKILL.md', 'skills/init/SKILL.md']) {
    assert.match(readFileSync(join(ROOT, file), 'utf8'), /`## Checks`/, `${file} points at the checks list`);
  }
});

test('the retro skill reads a card\'s commits with soloagile card <number> (#172)', () => {
  assert.match(readFileSync(join(ROOT, 'skills/retro/SKILL.md'), 'utf8'), /`soloagile card <number>`/);
});

test('the plugin has a square PNG icon of 512 to 2048 px, under 2 MB (#315)', () => {
  const png = readFileSync(new URL('../.claude-plugin/icon.png', import.meta.url));
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.equal(w, h, 'square');
  assert.ok(w >= 512 && w <= 2048, `${w} px`);
  assert.ok(png.length < 2 * 1024 * 1024);
});

test('README and SPEC describe M46 to M48, the fleet is marked retired, and DEPLOYMENT.md says how to install and update (#334)', async () => {
  const { readFileSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (f) => readFileSync(join(root, f), 'utf8');
  for (const f of ['README.md', 'SPEC.md']) {
    const t = read(f);
    for (const k of ['soloagile lock', 'time away', 'tests first|tests-first|failing tests first', 'check-on-stop', 'last 100 lines', 'deny rules', 'soloagile rules', 'retired'])
      assert.match(t, new RegExp(k), `${f} names ${k}`);
  }
  const dep = read('DEPLOYMENT.md');
  assert.match(dep, /\/plugin install soloagile@soloagile/);
  assert.match(dep, /claude plugin update soloagile@soloagile/);
  assert.match(dep, /tools\/release\.sh/);
});

test('rules.md: a look that only shows in real work gets a not before line and stays out of the questions (#372)', () => {
  const rules = readFileSync(join(ROOT, 'rules.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(rules, /A look that only shows in real work gets a `not before` line naming that work, and is left out of the questions until then\./);
});

test("a milestone closes when its Done when is met, and open cards move on (#377)", () => {
  const flat = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\s+/g, ' ');
  assert.match(flat('rules.md'), /once its "Done when" is met, run `\/soloagile:retro`, moving any still-open card to another milestone first/i);
  const retro = flat('skills/retro/SKILL.md');
  assert.match(retro, /"Done when" is met/);
  assert.match(retro, /soloagile card set <number> --milestone/);
});
