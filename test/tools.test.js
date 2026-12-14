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
import { rulesText, sessionStartOutput, startSummary } from '../src/session.js';
import { checkList, listFile, newTools, readList, saveList } from '../src/toollist.js';
import { existsSync } from 'node:fs';
import { applyTools, projectTools, stageText, toolsFor, undoTools } from '../src/switch.js';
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

const PRINTER = { types: ['hardware'], stages: { parts: 'prints a case' } };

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
    () => saveList({ tools: { printer: PRINTER, 'skill:a': { types: ['boats'] }, 'skill:b': { types: ['game'], stages: { lunch: 'eats' } }, 'skill:c': {}, 'skill:d': { types: ['game'], stages: { plan: '' } } } }),
    (err) => ['"printer" must start with', 'no type "boats"', 'no stage "lunch"', 'skill:c needs types', 'skill:d: say in one line'].every((w) => err.message.includes(w)),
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

const LIST = {
  types: ['hardware', 'game'],
  tools: {
    'plugin:solder-helper@bench': { types: ['hardware'] },
    'plugin:paint@shop': { types: ['game'] },
    'plugin:game-talk@synced': { types: ['game'], stages: { interview: 'asks about the game' } },
    'skill:printer': { types: ['hardware'], stages: { parts: 'prints a case' } },
    'mcp:shelf': { types: ['all'], stages: { plan: 'finds old research' } },
    'mcp:claude.ai Travel': { types: [] },
    'agent:checker': { types: ['game'], stages: { deploy: 'checks the repo' } },
  },
};
const gitProject = () => {
  const repo = project();
  spawnSync('git', ['init', '-q', repo]);
  return repo;
};
const localOf = (repo) => join(repo, '.claude', 'settings.local.json');

test("a project's type turns on its tools and turns off the rest, and leaves git clean (#357)", () => {
  installTools();
  saveList(LIST);
  const repo = gitProject();
  const r = applyTools(repo, { type: 'game' });
  assert.deepEqual(state(repo), { 'plugin:solder-helper@bench': false, 'plugin:paint@shop': true, 'plugin:game-talk@synced': true, 'skill:printer': false, 'mcp:shelf': true, 'mcp:claude.ai Travel': false });
  assert.deepEqual(r.off.sort(), ['mcp:claude.ai Travel', 'plugin:solder-helper@bench', 'skill:printer']);
  assert.equal(spawnSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).stdout, '');
  assert.equal(projectTools(repo).type, 'game');
});

test('changing the type, or applying twice, works from the start each time, and --also keeps one more (#357)', () => {
  installTools();
  saveList(LIST);
  const repo = gitProject();
  applyTools(repo, { type: 'game' });
  applyTools(repo, { type: 'hardware', also: ['plugin:paint@shop'] });
  applyTools(repo);
  assert.deepEqual(state(repo), { 'plugin:solder-helper@bench': true, 'plugin:paint@shop': true, 'plugin:game-talk@synced': false, 'skill:printer': true, 'mcp:shelf': true, 'mcp:claude.ai Travel': false });
  undoTools(repo);
  assert.equal(existsSync(localOf(repo)), false);
  assert.equal(projectTools(repo), null);
});

test('settings already in the file stay as they were, and undo puts the file back (#357)', () => {
  installTools();
  saveList(LIST);
  const repo = gitProject();
  const own = { permissions: { allow: ['Bash(ls:*)'] }, enabledPlugins: { 'solder-helper@bench': true, 'other@place': false }, deniedMcpServers: [{ serverName: 'noisy' }] };
  put(localOf(repo), `${JSON.stringify(own, null, 2)}\n`);
  const r = applyTools(repo, { type: 'game' });
  const after = JSON.parse(readFileSync(localOf(repo), 'utf8'));
  assert.deepEqual(after.permissions, own.permissions);
  assert.equal(after.enabledPlugins['solder-helper@bench'], true);
  assert.equal(after.enabledPlugins['other@place'], false);
  assert.ok(after.deniedMcpServers.some((d) => d.serverName === 'noisy'));
  assert.deepEqual(r.kept, ['plugin:solder-helper@bench']);
  assert.equal(undoTools(repo), true);
  assert.equal(readFileSync(localOf(repo), 'utf8'), `${JSON.stringify(own, null, 2)}\n`);
  assert.equal(undoTools(repo), false);
});

test('a switch the user changed after is theirs: applying again and undo leave it (#357)', () => {
  installTools();
  saveList(LIST);
  const repo = gitProject();
  applyTools(repo, { type: 'game' });
  const s = JSON.parse(readFileSync(localOf(repo), 'utf8'));
  s.skillOverrides.printer = 'on';
  put(localOf(repo), s);
  assert.deepEqual(applyTools(repo).kept, ['skill:printer']);
  undoTools(repo);
  assert.deepEqual(JSON.parse(readFileSync(localOf(repo), 'utf8')), { skillOverrides: { printer: 'on' } });
});

