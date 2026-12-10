import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './isolate.js';
import { parseCardLine } from '../src/board.js';
import { runCard } from '../src/card.js';
import { blockRanges, cardBase, cardFiles, cardDiff, clash, clashText, reviewPack, runDir, runPageHtml, scanCard, scanDiff, scanText, writeRunPages } from '../src/review.js';
import { maskUrl, readUsage } from '../src/usage.js';
import { recordUsageStart } from '../src/costs.js';

// A card's copy on branch card-<n>, made as the retired fleet made it (#349); from is its
// base, recorded the way cardBase reads it.
function fleetBranch(repo, id, { from } = {}) {
  const branch = `card-${id}`;
  const path = join(repo, '.claude', 'worktrees', branch);
  execFileSync('git', ['worktree', 'add', '-q', '-b', branch, path, ...(from ? [from] : [])], { cwd: repo, stdio: 'pipe' });
  if (from) execFileSync('git', ['config', `branch.${branch}.fleetBase`, from], { cwd: repo });
  return { path, branch, made: true };
}

const PM = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const BOARD = `# Board
<!-- next-id: 3 -->

## Ideas

## Up next
- #1 Parse the feed · M1 · 3 pts · fleet
  done when: the feed parses
- #2 No done when yet · M1 · 2 pts

## Doing

## Needs your look

## Needs your decision

## Done
`;
const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-'));
  mkdirSync(join(dir, 'pm'));
  writeFileSync(join(dir, 'pm', 'board.md'), BOARD);
  writeFileSync(join(dir, 'app.js'), '1\n');
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'app.js');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start');
  return dir;
};

