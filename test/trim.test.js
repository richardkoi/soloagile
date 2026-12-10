// #323: a plain test command's output is cut to its last 100 lines, its exit code kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isPlainTest, KEEP, rewrite, trimmed } from '../hooks/trim-tests.js';

const HOOK = fileURLToPath(new URL('../hooks/trim-tests.js', import.meta.url));
const bash = (command) => spawnSync('bash', ['-c', command], { encoding: 'utf8' });
// A stand-in test run: n numbered lines, then the given exit code. The rewrite is run for real.
const run = (n, code) => bash(trimmed(`sh -c 'for i in $(seq 1 ${n}); do echo "line $i"; done; exit ${code}'`));

test('plain test commands are known; chained, piped or redirected ones are left alone (#323)', () => {
  for (const c of ['node --test', 'node --test test/a.test.js', 'npm test', 'npm run test', 'pytest -q tests/', 'python3 -m pytest', 'make test', 'cargo test', 'go test ./...']) assert.ok(isPlainTest(c), c);
  for (const c of ['node --test && git commit -m x', 'node --test | tail -5', 'node --test > log', 'npm test; echo', 'node bin/x', 'echo pytest', 'node --test $(ls)']) assert.ok(!isPlainTest(c), c);
});

test('a long run keeps its last 100 lines (#323)', () => {
  const r = run(250, 0);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, KEEP);
  assert.equal(lines[0], 'line 151');
  assert.equal(lines.at(-1), 'line 250');
  assert.equal(r.status, 0);
});

test('a short run is shown whole (#323)', () => {
  const r = run(5, 0);
  assert.equal(r.stdout, 'line 1\nline 2\nline 3\nline 4\nline 5\n');
  assert.equal(r.status, 0);
});

test('a failing run keeps its exit code (#323)', () => {
  const r = run(150, 3);
  assert.equal(r.status, 3);
  assert.equal(r.stdout.trimEnd().split('\n').at(-1), 'line 150');
});

test('as a hook it rewrites a plain test command, keeps the other fields, gives no permission decision, and passes the rest (#323)', () => {
  const out = rewrite({ tool_name: 'Bash', tool_input: { command: 'node --test', timeout: 600000, description: 'Run tests' } });
  assert.deepEqual(out.hookSpecificOutput.updatedInput, { command: 'set -o pipefail; node --test 2>&1 | tail -n 100', timeout: 600000, description: 'Run tests' });
  assert.equal(out.hookSpecificOutput.permissionDecision, undefined);
  assert.equal(rewrite({ tool_name: 'Bash', tool_input: { command: 'node --test && git commit' } }), null);
  assert.equal(rewrite({ tool_name: 'Read', tool_input: { file_path: 'x' } }), null);
  const r = spawnSync('node', [HOOK], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'pytest' } }), encoding: 'utf8' });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.updatedInput.command, /pytest 2>&1 \| tail -n 100$/);
  assert.equal(spawnSync('node', [HOOK], { input: 'nope', encoding: 'utf8' }).stdout, '');
  const hooks = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.ok(hooks.PreToolUse.some((h) => h.matcher === 'Bash' && h.hooks[0].command === 'node "${CLAUDE_PLUGIN_ROOT}"/hooks/trim-tests.js'));
});
