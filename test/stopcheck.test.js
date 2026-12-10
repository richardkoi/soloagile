// #313: a Stop hook runs the project's checks before Claude finishes, 3 tries at most.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { checksOf, stopCheck, TRIES } from '../src/stopcheck.js';

const PM = fileURLToPath(new URL('../bin/soloagile', import.meta.url));
// A repo with pm/, its checks, the habit as given, and one commit.
function project({ habit = true, check = 'sh fail.sh' } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'pm-stop-'));
  const git = (...a) => execFileSync('git', a, { cwd: repo });
  git('init', '-q');
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'overview.md'), `# Overview\n\n## Checks\n\n- \`true\`\n- \`${check}\`\n\n## Other\n\n- \`false\`\n`);
  writeFileSync(join(repo, 'pm', 'settings.json'), JSON.stringify({ habits: { 'check-on-stop': habit } }));
  // 60 numbered lines, then a failure.
  writeFileSync(join(repo, 'fail.sh'), 'for i in $(seq 1 60); do echo "line $i"; done; exit 1\n');
  writeFileSync(join(repo, 'a.js'), '1\n');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start');
  return repo;
}
let n = 0;
const input = (repo, more = {}) => ({ cwd: repo, session_id: `s${++n}`, hook_event_name: 'Stop', ...more });
const change = (repo) => writeFileSync(join(repo, 'a.js'), `${Math.random()}\n`);

test('the checks are the commands under ## Checks, and only those', () => {
  assert.deepEqual(checksOf('# O\n## Checks\n- `node --test`\n- `claude plugin validate . --strict`\n## Next\n- `false`\n'), ['node --test', 'claude plugin validate . --strict']);
  assert.deepEqual(checksOf('# O\n'), []);
});

test('a clean tree skips the checks, and a change under pm/ alone is clean (#313)', async () => {
  const repo = project();
  let ran = 0;
  const run = () => (ran++, { ok: false, out: 'x' });
  assert.equal(await stopCheck(input(repo), { run }), null);
  writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n');
  assert.equal(await stopCheck(input(repo), { run }), null);
  assert.equal(ran, 0);
});

test('a failing check goes back to Claude with its last 40 lines (#313)', async () => {
  const repo = project();
  change(repo);
  const out = await stopCheck(input(repo));
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /`sh fail\.sh` failed with uncommitted changes\. Fix it, then finish \(try 1 of 3\)/);
  assert.match(out.reason, /line 21\n[\s\S]*line 60$/);
  assert.doesNotMatch(out.reason, /line 20\n/);
});

test('after 3 failures Claude is told to stop and report, and the next stop goes through (#313)', async () => {
  const repo = project();
  change(repo);
  const same = input(repo);
  for (let i = 1; i < TRIES; i++) assert.match((await stopCheck(same)).reason, new RegExp(`try ${i} of 3`));
  assert.match((await stopCheck(same)).reason, /3 failures in a row: stop fixing, and tell the user what fails/);
  assert.equal(await stopCheck(same), null, 'the report goes through');
  assert.equal(await stopCheck(same), null, 'and so does every later stop with the same changes (#340)');
  change(repo);
  assert.match((await stopCheck(same)).reason, /try 1 of 3/, 'new changes start a new count');
});

test('the Stop hook gives up for good after 3 failures and reruns nothing on an unchanged tree (#340)', async () => {
  const repo = project();
  change(repo);
  let runs = 0;
  const fail = (r, command) => { runs++; return { ok: false, out: 'boom' }; };
  const pass = (r, command) => { runs++; return { ok: true, out: '' }; };
  const same = input(repo);
  assert.match((await stopCheck(same, { run: fail })).reason, /try 1 of 3/);
  assert.equal(runs, 1);
  // A turn that changed nothing: no run, the failure stands as another try.
  assert.match((await stopCheck(same, { run: fail })).reason, /try 2 of 3[\s\S]*boom/);
  assert.match((await stopCheck(same, { run: fail })).reason, /3 failures in a row/);
  assert.equal(runs, 1, 'tries 2 and 3 reran nothing');
  for (let i = 0; i < 3; i++) assert.equal(await stopCheck(same, { run: fail }), null, 'a 4th stop and on go through');
  assert.equal(runs, 1);
  // A pass on a tree is not rerun either.
  change(repo);
  assert.equal(await stopCheck(same, { run: pass }), null);
  const after = runs;
  assert.equal(after, 3, 'both checks ran once');
  assert.equal(await stopCheck(same, { run: pass }), null);
  assert.equal(runs, after, 'the unchanged tree after a pass reran nothing');
});

test('passing checks let Claude stop (#313)', async () => {
  const repo = project({ check: 'true' });
  change(repo);
  assert.equal(await stopCheck(input(repo)), null);
});

test('it never runs with the habit off, during an away run, once usage says stop, or with background work running (#313)', async () => {
  const off = project({ habit: false });
  change(off);
  assert.equal(await stopCheck(input(off)), null, 'habit off');
  const away = project();
  change(away);
  writeFileSync(join(away, 'pm', 'away.json'), JSON.stringify({ started: new Date().toISOString() }));
  assert.equal(await stopCheck(input(away)), null, 'away run');
  const spent = project();
  change(spent);
  assert.equal(await stopCheck(input(spent), { usageStop: async () => true }), null, 'usage stop');
  assert.equal(await stopCheck(input(spent, { background_tasks: [{ id: 't', type: 'shell', status: 'running' }] })), null, 'paused for background work');
});

test('the habit is off by default, and the plugin hooks soloagile stop-check on Stop (#313)', async () => {
  const { HABITS } = await import('../src/habits.js');
  assert.equal(HABITS.find((h) => h.key === 'check-on-stop').off, true);
  const hooks = JSON.parse(readFileSync(fileURLToPath(new URL('../hooks/hooks.json', import.meta.url)), 'utf8')).hooks;
  assert.match(hooks.Stop[0].hooks[0].command, /bin\/soloagile stop-check$/);
});

test('soloagile stop-check reads the hook JSON and prints a block, or nothing (#313)', () => {
  const repo = project();
  change(repo);
  const r = spawnSync(process.execPath, [PM, 'stop-check'], { input: JSON.stringify(input(repo)), encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).decision, 'block');
  const clean = project();
  assert.equal(spawnSync(process.execPath, [PM, 'stop-check'], { input: JSON.stringify(input(clean)), encoding: 'utf8' }).stdout, '');
  assert.equal(spawnSync(process.execPath, [PM, 'stop-check'], { input: 'not json', encoding: 'utf8' }).status, 0);
});