test('a card line carries its fleet or look mark, and card set changes it', () => {
  assert.equal(parseCardLine('#1 Parse · M1 · 3 pts · fleet').mark, 'fleet');
  assert.equal(parseCardLine('#4 Colours · M1 · 1 pt · look · develop').mark, 'look');
  assert.equal(parseCardLine('#5 Plain · M1 · 1 pt').mark, null);
  const plan = '# Plan\n\n## M1 · First · not started\nshort: first\nCards: #1, #2\n';
  const marked = runCard(['set', '2', '--mark', 'look'], { board: BOARD, plan, archive: '', today: '2026-11-18' });
  assert.match(marked.board, /- #2 No done when yet · M1 · 2 pts · look\n/);
  const moved = runCard(['move', '1', 'doing'], { board: BOARD, plan, archive: '', today: '2026-11-18' });
  assert.match(moved.board, /- #1 Parse the feed · M1 · 3 pts · fleet · develop\n/, 'the mark stays through a move');
  const off = runCard(['set', '1', '--mark', 'none'], { board: BOARD, plan, archive: '', today: '2026-11-18' });
  assert.match(off.board, /- #1 Parse the feed · M1 · 3 pts\n/);
  assert.throws(() => runCard(['set', '1', '--mark', 'big'], { board: BOARD, plan, archive: '', today: '2026-11-18' }), /fleet, look or none/);
});

// The lane and the Doing card line for card id on a board.
const doingLine = (dir, id) => {
  const board = readFileSync(join(dir, 'pm', 'board.md'), 'utf8');
  const doing = board.split('## Doing')[1].split('## Needs your look')[0];
  return doing.split('\n').find((l) => l.startsWith(`- #${id} `)) ?? null;
};

test('the rules let parallel helpers\' cards sit in Doing together (#266, #349)', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const rules = readFileSync(join(root, 'rules.md'), 'utf8').replace(/\n\s*/g, ' ');
  const standing = readFileSync(join(root, '.claude', 'CLAUDE.md'), 'utf8').split('\n').find((l) => l.startsWith('3. '));
  for (const text of [rules.match(/Keep the board live:[^.]*\./)[0], standing]) {
    assert.match(text, /one (card )?at a time, except parallel runs/, text);
    assert.match(text, /several can be (there|in Doing) at once/, text);
  }
  assert.match(standing, /\(From retro of M16, #145\.\)/);
});

test('the security scan flags keys, tokens, .env, logins and permissions in added lines, with file and line', () => {
  const diff = `diff --git a/src/api.js b/src/api.js
--- a/src/api.js
+++ b/src/api.js
@@ -10,3 +10,6 @@ export function call() {
   const url = base;
+  const headers = { Authorization: \`Bearer \${process.env.API_TOKEN}\` };
+  return fetch(url, { headers });
-  const old = 1;
+  login(user, password);
 }
diff --git a/.env b/.env
--- /dev/null
+++ b/.env
@@ -0,0 +1 @@
+X=1
diff --git a/deploy.sh b/deploy.sh
--- a/deploy.sh
+++ b/deploy.sh
@@ -1,1 +1,2 @@
 #!/bin/sh
+chmod 777 /srv/app
`;
  const hits = scanDiff(diff);
  assert.deepEqual(hits.map((h) => `${h.file}:${h.line}`), ['src/api.js:11', 'src/api.js:13', '.env:0', 'deploy.sh:2']);
  assert.equal(hits[0].why, 'a key or token');
  assert.equal(hits.at(-1).why, 'a permission');
  // Found in a real run (#238): Rufus caught a chmodSync to 0o777 the first scan missed.
  assert.equal(scanDiff('+++ b/x.js\n@@ -0,0 +1 @@\n+require("fs").chmodSync("/srv", 0o777);\n')[0]?.why, 'a permission');
});

test('soloagile fleet scan reads card-<n> against main and exits 1 on a hit', () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  const { path } = fleetBranch(dir, 1);
  const commit = (file, text) => {
    writeFileSync(join(path, file), text);
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'x'], { cwd: path });
  };
  writeFileSync(join(path, 'quiet.js'), 'export const two = 2;\n');
  execFileSync('git', ['add', 'quiet.js'], { cwd: path });
  commit('quiet.js', 'export const two = 2;\n');
  const quiet = spawnSync('node', [PM, 'fleet', 'scan', '1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.match(quiet.stdout, /no security list needed/);
  commit('quiet.js', 'export const two = 2;\nexport const key = process.env.SECRET;\n');
  const loud = spawnSync('node', [PM, 'fleet', 'scan', '1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(loud.status, 1);
  assert.match(loud.stdout, /quiet\.js:2  a key or token/);
});

// #269: the words that tripped the scan on #259, #260, #265 and #266, none of them in code.
const added = (file, ...lines) => `--- a/${file}\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;

test('session is not a login word; cookie still is (#260)', () => {
  assert.deepEqual(scanDiff(added('test/refresh.test.js', "  assert.equal(seen.flow.title, 'Session flow - PM');")), []);
  assert.equal(scanDiff(added('src/a.js', 'const cookie = req.headers.cookie;'))[0]?.why, 'a login or password');
});

test('the scan skips whole-comment lines, and URLs are code (#259, #260)', () => {
  assert.deepEqual(scanDiff(added('template/guide.html', '<!-- The command guide: one list, in the order of a session. It is a modal <dialog> opened -->')), []);
  assert.deepEqual(scanDiff(added('template/guide.html', '<!-- The command guide: one list, in the order of a session.', 'It is a modal <dialog> opened from the token button', '-->', '<p>a session cookie</p>')).map((h) => h.line), [4], 'a comment over lines is skipped, the line after is not');
  // The comment opened in a context line, before the hunk's added lines.
  assert.deepEqual(scanDiff('--- a/t.html\n+++ b/t.html\n@@ -1,2 +1,3 @@\n <!-- the guide\n+opened from the token button\n -->\n'), []);
  assert.deepEqual(scanDiff(added('template/refresh.js', '  // the "Session flow" tab, and its auth cookie', '  /* the token', '   * and the password */')), []);
  assert.deepEqual(scanDiff(added('deploy.sh', '  # read the api_key from vault')), []);
  assert.deepEqual(scanDiff(added('config.yml', '# the token lives elsewhere', 'name: app')), []);
  assert.equal(scanDiff(added('deploy.sh', '#!/bin/sh token'))[0]?.why, 'a key or token', 'a shebang is not a comment');
  assert.equal(scanDiff(added('src/a.js', '# a token'))[0]?.why, 'a key or token', '# is a comment only in the # languages');
  assert.equal(scanDiff(added('src/a.js', 'const api_key = x; // note'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('src/a.js', "fetch('https://x.test/token')"))[0]?.why, 'a key or token', 'a URL is not cut as a comment');
});

test('Markdown prose is skipped, its fenced code is scanned (#266)', () => {
  assert.deepEqual(scanDiff(added('skills/fleet/SKILL.md', 'the run stops here: no token has been spent.', 'Use `api_key` in prose.')), []);
  const hits = scanDiff(added('README.md', 'Set the key:', '', '```bash', 'export API_KEY=abc', '```', 'and the token is set.'));
  assert.deepEqual(hits.map((h) => `${h.line} ${h.why}`), ['4 a key or token']);
  // A fence opened in a context line before the hunk.
  assert.equal(scanDiff('--- a/a.md\n+++ b/a.md\n@@ -1,2 +1,3 @@\n ~~~\n+password = 1\n ~~~\n')[0]?.why, 'a login or password');
});

// A repo on main where card-1 adds a risky line and card-2, made from card-1, a quiet one.
const stacked = () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  const commit = (path, file, text) => {
    writeFileSync(join(path, file), text);
    execFileSync('git', ['add', file], { cwd: path });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file], { cwd: path });
  };
  commit(fleetBranch(dir, 1).path, 'risky.js', 'export const key = process.env.SECRET;\n');
  commit(fleetBranch(dir, 2, { from: 'card-1' }).path, 'quiet.js', 'export const two = 2;\n');
  return dir;
};

test("the scan compares a card against the branch it was built on (#265)", () => {
  const dir = stacked();
  assert.equal(execFileSync('git', ['config', '--get', 'branch.card-2.fleetBase'], { cwd: dir, encoding: 'utf8' }).trim(), 'card-1');
  assert.equal(cardBase(dir, 2), 'card-1');
  assert.equal(cardBase(dir, 1), 'main', 'unset, it is the branch checked out in the main tree');
  assert.equal(cardBase(join(dir, '.claude', 'worktrees', 'card-1'), 1), 'main', 'the main tree, even from a copy');
  assert.deepEqual(scanDiff(cardDiff(dir, 2)), []);
  assert.deepEqual(scanDiff(cardDiff(dir, 2, 'main')).map((h) => h.file), ['risky.js']);
});

test('soloagile fleet scan names its base, and --base overrides it', () => {
  const dir = stacked();
  const own = spawnSync('node', [PM, 'fleet', 'scan', '2'], { cwd: dir, encoding: 'utf8' });
  assert.equal(own.status, 0, own.stderr);
  assert.match(own.stdout, /against card-1/);
  const main = spawnSync('node', [PM, 'fleet', 'scan', '2', '--base', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.equal(main.status, 1);
  assert.match(main.stdout, /against main/);
  assert.match(main.stdout, /risky\.js:1  a key or token/);
});

// Round 1 of #269's review: one test per upheld finding.

// The literals are built in pieces so this file holds none whole.
const BEGIN = '-----BEGIN RSA ' + 'PRIVATE KEY-----';
test('key material is a hit in comments and prose too; the words stay code-only', () => {
  assert.equal(scanDiff(added('src/a.js', '// ' + 'ghp' + '_abcdefghijklmnopqrstuvwxyz0123'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('deploy.sh', '# ' + 'sk' + '-abcdefghijklmnop'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('README.md', 'Paste it here: ' + BEGIN))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('a.html', '<!-- ' + 'xoxb' + '-1234567890abcdef -->'))[0]?.why, 'a key or token');
  assert.deepEqual(scanDiff(added('src/a.js', '// the api_key and the client_secret')), []);
  assert.deepEqual(scanDiff(added('README.md', 'Keep the private key and the secret safe.')), []);
});

test('code after a closing */ or --> is scanned; a leading * is a comment only inside /*', () => {
  assert.equal(scanDiff(added('src/a.js', '/* note */ const token = t;'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('a.html', '<!-- note --> <input name="password">'))[0]?.why, 'a login or password');
  assert.deepEqual(scanDiff(added('src/a.js', '/* the', ' * token */ const password = p;')).map((h) => h.line), [2]);
  assert.equal(scanDiff(added('src/a.js', 'const n = a', '  * cookie.length;'))[0]?.why, 'a login or password');
});

test('an extensionless file is a # language unless its shebang is node, deno or bun', () => {
  const line = 'console.log(`card #${id}`, process.env.X)';
  assert.equal(scanDiff(added('bin/tool', '#!/usr/bin/env node', line))[0]?.why, 'a .env file');
  assert.equal(scanDiff(added('bin/tool', '#!/usr/bin/env -S deno run', line))[0]?.why, 'a .env file');
  assert.deepEqual(scanDiff(added('bin/tool', '#!/bin/sh', '# the token')), []);
  assert.deepEqual(scanDiff(added('Dockerfile', '# the token comes later')), []);
});

// A file on main whose fence and shebang sit far above the card's change. The tool's new
// line is a JS private field: a # comment unless the node shebang is known.
test('fleet scan reads the whole file, so a far fence and a node shebang are known', () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  const steps = Array.from({ length: 8 }, (_, i) => `echo step ${i}`);
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'README.md'), ['# Setup', '', '```bash', ...steps, 'export NAME=x', '```', ''].join('\n'));
  writeFileSync(join(dir, 'bin', 'tool'), ['#!/usr/bin/env node', ...steps.map((s) => `// ${s}`), ''].join('\n'));
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'docs'], { cwd: dir });
  const { path } = fleetBranch(dir, 1);
  writeFileSync(join(path, 'README.md'), readFileSync(join(path, 'README.md'), 'utf8').replace('NAME=x', 'API_KEY=abc'));
  writeFileSync(join(path, 'bin', 'tool'), readFileSync(join(path, 'bin', 'tool'), 'utf8') + '#key = process.env.X;\n');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'x'], { cwd: path });
  assert.deepEqual(scanDiff(cardDiff(dir, 1)), [], "plain cardDiff keeps git's 3 lines of context");
  assert.deepEqual(scanDiff(cardDiff(dir, 1, 'main', { context: 'all' })).map((h) => `${h.file}:${h.line}`), ['README.md:12', 'bin/tool:10']);
  const out = spawnSync('node', [PM, 'fleet', 'scan', '1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(out.status, 1);
  assert.match(out.stdout, /README\.md:12  a key or token/);
  assert.match(out.stdout, /bin\/tool:10  a \.env file/);
});

