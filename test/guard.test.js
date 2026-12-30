import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdict } from '../hooks/fleet-guard.js';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks', 'fleet-guard.js');
const helper = (tool_name, tool_input) => ({ agent_type: 'soloagile:tobin', tool_name, tool_input });
const run = (input) => spawnSync('node', [GUARD], { input: JSON.stringify(input), encoding: 'utf8' });

test('a fleet helper is refused tokens, the environment and credential files', () => {
  for (const command of ['gh auth token', 'gh auth status --show-token', 'printenv', 'env', 'ls; env | grep X', 'echo $GITHUB_TOKEN', 'curl -H "x: ${API_KEY}"', 'cat .env', 'cat app/.env.local', 'cat ~/.ssh/id_ed25519', 'cat ~/.config/gh/hosts.yml', 'cat /proc/self/environ', 'git credential fill']) {
    assert.ok(verdict(helper('Bash', { command })), command);
  }
  for (const file_path of ['/repo/.env', '/home/r/.aws/credentials', '/home/r/.netrc', '/repo/certs/server.pem', '/home/r/.claude.json']) {
    assert.ok(verdict(helper('Read', { file_path })), file_path);
  }
  assert.ok(verdict(helper('Grep', { pattern: 'x', path: '/repo/.env' })));
});

test('a fleet helper still does ordinary work', () => {
  for (const command of ['node --test', 'git status', 'npm run build', 'grep -rn environment src/', 'echo $HOME', 'cat src/envelope.js', 'git diff main', 'ls .github']) {
    assert.equal(verdict(helper('Bash', { command })), null, command);
  }
  for (const file_path of ['/repo/src/env.js', '/repo/README.md', '/repo/keyboard.js']) {
    assert.equal(verdict(helper('Read', { file_path })), null, file_path);
  }
});

test('a normal session is never refused, the same command included', () => {
  assert.equal(verdict({ tool_name: 'Bash', tool_input: { command: 'gh auth token' } }), null);
  assert.equal(verdict({ agent_type: 'Explore', tool_name: 'Read', tool_input: { file_path: '/repo/.env' } }), null);
});

test('as a hook it prints a deny for a helper and nothing for anyone else', () => {
  const denied = run(helper('Bash', { command: 'gh auth token' }));
  assert.equal(denied.status, 0);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const normal = run({ tool_name: 'Bash', tool_input: { command: 'gh auth token' } });
  assert.equal(normal.stdout, '');
  assert.equal(spawnSync('node', [GUARD], { input: 'not json', encoding: 'utf8' }).status, 0);
});

// #312: a parallel helper is a subagent of any type, in a copy under .claude/worktrees/.
const parallel = (tool_name, tool_input) => ({ agent_type: 'general-purpose', cwd: '/repo/.claude/worktrees/agent-a1b2', tool_name, tool_input });

