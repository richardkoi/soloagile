// M54: the tools a person has installed, and which a project loads. Every name here is made up.
import './isolate.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lstatSync, readFileSync, symlinkSync } from 'node:fs';
import { sessionStartOutput } from '../src/session.js';
import { listFile, newTools, readList, saveList } from '../src/toollist.js';
import { findTools, toolsIn, toolsText } from '../src/tools.js';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soloagile');
const home = process.env.CLAUDE_CONFIG_DIR;
const put = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const project = () => mkdtempSync(join(tmpdir(), 'proj-'));
const state = (repo) => Object.fromEntries(toolsIn(repo).map((t) => [t.key, t.on]));

function installTools() {
  put(join(home, 'plugins', 'cache', 'solder', '.claude-plugin', 'plugin.json'), { name: 'solder-helper', description: 'Draws circuits' });
  put(join(home, 'plugins', 'installed_plugins.json'), { version: 2, plugins: { 'solder-helper@bench': [{ installPath: join(home, 'plugins', 'cache', 'solder') }], 'paint@shop': [] } });
  put(join(home, 'plugins', 'synced', 'acct', 'manifest.json'), { plugins: [{ name: 'game-talk', description: 'Asks about games' }] });
  put(join(home, 'skills', 'printer', 'SKILL.md'), '---\nname: printer\ndescription: >\n  Prints\n  parts\n---\nbody');
  put(join(home, 'skills', 'notes.txt', 'x'), 'not a skill');
  put(join(home, '.claude.json'), { mcpServers: { shelf: { command: 'x', env: { API_KEY: 'sk-secret-1' }, headers: { Authorization: 'Bearer hush' } } }, claudeAiMcpEverConnected: ['claude.ai Travel'] });
  put(join(home, 'settings.json'), { enabledPlugins: { 'solder-helper@bench': true } });
}

beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  for (const f of ['tools.json', 'tools-offered.json', 'projects.json']) rmSync(join(process.env.SOLOAGILE_DIR, f), { force: true });
});

test('tools finds plugins, synced plugins, personal skills and MCP servers, with what each is for (#355)', () => {
  installTools();
  assert.deepEqual(findTools().map((t) => [t.key, t.description]), [
    ['plugin:solder-helper@bench', 'Draws circuits'],
    ['plugin:paint@shop', ''],
    ['plugin:game-talk@synced', 'Asks about games'],
    ['skill:printer', 'Prints parts'],
    ['mcp:shelf', ''],
    ['mcp:claude.ai Travel', ''],
  ]);
});

test('each tool is on or off as Claude Code reads it: the project over the user, an MCP server off when denied (#355)', () => {
  installTools();
  const repo = project();
  assert.deepEqual(state(repo), { 'plugin:solder-helper@bench': true, 'plugin:paint@shop': false, 'plugin:game-talk@synced': true, 'skill:printer': true, 'mcp:shelf': true, 'mcp:claude.ai Travel': true });
  put(join(repo, '.claude', 'settings.json'), { enabledPlugins: { 'solder-helper@bench': false, 'paint@shop': false }, skillOverrides: { printer: 'off' } });
  put(join(repo, '.claude', 'settings.local.json'), { enabledPlugins: { 'paint@shop': true }, deniedMcpServers: [{ serverName: 'shelf' }] });
  assert.deepEqual(state(repo), { 'plugin:solder-helper@bench': false, 'plugin:paint@shop': true, 'plugin:game-talk@synced': true, 'skill:printer': false, 'mcp:shelf': false, 'mcp:claude.ai Travel': true });
});

test('nothing installed, or files that are not JSON, says so and fails nothing (#355)', () => {
  assert.equal(toolsText(toolsIn(project())), 'No plugins, personal skills or MCP servers found on this machine.');
  put(join(home, '.claude.json'), '{oops');
  put(join(home, 'plugins', 'installed_plugins.json'), '[]');
  assert.deepEqual(findTools(), []);
});

test('soloagile tools prints no secret from an MCP server, in words or as JSON (#355)', () => {
  installTools();
  for (const args of [['tools'], ['tools', '--json']]) {
    const r = spawnSync(BIN, args, { cwd: project(), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /shelf/);
    assert.doesNotMatch(r.stdout, /sk-secret-1|hush|API_KEY/);
  }
});

const PRINTER = { types: ['hardware'], stages: ['parts'], use: 'prints a case' };

test('a saved list keeps what was there, takes off a null, and stays a link to the copy in git (#356)', () => {
  assert.equal(readList(), null);
  const kept = join(project(), 'tools.json');
  saveList({ tools: { 'skill:printer': PRINTER, 'mcp:shelf': { types: ['all'] } } });
  put(kept, readFileSync(listFile(), 'utf8'));
  rmSync(listFile());
  symlinkSync(kept, listFile());
  saveList({ types: ['hardware', 'robot'], tools: { 'mcp:shelf': null, 'plugin:paint@shop': { types: ['robot'] } } });
  assert.ok(lstatSync(listFile()).isSymbolicLink());
  assert.deepEqual(JSON.parse(readFileSync(kept, 'utf8')), { types: ['hardware', 'robot'], tools: { 'skill:printer': PRINTER, 'plugin:paint@shop': { types: ['robot'] } } });
});

test('a wrong list is refused with every mistake named, and nothing is written (#356)', () => {
  assert.throws(
    () => saveList({ tools: { printer: PRINTER, 'skill:a': { types: ['boats'] }, 'skill:b': { types: ['game'], stages: ['lunch'] }, 'skill:c': {} } }),
    (err) => ['"printer" must start with', 'no type "boats"', 'no stage "lunch"', 'skill:c needs types'].every((w) => err.message.includes(w)),
  );
  assert.equal(readList(), null);
});

test('a tool installed after the list was made is offered once at a session start, and never without a list (#356)', () => {
  installTools();
  const repo = project();
  put(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 1 -->\n');
  const start = () => sessionStartOutput({ cwd: repo }).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(start(), /tool list/);
  saveList({ tools: { 'skill:printer': PRINTER } });
  assert.deepEqual(newTools(), []);
  put(join(home, 'skills', 'lathe', 'SKILL.md'), '---\nname: lathe\ndescription: Turns wood\n---\n');
  assert.match(start(), /New since the user's tool list was made: lathe\./);
  assert.doesNotMatch(start(), /lathe/);
});