test('fleet scan --base with no branch is a usage error', () => {
  const dir = stacked();
  const r = spawnSync('node', [PM, 'fleet', 'scan', '2', '--base'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});

// Round 2 of #269's review: one test per upheld finding.
test('a # or // inside a string keeps the rest of the line', () => {
  assert.equal(scanDiff(added('deploy.sh', 'echo "card #$id"; chmod 777 x'))[0]?.why, 'a permission');
  assert.equal(scanDiff(added('tool.py', 'print(f"issue #{n}"); os.environ["X"]'))[0]?.why, 'a .env file');
});

// #275: a trailing comment outside quotes is cut; token and login words inside _ names hit.
test('a trailing comment outside quotes is not scanned (#275)', () => {
  assert.deepEqual(scanDiff(added('deploy.sh', 'echo hi # the token')), []);
  assert.deepEqual(scanDiff(added('src/a.js', 'const x = 1; // the token')), []);
  assert.deepEqual(scanDiff(added('src/a.js', "const u = 'http://x'; // the token")), []);
  assert.equal(scanDiff(added('deploy.sh', 'echo "card #$id"; chmod 777 x'))[0]?.why, 'a permission', 'the # is inside quotes');
  assert.equal(scanDiff(added('deploy.sh', 'echo "a \\" # b"; chmod 777 x'))[0]?.why, 'a permission', 'an escaped quote keeps the string open');
  assert.equal(scanDiff(added('deploy.sh', 'echo $#; chmod 777 x'))[0]?.why, 'a permission', 'a # after no space is not a comment');
  assert.equal(scanDiff(added('src/a.js', "fetch('https://x.test/token')"))[0]?.why, 'a key or token', 'a URL is not cut as a comment');
  assert.equal(scanDiff(added('src/a.js', 'fetch(u, { auth }); // https://x'))[0]?.why, 'a login or password');
});

// Round 1 of #275's review: the cutting rules hide code from the scan, so each has a test.
test('what the comment cut leaves as code (#275 round 1)', () => {
  assert.equal(scanDiff(added('src/a.js', 'const u = http://x; chmod(f, 0o777)'))[0]?.why, 'a permission', 'an unquoted http:// is not a comment');
  assert.equal(scanDiff(added('deploy.sh', 'echo ${#x}; chmod 777 x'))[0]?.why, 'a permission', '${#x} is code');
  assert.equal(scanDiff(added('deploy.sh', 'echo $# ; chmod 777 x'))[0]?.why, 'a permission', '$# is code');
  assert.equal(scanDiff(added('run.sh', '#!/usr/bin/env -S sudo bash'))[0]?.why, 'a permission', 'a #! line is code');
  assert.equal(scanDiff(added('deploy.sh', 'echo `date # x`; chmod 777 x'))[0]?.why, 'a permission', 'a # in backticks is code');
  assert.equal(scanDiff(added('src/a.js', 'const s = `a // b`; chmod(f, 0o777)'))[0]?.why, 'a permission', 'a // in backticks is code');
  assert.equal(scanDiff(added('src/a.css', 'a { background: url(//cdn.x/token.png); }'))[0]?.why, 'a key or token', 'CSS has no // comments');
  assert.deepEqual(scanDiff(added('src/a.css', '/* the token */ a { color: red; }')), [], 'CSS keeps its /* */ comments');
  assert.deepEqual(scanDiff(added('src/a.scss', 'a { color: red; } // the token')), [], 'SCSS cuts at //');
});

test('tokens, author and authority give no hit (#275 round 1)', () => {
  assert.deepEqual(scanDiff(added('src/a.js', 'const n = tokens.length;')), []);
  assert.deepEqual(scanDiff(added('src/a.js', 'const a = author;')), []);
  assert.deepEqual(scanDiff(added('src/a.js', 'const b = authority;')), []);
});

test('token and login words hit inside _ names and after :_ (#275)', () => {
  const rc = '.' + 'npmrc';
  assert.equal(scanDiff(added('deploy.sh', 'export NPM_AUTH' + '_TOKEN=x'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('deploy.sh', 'export GITHUB' + '_TOKEN=x'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added(rc, '//registry.npmjs.org/:_auth' + '=dXNlcjpw'))[0]?.why, 'a login or password');
  assert.equal(scanDiff(added(rc, '//registry.npmjs.org/:_pass' + 'word=abc'))[0]?.why, 'a login or password');
  assert.deepEqual(scanDiff(added('src/a.js', 'const tokens = getTokenCount(author);')), [], 'a word inside a longer word is no hit');
});

test('comment syntax goes by file type; any other file is scanned whole', () => {
  assert.deepEqual(scanDiff(added('deploy.sh', '/* x', 'chmod 777 y')).map((h) => `${h.line} ${h.why}`), ['2 a permission'], '/* opens nothing in a .sh');
  const rc = '.' + 'npmrc';
  assert.equal(scanDiff(added(rc, '//registry.npmjs.org/:_auth' + 'Token=${NPM}'))[0]?.why, 'a key or token', '// is no comment in that dotfile');
  assert.equal(scanDiff(added('data.json', '# the token'))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('notes.txt', '<!-- the password -->'))[0]?.why, 'a login or password');
  assert.equal(scanDiff(added('a.py', '<!-- the password'))[0]?.why, 'a login or password', '<!-- opens nothing in a .py');
  assert.equal(scanDiff(added('a.css', '# the token'))[0]?.why, 'a key or token', '# is no comment in .css');
  assert.deepEqual(scanDiff(added('a.go', '// the token', '/* the password */')), []);
  assert.deepEqual(scanDiff(added('icon.svg', '<!-- the token -->')), []);
  assert.deepEqual(scanDiff(added('Makefile', '# the token')), []);
  assert.deepEqual(scanDiff(added('a.rb', '# the token')), []);
  assert.deepEqual(scanDiff(added('run.zsh', '# the token')), []);
});

test('an npm token is key material, in a comment too', () => {
  const npm = 'npm' + '_' + 'a1B2c3D4e5'.repeat(3) + 'f6G7h8';
  assert.equal(scanDiff(added('conf.txt', 'x=' + npm))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('src/a.js', '// ' + npm))[0]?.why, 'a key or token');
  assert.equal(scanDiff(added('README.md', 'like ' + npm))[0]?.why, 'a key or token');
});

test('a stored base that is gone falls back to the main tree branch, and the scan runs', () => {
  const dir = stacked();
  execFileSync('git', ['worktree', 'remove', '--force', join(dir, '.claude', 'worktrees', 'card-1')], { cwd: dir });
  execFileSync('git', ['branch', '-D', 'card-1'], { cwd: dir });
  assert.equal(cardBase(dir, 2), 'main');
  const r = spawnSync('node', [PM, 'fleet', 'scan', '2'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /against main/);
});

test('when the whole-file diff fails, the scan falls back to the 3-line diff and says so', () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  writeFileSync(join(dir, 'big.js'), Array.from({ length: 300 }, (_, i) => `export const v${i} = ${i};`).join('\n') + '\n');
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'big'], { cwd: dir });
  const { path } = fleetBranch(dir, 1);
  writeFileSync(join(path, 'big.js'), readFileSync(join(path, 'big.js'), 'utf8').replace('v150 = 150', 'token = 150'));
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'x'], { cwd: path });
  assert.throws(() => cardDiff(dir, 1, 'main', { context: 'all', maxBuffer: 2000 }));
  const narrow = scanCard(dir, 1, 'main', { maxBuffer: 2000 });
  assert.equal(narrow.narrow, true);
  assert.deepEqual(narrow.hits.map((h) => `${h.file}:${h.line}`), ['big.js:151']);
  assert.match(scanText(1, narrow.hits, 'main', narrow).split('\n')[0], /3-line diff/);
  const whole = scanCard(dir, 1, 'main');
  assert.equal(whole.narrow, false);
  assert.doesNotMatch(scanText(1, whole.hits, 'main', whole), /3-line diff/);
});

