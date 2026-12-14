// What the code review of M54 found, each with the case that broke. Every name is made up.
import './isolate.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionStartOutput } from '../src/session.js';
import { listFile, saveList } from '../src/toollist.js';
import { applyTools, cantWrite, projectTools, toolsFor, undoTools } from '../src/switch.js';
import { toolsIn } from '../src/tools.js';

// Claude Code often adds the settings file to the user's own git ignore list, which would hide
// a missing line here, so git reads none of that.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.XDG_CONFIG_HOME = join(process.env.SOLOAGILE_DIR, 'xdg');
const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const home = process.env.CLAUDE_CONFIG_DIR;
const put = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const skill = (name) => put(join(home, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name}\n---\n`);
const project = () => {
  const repo = mkdtempSync(join(tmpdir(), 'proj-'));
  spawnSync('git', ['init', '-q', repo]);
  return repo;
};
const localOf = (repo) => join(repo, '.claude', 'settings.local.json');
const off = (repo) => toolsIn(repo).filter((t) => !t.on).map((t) => t.name);
const cli = (cwd, args, input) => spawnSync(BIN, ['tools', ...args], { cwd, input, encoding: 'utf8' });

beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  for (const f of ['tools.json', 'tools-offered.json', 'projects.json']) rmSync(join(process.env.SOLOAGILE_DIR, f), { force: true });
  for (const s of ['printer', 'lathe', 'kiln']) skill(s);
  saveList({ types: ['hardware', 'game'], tools: { 'skill:printer': { types: ['hardware'] }, 'skill:lathe': { types: [] }, 'skill:kiln': { types: [] } } });
});

test('a project in a subfolder of a git repo shows no file to commit, however often its tools are applied', () => {
  const top = project();
  const repo = join(top, 'apps', 'game');
  mkdirSync(repo, { recursive: true });
  applyTools(repo, { type: 'game' });
  applyTools(repo);
  assert.equal(spawnSync('git', ['-C', top, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout, '');
  assert.equal(readFileSync(join(top, '.git', 'info', 'exclude'), 'utf8').match(/settings\.local/g).length, 1);
});

test("a server added for one project, or in its .mcp.json, is found there and offered at its moment", () => {
  const repo = project();
  put(join(home, '.claude.json'), { projects: { [repo]: { mcpServers: { bench: { env: { KEY: 'sk-1' } } } } } });
  put(join(repo, '.mcp.json'), { mcpServers: { shelf: { command: 'x' } } });
  saveList({ tools: { 'mcp:bench': { types: ['game'], stages: { parts: 'prices parts' } }, 'mcp:shelf': { types: ['game'], stages: { parts: 'looks on the shelf' } } } });
  applyTools(repo, { type: 'game' });
  assert.deepEqual(toolsFor(repo, 'parts').map((t) => t.name).sort(), ['bench', 'shelf']);
  assert.equal(toolsIn(project()).some((t) => t.kind === 'mcp'), false, 'another project has neither');
});

test('a server switched off for a project in Claude Code reads as off, and is left as the user set it', () => {
  const repo = project();
  put(join(home, '.claude.json'), { mcpServers: { shelf: {} }, projects: { [repo]: { disabledMcpServers: ['shelf'] } } });
  saveList({ tools: { 'mcp:shelf': { types: ['all'], stages: { plan: 'finds' } } } });
  const r = applyTools(repo, { type: 'game' });
  assert.deepEqual(r.kept, ['mcp:shelf']);
  assert.ok(off(repo).includes('shelf'));
  assert.deepEqual(toolsFor(repo, 'plan'), []);
});

test('a second --also adds to the first, a plain type keeps both, and --without takes one off', () => {
  const repo = project();
  cli(repo, ['type', 'game', '--also', 'skill:lathe']);
  cli(repo, ['apply', '--also', 'skill:kiln']);
  assert.deepEqual(off(repo), ['printer']);
  cli(repo, ['type', 'game']);
  assert.deepEqual(projectTools(repo).also, ['skill:lathe', 'skill:kiln']);
  cli(repo, ['apply', '--without', 'skill:lathe']);
  assert.deepEqual(off(repo), ['lathe', 'printer']);
});

test('an extra taken off the list is dropped, and one just typed that is not on it is refused', () => {
  const repo = project();
  applyTools(repo, { type: 'game', also: ['skill:lathe'] });
  saveList({ tools: { 'skill:lathe': null } });
  applyTools(repo);
  assert.deepEqual(projectTools(repo).also, []);
  assert.throws(() => applyTools(repo, { also: ['skill:lathe'] }), /skill:lathe isn't in the tool list/);
});

test('many new tools at once never push the session start over its limit', () => {
  const repo = project();
  const cards = Array.from({ length: 90 }, (_, i) => `- #${i + 1} A card with a fairly long title that takes up room number ${i} · M1 · 2 pts`).join('\n');
  put(join(repo, 'pm', 'board.md'), `# Board\n<!-- next-id: 99 -->\n## Needs your look\n${cards}\n## Up next\n${cards.replace(/#(\d+)/g, (_, n) => `#${+n + 100}`)}\n`);
  for (let i = 0; i < 40; i++) skill(`a-new-skill-with-quite-a-long-name-${i}`);
  const text = sessionStartOutput({ cwd: repo }).hookSpecificOutput.additionalContext;
  assert.match(text, /New since the user's tool list was made: .* and \d+ more/);
  assert.ok(text.length <= 9500, `${text.length} characters`);
});

test('a renamed project keeps its type, and its switches can still be changed and undone', () => {
  const repo = project();
  applyTools(repo, { type: 'game' });
  const moved = `${repo}-moved`;
  renameSync(repo, moved);
  assert.equal(projectTools(moved)?.type, 'game');
  applyTools(moved, { type: 'hardware' });
  assert.deepEqual(off(moved), ['kiln', 'lathe']);
  assert.equal(Object.keys(read(join(process.env.SOLOAGILE_DIR, 'projects.json'))).length, 1, 'the old folder is forgotten');
  assert.equal(undoTools(moved), true);
  assert.equal(existsSync(localOf(moved)), false);
  assert.equal(projectTools(project()), null, 'another project takes nothing over');
});

test('a settings file that cannot be written leaves the earlier type whole, and undo still works', { skip: process.getuid?.() === 0 && 'root writes anywhere' }, () => {
  const repo = project();
  applyTools(repo, { type: 'game' });
  const before = readFileSync(localOf(repo), 'utf8');
  chmodSync(join(repo, '.claude'), 0o555);
  assert.throws(() => applyTools(repo, { type: 'hardware' }));
  chmodSync(join(repo, '.claude'), 0o755);
  assert.equal(readFileSync(localOf(repo), 'utf8'), before);
  assert.equal(projectTools(repo).type, 'game');
  undoTools(repo);
  assert.equal(existsSync(localOf(repo)), false);
});

test('a save that would save nothing, or has a word it does not know, is refused', () => {
  const r = cli(project(), ['save', '-'], JSON.stringify({ 'skill:a': { types: ['game'] } }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /"skill:a".*types and tools/s);
  assert.throws(() => saveList({}), /types or tools/);
  assert.throws(() => saveList({ tools: { 'skill:printer': { types: ['game'], stage: { plan: 'x' } } } }), /skill:printer: .*"stage"/);
});

test('a list that is a link to a place that is not there is never replaced by a new one', () => {
  rmSync(listFile());
  symlinkSync(join(tmpdir(), 'unplugged', 'tools.json'), listFile());
  assert.throws(() => saveList({ tools: { 'skill:printer': { types: ['game'] } } }), /is a link to .*unplugged/);
  assert.ok(lstatSync(listFile()).isSymbolicLink());
  assert.equal(cli(project(), ['list']).status, 1, 'it is not called "no list yet"');
});

// Found on 2026-12-14: a .claude folder left read-only by Windows gave a raw EACCES (#370).
test('a read-only folder is named with its fix, and the settings and the saved type stay as they were (#370)', () => {
  const repo = project();
  const dir = join(repo, '.claude');
  const refused = (...args) => {
    const r = cli(repo, args);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(`${dir} is read-only`), r.stderr);
    assert.ok(r.stderr.includes(`chmod u+w "${dir}"`), r.stderr);
    assert.doesNotMatch(r.stderr, /EACCES|\.tmp/);
  };
  put(localOf(repo), { permissions: { allow: ['Read'] } });
  const before = readFileSync(localOf(repo), 'utf8');
  chmodSync(dir, 0o555);
  try {
    refused('type', 'game');
    assert.equal(readFileSync(localOf(repo), 'utf8'), before);
    assert.equal(projectTools(repo), null, 'it still has no type');
    chmodSync(dir, 0o755);
    applyTools(repo, { type: 'hardware' });
    const hardware = readFileSync(localOf(repo), 'utf8');
    chmodSync(dir, 0o555);
    refused('type', 'game');
    refused('undo');
    assert.equal(readFileSync(localOf(repo), 'utf8'), hardware);
    assert.equal(projectTools(repo).type, 'hardware');
  } finally {
    chmodSync(dir, 0o755);
  }
  // With no .claude yet, the folder it would go in is the one to name; and a settings file
  // soloagile made itself is taken away again by undo, which a read-only folder stops too.
  const bare = project();
  chmodSync(bare, 0o555);
  try {
    const r = cli(bare, ['type', 'game']);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(`chmod u+w "${bare}"`), r.stderr);
  } finally {
    chmodSync(bare, 0o755);
  }
  applyTools(bare, { type: 'game' });
  chmodSync(join(bare, '.claude'), 0o555);
  try {
    const r = cli(bare, ['undo']);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(`chmod u+w "${join(bare, '.claude')}"`), r.stderr);
    assert.equal(projectTools(bare).type, 'game');
  } finally {
    chmodSync(join(bare, '.claude'), 0o755);
  }
});

test('the fix fits why the folder is shut: its own owner, another user, or a read-only disk (#370)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shut-'));
  const mine = process.getuid();
  assert.match(cantWrite(dir, 'EACCES', mine), /is read-only.*chmod u\+w "/);
  const theirs = cantWrite(dir, 'EACCES', mine + 1);
  assert.match(theirs, /belongs to another user.*sudo chown "\$USER" "/);
  assert.doesNotMatch(theirs, /chmod/);
  const disk = cantWrite(dir, 'EROFS', mine);
  assert.match(disk, /is on a read-only disk/);
  assert.doesNotMatch(disk, /chmod|chown/);
  for (const said of [theirs, disk]) assert.ok(said.includes(dir) && /left as they were/.test(said), said);
});