test('a tool in no list is left alone, and soloagile never turns itself off (#357)', () => {
  installTools();
  put(join(home, 'settings.json'), { enabledPlugins: { 'solder-helper@bench': true, 'soloagile@soloagile': true } });
  put(join(home, 'skills', 'lathe', 'SKILL.md'), '---\nname: lathe\ndescription: Turns wood\n---\n');
  saveList({ types: ['game'], tools: { 'plugin:soloagile@soloagile': { types: [] }, 'skill:printer': { types: [] } } });
  const repo = gitProject();
  applyTools(repo, { type: 'game' });
  assert.deepEqual(JSON.parse(readFileSync(localOf(repo), 'utf8')), { skillOverrides: { printer: 'off' } });
});

test('no list, an unknown type, a file in git or one that is not JSON is refused, and nothing is written (#357)', () => {
  installTools();
  const repo = gitProject();
  assert.throws(() => applyTools(repo, { type: 'game' }), /no tool list yet/);
  saveList(LIST);
  assert.throws(() => applyTools(repo), /which type is this project\?/);
  assert.throws(() => applyTools(repo, { type: 'boat' }), /no type "boat"/);
  put(localOf(repo), '{ oops');
  assert.throws(() => applyTools(repo, { type: 'game' }), /not valid JSON, so nothing was changed/);
  assert.equal(readFileSync(localOf(repo), 'utf8'), '{ oops');
  put(localOf(repo), '{}');
  spawnSync('git', ['-C', repo, 'add', '-f', '.claude/settings.local.json']);
  assert.throws(() => applyTools(repo, { type: 'game' }), /in this project's git/);
  assert.equal(projectTools(repo), null);
});

test("a moment's tools are the ones its stage names, for this project's type, installed and on (#358)", () => {
  installTools();
  const repo = gitProject();
  const at = (stage) => toolsFor(repo, stage).map((t) => t.key);
  assert.deepEqual(at('plan'), [], 'no list, nothing to offer');
  saveList(LIST);
  assert.deepEqual(at('plan'), ['mcp:shelf'], 'no type yet: only what every project uses');
  assert.deepEqual(at('interview'), []);
  applyTools(repo, { type: 'game' });
  assert.equal(stageText(toolsFor(repo, 'interview')), '- game-talk (plugin): asks about the game');
  assert.deepEqual(at('deploy'), ['agent:checker']);
  assert.deepEqual(at('parts'), []);
  assert.throws(() => at('lunch'), /no stage "lunch"/);
  const r = spawnSync(BIN, ['tools', 'for', 'parts'], { cwd: repo, encoding: 'utf8' });
  assert.equal(r.status + r.stdout + r.stderr, '0', 'a stage with no tools prints nothing');
  const untyped = spawnSync(BIN, ['tools', 'for', 'parts'], { cwd: gitProject(), encoding: 'utf8' });
  assert.match(untyped.stderr, /no type yet, so it loads every tool.*hardware, game/, 'a project with no type is told so (#364)');
});

test('a session is told which tools to offer at each later moment, and a project with none gets no extra text (#360)', () => {
  installTools();
  const repo = gitProject();
  put(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 1 -->\n');
  const start = () => startSummary(repo, { url: 'x' }).context;
  const before = start();
  saveList({ ...LIST, tools: { ...LIST.tools, 'mcp:shelf': { types: ['all'] } } });
  applyTools(repo, { type: 'hardware', also: [] });
  assert.match(start(), /own tools to offer here: before buying or wiring parts \(parts\): printer\. At each moment/);
  assert.doesNotMatch(start(), /game-talk|interview/, "the interview is init's own");
  assert.match(rulesText(repo), /own tools to offer here/);
  saveList({ tools: { 'skill:printer': { types: ['hardware'] } } });
  applyTools(repo);
  assert.equal(start(), before);
  writeFileSync(listFile(), '{ oops');
  assert.equal(start(), before, 'a broken list never stops a session start');
});

test('the session start stays at about 4 KB with a full tool list (#360)', () => {
  installTools();
  const repo = gitProject();
  put(join(repo, 'pm', 'board.md'), '# Board\n<!-- next-id: 1 -->\n');
  const without = startSummary(repo, { url: 'x' }).context.length;
  const all = { plan: 'finds', parts: 'checks', deploy: 'ships', retro: 'tells' };
  saveList({ types: ['game'], tools: Object.fromEntries(['skill:printer', 'mcp:shelf', 'plugin:solder-helper@bench', 'plugin:game-talk@synced'].map((k) => [k, { types: ['game'], stages: all }])) });
  applyTools(repo, { type: 'game' });
  const added = startSummary(repo, { url: 'x' }).context.length - without;
  assert.ok(added > 100 && added < 700, `${added} characters added`);
  assert.ok(without + added < 4096, `${without + added} characters in all, with an empty board`);
});

test("the README's example list is one soloagile takes (#361)", () => {
  const readme = readFileSync(join(dirname(BIN), '..', 'README.md'), 'utf8');
  const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(readme)[1]);
  assert.equal(Object.keys(checkList(example).tools).length, 3);
  for (const word of ['tools type', 'tools apply', 'tools undo']) assert.ok(readme.includes(`soloagile ${word}`), word);
});