const built = () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  const { path } = fleetBranch(dir, 1);
  writeFileSync(join(path, 'sum.js'), 'export const sum = (xs) => xs.reduce((a, b) => a + b, 0);\n');
  execFileSync('git', ['add', 'sum.js'], { cwd: path });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'sum'], { cwd: path });
  mkdirSync(runDir(dir, 1), { recursive: true });
  for (const f of ['plan.md', 'build.md', 'review.md', 'verdicts.md', 'security-list.md', 'report.md']) writeFileSync(join(runDir(dir, 1), f), f);
  return { dir, path };
};
const branches = (dir) => execFileSync('git', ['branch', '--format=%(refname:short)'], { cwd: dir, encoding: 'utf8' }).trim().split('\n');

test("a fleet run gets one page, its files stacked, and the card's pop-up links it", async () => {
  const { block } = await import('../src/page.js');
  const { buildProject } = await import('../src/build.js');
  const dir = repo();
  writeFileSync(join(dir, 'pm', 'plan.md'), '# Plan\n\n## Milestones\n### M1 — First · in progress\nshort: first\nCards: #1, #2\n');
  mkdirSync(runDir(dir, 1), { recursive: true });
  writeFileSync(join(runDir(dir, 1), 'plan.md'), '# Plan for #1\n\nChange **sum.js**. <script>x</script>\n');
  writeFileSync(join(runDir(dir, 1), 'report.md'), '# Report\n\nAll passed.\n');
  const html = runPageHtml(1, { 'plan.md': readFileSync(join(runDir(dir, 1), 'plan.md'), 'utf8'), 'report.md': 'All passed.' }, block);
  assert.match(html, /<h1>Fleet run · #1<\/h1>/);
  assert.match(html, /<h2>Plan<\/h2><p>Change <strong>sum\.js<\/strong>/);
  assert.doesNotMatch(html, /<script>/, 'a helper-written file is shown, never run');
  assert.match(html, /<h2>Blind review<\/h2><p class="none">Didn't run\.<\/p>/);
  assert.match(html, /<h2>Security list<\/h2><p class="none">No hits in the scan/);
  buildProject(dir);
  assert.ok(existsSync(join(dir, 'pm', 'docs', 'run-1.html')));
  const page = readFileSync(join(dir, 'pm', 'index.html'), 'utf8');
  assert.match(page, /href="docs\/run-1\.html"[^>]*>.*Fleet run<\/a>/);
  assert.doesNotMatch(page, /docs\/run-2\.html/);
});

// Milo's pack (#268): a sample change on card-1 against main, in a repo with a long code
// file of small top-level functions (f100 to f199, four lines each with a comment above)
// and a short README.
const BIG = Array.from({ length: 100 }, (_, i) => `// f${100 + i} adds\nfunction f${100 + i}() {\n  return ${100 + i};\n}\n`).join('');
const packRepo = (change) => {
  const dir = repo();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'pipe' });
  git('branch', '-M', 'main');
  writeFileSync(join(dir, 'big.js'), BIG);
  writeFileSync(join(dir, 'README.md'), Array.from({ length: 20 }, (_, i) => `Readme line ${i + 1}`).join('\n') + '\n');
  writeFileSync(join(dir, 'old.js'), 'export const gone = 1;\n');
  git('add', 'big.js', 'README.md', 'old.js', 'pm/board.md');
  git('commit', '-qm', 'files');
  git('checkout', '-qb', 'card-1');
  change(dir, git);
  git('commit', '-qam', 'card');
  git('checkout', '-q', 'main');
  mkdirSync(runDir(dir, 1), { recursive: true });
  writeFileSync(join(runDir(dir, 1), 'plan.md'), 'ZEBRAPLAN: build it this way\n');
  writeFileSync(join(runDir(dir, 1), 'build.md'), 'ZEBRABUILD: built\n');
  return dir;
};
const edit = (dir, file, from, to) => writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8').replace(from, to));