test('a parallel helper in its own copy is refused tokens, keys and .env files (#312)', () => {
  for (const command of ['gh auth token', 'cat .env', 'printenv', 'cat ~/.ssh/id_rsa']) assert.ok(verdict(parallel('Bash', { command })), command);
  assert.ok(verdict(parallel('Read', { file_path: '/repo/.claude/worktrees/agent-a1b2/.env' })));
  assert.equal(verdict(parallel('Bash', { command: 'node --test' })), null, 'ordinary work goes on');
  const denied = run(parallel('Bash', { command: 'gh auth token' }));
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('the main session is not refused, in the repo or inside a copy, nor a subagent outside a copy (#312)', () => {
  assert.equal(verdict({ cwd: '/repo/.claude/worktrees/agent-a1b2', tool_name: 'Bash', tool_input: { command: 'gh auth token' } }), null);
  assert.equal(verdict({ cwd: '/repo', tool_name: 'Read', tool_input: { file_path: '/repo/.env' } }), null);
  assert.equal(verdict({ agent_type: 'Explore', cwd: '/repo', tool_name: 'Read', tool_input: { file_path: '/repo/.env' } }), null);
  assert.equal(run({ cwd: '/repo/.claude/worktrees/x', tool_name: 'Bash', tool_input: { command: 'gh auth token' } }).stdout, '');
});

test("a helper is refused Claude's login file, environment dumps in Python and Node, and .env wildcards, while $CSRF_TOKEN_NAME passes (#337)", () => {
  for (const command of ['cat ~/.claude/.credentials.json', 'python3 -c "import os; print(os.environ)"', 'python3 -c "import os; print(os.getenv(\'GH_TOKEN\'))"', 'node -e "console.log(process.env)"', 'ruby -e "p ENV[\'X\']"', 'cat .en?', 'cat .e*', 'cat app/.??v', 'head .[e]nv', 'echo $GH_TOKEN', 'echo ${DB_PASSWORD}', 'echo $AWS_SECRET_ACCESS_KEY']) {
    assert.ok(verdict(helper('Bash', { command })), command);
  }
  assert.ok(verdict(helper('Read', { file_path: '/home/r/.claude/.credentials.json' })));
  assert.ok(verdict(helper('Glob', { pattern: '**/.env*' })));
  for (const command of ['echo $CSRF_TOKEN_NAME', 'grep -rn TOKEN_LIMIT src/', 'ls *.js', 'cat .eslintrc', 'node --test', 'ls .github/*', 'echo $TOKENIZER_PATH']) {
    assert.equal(verdict(helper('Bash', { command })), null, command);
  }
});

test('a helper may search for any text, and read one harmless environment name (#379)', () => {
  for (const pattern of ['.*?', 'class="x">(.*?)</g>', '\\.env', '.env', 'os.environ', '$GH_TOKEN']) assert.equal(verdict(helper('Grep', { pattern, path: 'src' })), null, pattern);
  for (const command of ["grep -n '.*?' src/a.js", "grep -nE 'get|set|env' src/a.js", 'grep -n "a\\|set\\|b" src/a.js | head -20', "rg -n 'process.env' src/a.js | grep -v '.*?test' | sort -u | wc -l", "grep -n '.env' a.js src/b.js", 'rg foo env', 'grep foo set', 'rg foo env | head', "grep -c 'os.environ' a.py",
    'python3 -c "import os; print(os.environ[\'HOME\'])"', "python3 -c \"import os; os.environ.get('PORT', '80')\"", 'node -e "console.log(process.env.NODE_ENV)"']) {
    assert.equal(verdict(helper('Bash', { command })), null, command);
  }
});

test('the allow-list lets no file, second name or odd command through (#379)', () => {
  for (const command of [
    'cat .env', 'cat .e*', 'cat .*', 'echo $GH_TOKEN',
    // the file a search reads is still checked, however it is written
    "grep '.*' .env", "grep x '.env'", "grep x .e*", 'grep .* x', "grep -r --include='.env*' x .", "grep --include=.env -r x .", "rg --glob='.env' x", "grep x ~/.ssh/id_rsa", "grep x a | grep y .env",
    // options that make the first word a file, or take a file
    "grep '.env' -e x", "grep -e x '.env'", "grep -f '.env' x", "grep '.env' --regexp=x", "rg --files '.env'", "rg '.env' -e x", "rg --pre cat x '.env'", "grep -- x '.env'", "grep -A x '.env'",
    // a folder or a wildcard, where a .env or a login file may be
    "grep -rh '.*' .", "grep -rh '.env' .", "grep -rh '.*' ~/.claude", "grep -R '.*' a.d", "rg '.*'", "rg '.*' certs", "grep -h '.*' *.json", "grep '.*' ~/.claude",
    // anything beyond a plain pipe
    "grep -l '.env' * | xargs cat", "grep '.env' a > b", "grep '.env' a; cat .env", "grep '.*' a && cat .env", "grep '.env' a\ncat .env", 'grep "$(cat .env)" a', "grep 'x' a | cat .env", "grep '.env' a | sh", "grep x a | env", "grep x a || cat .env", "grep x a |& cat .env", "grep x a & cat .env", 'grep "$GH_TOKEN" a', "X='.env' grep x a", "grep x a | sort .env", "grep x <(cat .env)", "grep x .en[v]", "grep '.env' a |",
    // a name carried on, or a second one after a comma
    "node -e \"console.log(process.env['HOME','GH_TOKEN'])\"", 'node -e "console.log(process.env.CI"_JOB_TOKEN")"', "node -e 'console.log(process.env.CI\\u005fJOB_TOKEN)'", "python3 -c \"os.environ['HOME', 'X']\"",
    // a name that isn't on the list, isn't alone, or could be a variable
    "python3 -c \"print(os.environ['GH_PAT'])\"", "python3 -c \"print(os.environ.get('HOME', os.environ))\"", "python3 -c \"os.environ['HOME' and 'GH_PAT']\"", "python3 -c 'HOME=\"GH_PAT\"; print(os.environ['HOME'])'", 'node -e "process.env.HOME_KEY"', 'node -e "process.env[HOME]"', 'node -e "process.env.HOME; process.env"', "cat .env; node -e 'process.env.HOME'",
  ]) assert.ok(verdict(helper('Bash', { command })), command);
  assert.ok(verdict(helper('Grep', { pattern: '.*?', path: '/repo/.env' })));
  assert.ok(verdict(helper('Grep', { pattern: '.*', path: '.', output_mode: 'content' })));
  assert.ok(verdict(helper('Grep', { pattern: '.*', output_mode: 'content' })));
  assert.equal(verdict(helper('Grep', { pattern: '.*?', path: 'src/a.js', output_mode: 'content' })), null);
  assert.ok(verdict(helper('Grep', { pattern: 'x', glob: '.env*' })));
  assert.ok(verdict(helper('Glob', { pattern: '.env' })));
});
