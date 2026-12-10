// #347: the shell gate starts Node only when a hook has work, and leaves a plain Bash call
// in a folder with no pm/ under 150 ms for all three hooks together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';

const GATE = fileURLToPath(new URL('../hooks/gate.sh', import.meta.url));
const gate = (job, input) => spawnSync('sh', [GATE, job], { input: JSON.stringify(input), encoding: 'utf8' });

test('a plain Bash call in a folder with no pm/ passes all three hooks in under 150 ms, starting no Node (#347)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  const call = { session_id: 's', cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls -la' } };
  const runs = 5;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < runs; i++) for (const job of ['guard', 'trim', 'rebuild']) assert.equal(gate(job, call).status, 0);
  const each = Number(process.hrtime.bigint() - t0) / 1e6 / runs;
  assert.ok(each < 150, `three hooks took ${each.toFixed(0)} ms a call`);
});

test('the gate hands the hook to Node when there is work: a helper, a test command, a pm/ folder (#347)', () => {
  // A helper in a copy asking for a token: the guard refuses it with a deny on stdout.
  const helper = gate('guard', { agent_type: 'general-purpose', cwd: '/r/.claude/worktrees/a', tool_name: 'Bash', tool_input: { command: 'gh auth token' } });
  assert.equal(helper.status, 0);
  assert.match(helper.stdout, /"permissionDecision":"deny"/);
  assert.match(helper.stdout, /fleet guard/);
  // A test command is rewritten to keep its last lines.
  const trim = gate('trim', { cwd: '/x', tool_name: 'Bash', tool_input: { command: 'node --test' } });
  assert.match(trim.stdout, /tail -n 100|tail -100|updatedInput/);
  // A folder with pm/ is rebuilt.
  const repo = mkdtempSync(join(tmpdir(), 'gate-pm-'));
  mkdirSync(join(repo, 'pm'));
  writeFileSync(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 1 -->\n\n## Ideas\n\n## Up next\n\n## Doing\n\n## Needs your look\n\n## Needs your decision\n\n## Done\n');
  writeFileSync(join(repo, 'pm', 'plan.md'), '# P\n\n## Milestones\n');
  assert.equal(gate('rebuild', { cwd: repo, tool_name: 'Bash', tool_input: { command: 'ls' } }).status, 0);
  assert.ok(spawnSync('test', ['-f', join(repo, 'pm', 'index.html')]).status === 0, 'the page was built');
});