test("Milo's pack has the done when, the diff, and each changed function or short file whole (#268)", () => {
  const dir = packRepo((d) => {
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
    edit(d, 'README.md', 'Readme line 7\n', 'Readme line seven\n');
  });
  const pack = reviewPack(dir, 1);
  assert.match(pack, /^## Done when\n\ndone when: the feed parses\n/);
  assert.match(pack, /## The change\n[\s\S]*-  return 150;\n\+  return 150 \+ 1;/);
  assert.match(pack, /### big\.js lines 201-204\n/);
  const block = pack.split('### big.js lines 201-204')[1].split('###')[0];
  assert.match(block, /201 {2}\/\/ f150 adds\n202 {2}function f150\(\) \{\n203 {2} {2}return 150 \+ 1;\n204 {2}\}\n/);
  const full = pack.split('## Changed code in full')[1];
  assert.doesNotMatch(full, /return 149;|return 151;|function f149|function f151/, 'not the neighbours (the diff has its own three lines of context)');
  assert.match(pack, /### README\.md \(whole file\)\n/);
  assert.match(pack.split('### README.md (whole file)')[1], /Readme line 1\n[\s\S]*Readme line seven\n[\s\S]*Readme line 20\n/);
  assert.doesNotMatch(pack, /Parse the feed/, 'no card title');
  assert.doesNotMatch(pack, /ZEBRAPLAN|ZEBRABUILD/, 'no plan or build notes');
});

test("a new short file is in Milo's pack whole, a deleted one only in the diff (#268)", () => {
  const dir = packRepo((d, git) => {
    writeFileSync(join(d, 'sum.js'), 'export const sum = (xs) => xs.reduce((a, b) => a + b, 0);\n');
    git('add', 'sum.js');
    git('rm', '-q', 'old.js');
  });
  const pack = reviewPack(dir, 1);
  assert.match(pack, /### sum\.js \(whole file\)\n`{3,}\nexport const sum/);
  assert.match(pack, /-export const gone = 1;/, 'the deletion is in the diff');
  assert.doesNotMatch(pack, /### old\.js/);
});

test("two changes in neighbouring blocks give one merged range in Milo's pack (#268)", () => {
  const dir = packRepo((d) => {
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
    edit(d, 'big.js', '  return 151;', '  return 151 + 1;');
    edit(d, 'big.js', '  return 170;', '  return 170 + 1;');
  });
  const pack = reviewPack(dir, 1);
  assert.deepEqual(pack.match(/### big\.js lines \d+-\d+/g), ['### big.js lines 201-208', '### big.js lines 281-284']);
});

test('soloagile fleet review <n> prints the pack and exits 0 (#268)', () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  const r = spawnSync('node', [PM, 'fleet', 'review', '1'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${reviewPack(dir, 1)}\n`);
  assert.match(r.stdout, /### big\.js lines 201-204/);
});

// Round 3 (#268): into a pipe, console.log then process.exit cut the pack at 64 KB.
test('soloagile fleet review <n> sends a pack over 64 KB whole through a slow pipe (#268)', () => {
  const dir = packRepo((d, git) => {
    // a new 45 KB file: its diff and its code in full make a pack of about 90 KB
    writeFileSync(join(d, 'wide.js'), `${`// ${'q'.repeat(450)}\n`.repeat(100)}`);
    git('add', 'wide.js');
  });
  const want = `${reviewPack(dir, 1)}\n`;
  assert.ok(Buffer.byteLength(want) > 70000, `the pack is over 70 KB: ${Buffer.byteLength(want)}`);
  for (let i = 0; i < 3; i++) {
    // the reader waits before it reads, so the pipe fills and Node is still writing at exit
    const r = spawnSync('sh', ['-c', `node "${PM}" fleet review 1 | (sleep 0.2; cat)`], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 24 });
    assert.equal(Buffer.byteLength(r.stdout), Buffer.byteLength(want), `try ${i + 1}: all of it arrived`);
    sizeLine(r.stdout.slice(0, -1));
  }
});

// Rework round 1 (#268): size limits, pm/ left out, odd entries, and the block rule's edges.
const fullPart = (pack) => pack.split('## Changed code in full')[1];
const sizeLine = (pack) => {
  const at = pack.lastIndexOf('\n\n');
  const m = pack.slice(at + 2).match(/^Size: (\d+) bytes \(\d+ KB\) above this line\.$/);
  assert.ok(m, `the pack ends with its size line: ${JSON.stringify(pack.slice(-120))}`);
  assert.equal(Number(m[1]), Buffer.byteLength(pack.slice(0, at)));
};

test("Milo's pack ends with a line giving its size (#268)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  sizeLine(reviewPack(dir, 1));
});

test("a long non-code file gives its changed regions with 20 lines around, numbered (#268)", () => {
  const json = `{\n${Array.from({ length: 400 }, (_, i) => `  "k${i + 1}": ${i + 1},`).join('\n')}\n  "last": 0\n}\n`;
  const dir = packRepo((d, git) => {
    writeFileSync(join(d, 'data.json'), json);
    git('add', 'data.json');
  });
  // a second commit on card-1 edits the json's line 201 ("k200"), so main has no data.json
  // and the file is new; edit on main instead so the change is one line.
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, stdio: 'pipe' });
  git('checkout', '-q', '-b', 'tmp', 'main');
  writeFileSync(join(dir, 'data.json'), json);
  git('add', 'data.json');
  git('commit', '-qm', 'json');
  git('branch', '-f', 'main', 'tmp');
  git('checkout', '-q', 'card-1');
  git('rebase', '-q', 'main');
  edit(dir, 'data.json', '"k200": 200,', '"k200": 2000,');
  git('commit', '-qam', 'edit json');
  git('checkout', '-q', 'main');
  git('branch', '-q', '-D', 'tmp');
  const full = fullPart(reviewPack(dir, 1));
  assert.match(full, /### data\.json lines 181-221\n/);
  assert.match(full, /181 {2} {2}"k180": 180,\n/);
  assert.match(full, /201 {2} {2}"k200": 2000,\n/);
  assert.match(full, /221 {2} {2}"k220": 220,\n/);
  assert.doesNotMatch(full, /"k179"|"k221"|\(whole file\)/);
});

test("a non-code file over 60 KB gives its changed regions only, even when short (#268)", () => {
  const long = Array.from({ length: 100 }, (_, i) => `v${i + 1} = '${'x'.repeat(700)}'`).join('\n') + '\n';
  const dir = packRepo((d, git) => {
    git('checkout', '-q', 'main');
    writeFileSync(join(d, 'wide.txt'), long);
    git('add', 'wide.txt');
    git('commit', '-qm', 'wide');
    git('checkout', '-q', 'card-1');
    git('rebase', '-q', 'main');
    edit(d, 'wide.txt', "v50 = '", "v50 = 'y");
  });
  const full = fullPart(reviewPack(dir, 1));
  assert.deepEqual(full.match(/### wide\.txt[^\n]*/g), ['### wide.txt lines 30-70']);
});

test("over 120 KB the pack gives the diff alone, with a note saying so (#268)", () => {
  const dir = packRepo((d, git) => {
    // two new files of 35 KB: the diff alone is 70 KB, with the code in full 140 KB
    for (const name of ['a.js', 'b.js']) writeFileSync(join(d, name), `${`// ${'z'.repeat(350)}\n`.repeat(100)}`);
    git('add', 'a.js', 'b.js');
  });
  const pack = reviewPack(dir, 1);
  const full = fullPart(pack);
  assert.doesNotMatch(full, /###/);
  assert.match(full, /would be \d+ KB, over 120 KB, so Milo has the diff alone/);
  assert.match(pack.split('## Changed code in full')[0], /\+\/\/ z{350}/, 'the diff is still there');
  sizeLine(pack);
});

test("files under pm/ are left out of the pack entirely, named by path only (#268)", () => {
  const dir = packRepo((d, git) => {
    mkdirSync(join(d, 'pm', 'runs', '1'), { recursive: true });
    writeFileSync(join(d, 'pm', 'runs', '1', 'build.md'), 'ZEBRABUILD: built\n');
    // the board change carries the card's title, as a moved card would
    edit(d, 'pm/board.md', '## Doing\n', '## Doing\n- #1 Parse the feed · M1 · 3 pts · fleet\n');
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
    git('add', 'pm');
  });
  const pack = reviewPack(dir, 1);
  assert.doesNotMatch(pack, /ZEBRABUILD/, 'no build notes, in the diff or anywhere');
  assert.doesNotMatch(pack, /Parse the feed/, 'no card title');
  assert.doesNotMatch(pack, /### pm\/|diff --git a\/pm\//);
  assert.match(pack, /\nLeft out of the pack: pm\/board\.md, pm\/runs\/1\/build\.md\n/);
  assert.match(fullPart(pack), /### big\.js lines 201-204/);
  assert.match(pack, /\+  return 150 \+ 1;/, 'the code change is still in the diff');
  sizeLine(pack);
});

test("only a top-level pm/ is left out: src/pm/x.js is shown in full (#268)", () => {
  const dir = packRepo((d, git) => {
    mkdirSync(join(d, 'src', 'pm'), { recursive: true });
    writeFileSync(join(d, 'src', 'pm', 'x.js'), 'export const x = 1;\n');
    git('add', 'src');
  });
  const pack = reviewPack(dir, 1);
  assert.match(pack, /\+export const x = 1;/);
  assert.match(fullPart(pack), /### src\/pm\/x\.js \(whole file\)\n`{3,}\nexport const x = 1;/);
  assert.doesNotMatch(pack, /Left out of the pack/);
});

test("a deleted pm/ file is named only, not in the diff (#268)", () => {
  const dir = packRepo((d, git) => {
    git('checkout', '-q', 'main');
    mkdirSync(join(d, 'pm', 'runs', '1'), { recursive: true });
    writeFileSync(join(d, 'pm', 'runs', '1', 'old.md'), 'ZEBRAOLD notes\n');
    git('add', 'pm');
    git('commit', '-qm', 'old notes');
    git('checkout', '-q', 'card-1');
    git('rebase', '-q', 'main');
    git('rm', '-q', 'pm/runs/1/old.md');
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
  });
  const pack = reviewPack(dir, 1);
  assert.doesNotMatch(pack, /ZEBRAOLD/);
  assert.match(pack, /\nLeft out of the pack: pm\/runs\/1\/old\.md\n/);
});

test("a diff alone over 120 KB gives each file's stat line and says it is too big for a blind review (#268)", () => {
  const dir = packRepo((d, git) => {
    writeFileSync(join(d, 'huge.js'), `${'// ZEBRAHUGE '.repeat(40)}\n`.repeat(300));
    git('add', 'huge.js');
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
  });
  const pack = reviewPack(dir, 1);
  assert.doesNotMatch(pack, /ZEBRAHUGE/, 'neither the diff nor the code');
  assert.match(pack, /^## Done when\n\ndone when: the feed parses\n/);
  assert.match(pack, /Too big for a blind review/);
  assert.match(pack, /\n ?big\.js +\| +2 \+-\n/);
  assert.match(pack, /\n ?huge\.js +\| +300 \++\n/);
  assert.doesNotMatch(pack, /### /);
  sizeLine(pack);
});

test("a code file over 60 KB keeps the whole function round its changed line (#268)", () => {
  const body = Array.from({ length: 200 }, (_, i) => `  total += ${i}; // ${'w'.repeat(400)}`).join('\n');
  const src = `function long() {\n  let total = 0;\n${body}\n  return total;\n}\n\nfunction other() {\n  return 2;\n}\n`;
  const dir = packRepo((d, git) => {
    git('checkout', '-q', 'main');
    writeFileSync(join(d, 'long.js'), src);
    git('add', 'long.js');
    git('commit', '-qm', 'long');
    git('checkout', '-q', 'card-1');
    git('rebase', '-q', 'main');
    edit(d, 'long.js', '  total += 100;', '  total += 1000;');
  });
  const full = fullPart(reviewPack(dir, 1));
  assert.deepEqual(full.match(/### long\.js[^\n]*/g), ['### long.js lines 1-204']);
  assert.match(full, /\n {2}1 {2}function long\(\) \{\n/);
  assert.match(full, /\n204 {2}\}\n/);
  assert.doesNotMatch(full, /function other/);
});

test("an indented changed comment stays in its own block, not the one below (#268)", () => {
  const filler = Array.from({ length: 300 }, (_, i) => `v${i} = ${i}`).join('\n');
  const dir = packRepo((d, git) => {
    git('checkout', '-q', 'main');
    writeFileSync(join(d, 'mod.py'), `def f():\n    x = 1\n    # note\ndef g():\n    return 2\n${filler}\n`);
    git('add', 'mod.py');
    git('commit', '-qm', 'py');
    git('checkout', '-q', 'card-1');
    git('rebase', '-q', 'main');
    edit(d, 'mod.py', '    # note\n', '    # a note\n');
  });
  const full = fullPart(reviewPack(dir, 1));
  assert.deepEqual(full.match(/### mod\.py[^\n]*/g), ['### mod.py lines 1-3']);
  assert.doesNotMatch(full, /def g/);
});

test("a pure deletion at the end of a long non-code file gives the region before it (#268)", () => {
  const md = Array.from({ length: 400 }, (_, i) => `Note line ${i + 1}`).join('\n') + '\n';
  const dir = packRepo((d, git) => {
    git('checkout', '-q', 'main');
    writeFileSync(join(d, 'notes.md'), md);
    git('add', 'notes.md');
    git('commit', '-qm', 'notes');
    git('checkout', '-q', 'card-1');
    git('rebase', '-q', 'main');
    edit(d, 'notes.md', 'Note line 400\n', '');
  });
  const pack = reviewPack(dir, 1);
  assert.match(pack, /-Note line 400\n/);
  const full = fullPart(pack);
  assert.deepEqual(full.match(/### notes\.md[^\n]*/g), ['### notes.md lines 379-399']);
  assert.match(full, /399 {2}Note line 399\n`/);
});

test("an empty changed-code part says why: only deletions, only pm/, or both (#268)", () => {
  const del = packRepo((d, git) => git('rm', '-q', 'old.js'));
  assert.match(fullPart(reviewPack(del, 1)), /^\n\nNone: the change only deletes files, so they are in the diff alone\.\n/);
  const pm = packRepo((d) => edit(d, 'pm/board.md', '## Ideas\n', '## Ideas\n- #3 Idea\n'));
  assert.match(fullPart(reviewPack(pm, 1)), /^\n\nNone: the change only touches files under pm\/, which are left out of the pack\.\n/);
  const both = packRepo((d, git) => {
    git('rm', '-q', 'old.js');
    edit(d, 'pm/board.md', '## Ideas\n', '## Ideas\n- #3 Idea\n');
  });
  assert.match(fullPart(reviewPack(both, 1)), /^\n\nNone: the change only deletes files, which are in the diff alone, and touches files under pm\/, which are left out of the pack\.\n/);
});

test("a binary file and a mode change are listed by name (#268)", () => {
  const dir = packRepo((d, git) => {
    writeFileSync(join(d, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0xff]));
    git('add', 'logo.png');
    chmodSync(join(d, 'README.md'), 0o755);
  });
  const full = fullPart(reviewPack(dir, 1));
  assert.match(full, /### logo\.png \(binary, not shown\)/);
  assert.match(full, /### README\.md \(mode change only\)/);
  assert.doesNotMatch(full, /Readme line/);
});

test("a submodule, or anything git show can't print, is listed by name (#268)", () => {
  // A gitlink to a commit this repo doesn't have; its empty folder keeps commit -a from
  // taking it for a deletion.
  const dir = packRepo((d, git) => {
    mkdirSync(join(d, 'vendor', 'lib'), { recursive: true });
    git('update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},vendor/lib`);
    edit(d, 'big.js', '  return 150;', '  return 150 + 1;');
  });
  const full = fullPart(reviewPack(dir, 1));
  assert.match(full, /### vendor\/lib \(submodule, not shown\)/);
});

test("a pure deletion in a long file gives the block it was in (#268)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;\n', ''));
  const full = fullPart(reviewPack(dir, 1));
  assert.deepEqual(full.match(/### big\.js[^\n]*/g), ['### big.js lines 201-203']);
  assert.match(full, /202 {2}function f150\(\) \{\n203 {2}\}\n/);
});

test("a changed comment line belongs to the block below it (#268)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '// f150 adds\n', '// f150 adds one\n'));
  const full = fullPart(reviewPack(dir, 1));
  assert.deepEqual(full.match(/### big\.js[^\n]*/g), ['### big.js lines 201-204']);
});

test("block rule: shell and Ruby closers end a block, a decorator joins the one below (#268)", () => {
  const sh = ['if [ -n "$a" ]; then', '  echo a', 'fi', 'for x in 1 2; do', '  echo $x', 'done', 'case $a in', '  b) echo b ;;', 'esac', 'def ruby', '  1', 'end', 'next=1'];
  assert.deepEqual(blockRanges(sh, [2]), [[1, 3]]);
  assert.deepEqual(blockRanges(sh, [5]), [[4, 6]]);
  assert.deepEqual(blockRanges(sh, [8]), [[7, 9]]);
  assert.deepEqual(blockRanges(sh, [11]), [[10, 12]]);
  const py = ['x = 1', '', '# cached', '@cache', '@wraps(f)', 'def g():', '    return 2', '', 'y = 3'];
  assert.deepEqual(blockRanges(py, [7]), [[3, 7]]);
  assert.deepEqual(blockRanges(py, [4]), [[3, 7]], 'a changed decorator gives the block below');
});

test("Milo's pack has every done when line of the card (#268)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  edit(dir, 'pm/board.md', '  done when: the feed parses\n', '  done when: the feed parses\n  done when: and its dates are kept\n');
  assert.match(reviewPack(dir, 1), /^## Done when\n\ndone when: the feed parses\ndone when: and its dates are kept\n\n## The change/);
});

test("Milo's pack refuses a card not on the board, one with no done when, and a git failure (#268)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  assert.throws(() => reviewPack(dir, 9), /#9 isn't on the board/);
  assert.throws(() => reviewPack(dir, 2), /#2 has no done when/);
  assert.throws(() => reviewPack(repo(), 1), /^Error: git diff/);
  const r = spawnSync('node', [PM, 'fleet', 'review', '9'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /#9 isn't on the board/);
});

test("a long fenced text gets a fence longer than its longest run of backticks (#268)", () => {
  const dir = packRepo((d, git) => {
    writeFileSync(join(d, 'ticks.md'), `${'`'.repeat(7)}\n${'a`b\n'.repeat(500000)}`);
    git('add', 'ticks.md');
  });
  assert.doesNotThrow(() => reviewPack(dir, 1));
});

const NC = " (reset not checked: usageResets isn't set)";

test('a resumed run keeps the usage from its first start (#271)', async () => {
  const dir = repo();
  assert.equal(await recordUsageStart(dir, 1, { pcts: { week: 4 } }, { now: new Date('2026-11-18T10:00:00Z') }), true);
  assert.equal(await recordUsageStart(dir, 1, { pcts: { week: 9 } }, { now: new Date('2026-11-18T12:00:00Z') }), false);
  assert.deepEqual(JSON.parse(readFileSync(join(runDir(dir, 1), 'usage-start.json'), 'utf8')), { at: '2026-11-18T10:00:00.000Z', pcts: { week: 4 } });
  await recordUsageStart(dir, 2, { pct: null, said: 'no usage address set' });
  assert.equal(JSON.parse(readFileSync(join(runDir(dir, 2), 'usage-start.json'), 'utf8')).said, 'no usage address set');
});

// Round 1 rework (#271).
const TS = (five, week, fiveReset = 27, weekReset = 9927) => async () => ({
  json: async () => ({ windows: { five_hour: { used_pct: five, minutes_to_reset: fiveReset }, seven_day: { used_pct: week, minutes_to_reset: weekReset } } }),
});
const TS_SETTINGS = { usageUrl: 'http://u.test/budget', usagePaths: { week: 'windows.seven_day.used_pct', '5 hours': 'windows.five_hour.used_pct' } };

test('a start saved with no numbers is replaced by a later one with numbers; one with numbers is kept (#271)', async () => {
  const dir = repo();
  const file = join(runDir(dir, 1), 'usage-start.json');
  assert.equal(await recordUsageStart(dir, 1, { pct: null, said: 'refused' }, { now: new Date('2026-11-18T10:00:00Z') }), true);
  assert.equal(await recordUsageStart(dir, 1, { pct: 4, pcts: { week: 4 } }, { now: new Date('2026-11-18T11:00:00Z') }), true);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { at: '2026-11-18T11:00:00.000Z', pcts: { week: 4 }, replaced: '2026-11-18T10:00:00.000Z' });
  assert.equal(await recordUsageStart(dir, 1, { pct: 9, pcts: { week: 9 } }, { now: new Date('2026-11-18T12:00:00Z') }), false);
  assert.equal(await recordUsageStart(dir, 1, { pct: null, said: 'refused' }), false);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).pcts, { week: 4 });
});

// Round 2 rework (#271).
test('round 2: a reset value counts only when it is a number above 0 (#271)', async () => {
  const settings = { ...TS_SETTINGS, usageResets: { week: 'windows.seven_day.minutes_to_reset', '5 hours': 'windows.five_hour.minutes_to_reset' } };
  for (const bad of [null, '', 0, -5, '30']) {
    const u = await readUsage(settings, TS(60.0, 5.0, bad, 9927));
    assert.deepEqual(u.resets, { week: 9927 }, `5 hours reset ${JSON.stringify(bad)}`);
  }
});

test('round 2: the address hides a # fragment, and any login in the error text (#271)', async () => {
  assert.equal(maskUrl('http://host/budget#key=x'), 'http://host/budget#…');
  assert.equal(maskUrl('http://me:pw@host/budget?t=1#k'), 'http://***@host/budget?…');
  const settings = { usageUrl: 'http://me:pw@host/budget' };
  const u = await readUsage(settings, async () => { throw new Error('fetch http://me:pw@host/budget/ failed, see https://a:b@other/x'); });
  assert.doesNotMatch(u.said, /me:pw|a:b/);
  assert.match(u.said, /http:\/\/\*\*\*@host\/budget\/ failed, see https:\/\/\*\*\*@other\/x/);
});

// #267: a fleet branch is brought up to date with main before Milo's review.
const T = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const commitIn = (cwd, file, text, msg = 'x') => {
  writeFileSync(join(cwd, file), text);
  execFileSync('git', ['add', file], { cwd });
  execFileSync('git', [...T, 'commit', '-qm', msg], { cwd });
};
const onMain = () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  return dir;
};

test('fleet clash names the files each card will change and the cards that share one (#278)', () => {
  const dir = repo();
  const board = BOARD.replace('- #2 No done when yet · M1 · 2 pts', '- #2 No done when yet · M1 · 2 pts\n  helper: owns src/feed.js, test/feed.test.js\n- #3 Third · M1 · 1 pt\n  done when: it works');
  writeFileSync(join(dir, 'pm', 'board.md'), board.replace('next-id: 3', 'next-id: 4'));
  mkdirSync(join(dir, 'pm', 'runs', '1'), { recursive: true });
  writeFileSync(join(dir, 'pm', 'runs', '1', 'plan.md'), '# Plan\n\n## Files to change and how\n- `src/feed.js`: parse it, see `docs/x.md`\n- `README.md`, a line\n\n## Tests\n- `test/other.test.js`\n');
  const run = (...a) => spawnSync('node', [PM, 'fleet', 'clash', ...a], { cwd: dir, encoding: 'utf8' });
  const shared = run('1', '2');
  assert.equal(shared.status, 1, shared.stderr);
  assert.match(shared.stdout, /#1: src\/feed\.js, docs\/x\.md, README\.md/);
  assert.doesNotMatch(shared.stdout, /#1:.*other\.test/, 'only the files section counts');
  assert.match(shared.stdout, /#2: src\/feed\.js, test\/feed\.test\.js/);
  assert.match(shared.stdout, /#1 and #2 share src\/feed\.js: one after the other/);
  const apart = run('2', '1', '--only', 'nothing');
  assert.equal(apart.status, 2, 'an unknown flag is refused');
  const none = run('1', '3');
  assert.equal(none.status, 2);
  assert.match(none.stderr, /#3 names no files: no plan\.md files section and no "helper: owns" note/);
});

test("fleet clash leaves code names out of a plan's files (#278)", () => {
  const dir = repo();
  mkdirSync(join(dir, 'pm', 'runs', '1'), { recursive: true });
  writeFileSync(join(dir, 'pm', 'runs', '1', 'plan.md'), '## Files to change\n- `tools/x.mjs` reads `main.title.away` and `Menu.row_key`, see `game/main.gd` and `README.md`\n');
  assert.deepEqual(cardFiles(dir, 1), ['tools/x.mjs', 'game/main.gd', 'README.md']);
});

// #277: Milo is started by a command, so his pack never passes through Orla's own words.
// A stand-in claude records what it was given and answers as Milo would.
const fakeClaude = (reply = 'No findings.') => {
  const bin = mkdtempSync(join(tmpdir(), 'fake-claude-'));
  const file = join(bin, 'claude');
  writeFileSync(file, `#!/bin/sh
out="${bin}"
pwd > "$out/cwd"
for a in "$@"; do printf '%s\\n--ARG--\\n' "$a"; done > "$out/args"
cat > "$out/stdin"
cat "$out/reply"
`);
  writeFileSync(join(bin, 'reply'), `${reply}\n`);
  chmodSync(file, 0o755);
  return { bin, file, read: (n) => readFileSync(join(bin, n), 'utf8') };
};
const argsOf = (raw) => raw.split('\n--ARG--\n').slice(0, -1);

test("soloagile fleet milo <n> gives Milo the review pack whole on his input and writes his reply to review.md (#277)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  const fake = fakeClaude('### 1. off by one\nwhere: big.js 202\nwhy: x\nseverity: low');
  const r = spawnSync('node', [PM, 'fleet', 'milo', '1'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SOLOAGILE_CLAUDE: fake.file } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fake.read('stdin'), reviewPack(dir, 1), 'the pack, byte for byte');
  const review = readFileSync(join(runDir(dir, 1), 'review.md'), 'utf8');
  assert.match(review, /### 1\. off by one\nwhere: big\.js 202/);
  assert.match(r.stdout, /off by one/, "Orla sees his reply, for the fact-check");
});

test("soloagile fleet milo <n> --round 2 adds the new reply under a Round 2 heading (#277)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  const env = (f) => ({ ...process.env, SOLOAGILE_CLAUDE: f.file });
  spawnSync('node', [PM, 'fleet', 'milo', '1'], { cwd: dir, encoding: 'utf8', env: env(fakeClaude('FIRST')) });
  const r = spawnSync('node', [PM, 'fleet', 'milo', '1', '--round', '2'], { cwd: dir, encoding: 'utf8', env: env(fakeClaude('No findings.')) });
  assert.equal(r.status, 0, r.stderr);
  const review = readFileSync(join(runDir(dir, 1), 'review.md'), 'utf8');
  assert.match(review, /FIRST[\s\S]*\n## Round 2\n\nNo findings\.\n$/);
});

test("soloagile fleet milo <n> exits 1 and writes nothing when Milo's run fails (#277)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  const bin = mkdtempSync(join(tmpdir(), 'fake-claude-'));
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\ncat >/dev/null\necho "not logged in" >&2\nexit 3\n');
  chmodSync(join(bin, 'claude'), 0o755);
  const r = spawnSync('node', [PM, 'fleet', 'milo', '1'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SOLOAGILE_CLAUDE: join(bin, 'claude') } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not logged in/);
  assert.ok(!existsSync(join(runDir(dir, 1), 'review.md')));
});

test('soloagile fleet scan --branch reads a parallel helper\'s branch, not card-<n> (#310)', () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  execFileSync('git', ['checkout', '-qb', 'worktree-agent-abc'], { cwd: dir });
  writeFileSync(join(dir, 'conf.js'), 'export const token = process.env.API_TOKEN;\n');
  execFileSync('git', ['add', 'conf.js'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'], { cwd: dir });
  execFileSync('git', ['checkout', '-q', 'main'], { cwd: dir });
  const r = spawnSync('node', [PM, 'fleet', 'scan', '4', '--branch', 'worktree-agent-abc'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /#4's change against main has 1 line to read for security:\n  conf\.js:1/);
  assert.equal(spawnSync('node', [PM, 'fleet', 'scan', '4', '--branch'], { cwd: dir, encoding: 'utf8' }).status, 2);
});

test('the parallel skill scans each helper branch before merging, notes hits on the card and lists them for the user (#310)', () => {
  const skill = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'parallel', 'SKILL.md'), 'utf8').replace(/\n\s*/g, ' ');
  const merge = skill.slice(skill.indexOf('**4. Merge back'), skill.indexOf('**5.'));
  assert.match(merge, /`soloagile fleet scan <n> --branch <branch>`/);
  assert.ok(merge.indexOf('fleet scan') < merge.indexOf('git merge --no-ff'), 'before the merge');
  assert.match(merge, /note it on the card \(`security: <file:line> …`/);
  assert.match(merge, /reading list for the user/);
  assert.match(skill, /the security reading list, file and line for each hit/);
  assert.match(skill, /Bash\(soloagile fleet scan:\*\)/);
});

test("soloagile fleet review --branch packs a parallel helper's branch (#311)", () => {
  const dir = repo();
  execFileSync('git', ['branch', '-M', 'main'], { cwd: dir });
  mkdirSync(join(dir, 'pm'), { recursive: true });
  writeFileSync(join(dir, 'pm', 'board.md'), '# Board\n<!-- next-id: 9 -->\n## Ideas\n## Up next\n## Doing\n- #5 Helper card · M1 · 3 pts · develop\n  done when: it adds two\n## Needs your look\n## Needs your decision\n## Done\n');
  execFileSync('git', ['checkout', '-qb', 'worktree-agent-xyz'], { cwd: dir });
  writeFileSync(join(dir, 'two.js'), 'export const two = 2;\n');
  execFileSync('git', ['add', 'two.js'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'], { cwd: dir });
  execFileSync('git', ['checkout', '-q', 'main'], { cwd: dir });
  const r = spawnSync('node', [PM, 'fleet', 'review', '5', '--branch', 'worktree-agent-xyz'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /done when: it adds two/);
  assert.match(r.stdout, /export const two = 2;/);
  assert.equal(spawnSync('node', [PM, 'fleet', 'milo', '5', '--branch'], { cwd: dir, encoding: 'utf8' }).status, 2);
});

test('the parallel skill gives a 3+ point or risky helper branch one blind Milo review before merging, no second round (#311)', () => {
  const skill = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'parallel', 'SKILL.md'), 'utf8').replace(/\n\s*/g, ' ');
  const merge = skill.slice(skill.indexOf('**4. Merge back'), skill.indexOf('**5.'));
  assert.match(merge, /A card of 3 points or more, or a risky one[^.]*one blind review/);
  assert.match(merge, /`soloagile fleet milo <n> --branch <branch>`/);
  assert.match(merge, /`soloagile fleet review <n> --branch <branch>`/);
  assert.match(merge, /Check each finding once against the code/);
  assert.match(merge, /No second review round: the checks decide the rest/);
  assert.ok(merge.indexOf('fleet milo') < merge.indexOf('git merge --no-ff'), 'before the merge');
  assert.match(skill, /Bash\(soloagile fleet milo:\*\)/);
});

test("Milo still can't read anything else: no tools, no settings or CLAUDE.md, an empty folder, his own prompt (#277)", () => {
  const dir = packRepo((d) => edit(d, 'big.js', '  return 150;', '  return 150 + 1;'));
  const fake = fakeClaude();
  const r = spawnSync('node', [PM, 'fleet', 'milo', '1'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SOLOAGILE_CLAUDE: fake.file } });
  assert.equal(r.status, 0, r.stderr);
  const args = argsOf(fake.read('args'));
  const after = (flag) => args[args.indexOf(flag) + 1];
  assert.ok(args.includes('-p'));
  assert.equal(after('--tools'), '', 'no tools at all');
  assert.equal(after('--setting-sources'), 'local', "the user's settings, hooks and CLAUDE.md stay out");
  assert.ok(args.includes('--strict-mcp-config'), 'no MCP servers');
  assert.ok(args.includes('--no-session-persistence'));
  assert.equal(after('--model'), 'sonnet', 'a different model from Tobin');
  const milo = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'agents', 'milo.md'), 'utf8');
  assert.equal(after('--system-prompt'), milo.replace(/^---\n[\s\S]*?\n---\n/, '').trim());
  const cwd = fake.read('cwd').trim();
  assert.notEqual(cwd, dir);
  assert.ok(!cwd.startsWith(dir), 'not inside the project');
  assert.ok(!existsSync(cwd), 'the empty folder is gone afterwards');
  assert.ok(!args.some((a) => a.includes('ZEBRAPLAN') || a.includes('ZEBRABUILD')), 'no plan or build notes');
  assert.ok(!fake.read('stdin').includes('ZEBRA'));
});
