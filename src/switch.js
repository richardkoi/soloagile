// Gives a project its type, and switches its tools to match the person's list (M54, #357).
// The switches go in the project's .claude/settings.local.json, the file Claude Code keeps
// for one person and out of git, so nobody's tools reach a repo other people share. What was
// changed is kept in ~/.soloagile/projects.json, so it can all be put back:
//   { "/path/to/project": { "type": "hardware", "also": ["skill:lathe"], "set": { "<key>": { "was": …, "now": … } } } }
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { git } from './git.js';
import { ownDir } from './settings.js';
import { STAGES, readList } from './toollist.js';
import { findTools, isOn, settingsFiles, switchedOff } from './tools.js';
import { writeWhole } from './write.js';

const stateFile = () => join(ownDir(), 'projects.json');
const localFile = (repo) => join(repo, '.claude', 'settings.local.json');
const at = (repo) => realpathSync(resolve(repo));

// A file with a mistake in it is refused, never written over.
function readObject(file) {
  if (!existsSync(file)) return {};
  let v;
  try {
    v = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file} is not valid JSON, so nothing was changed: ${err.message}`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${file} is not a JSON object, so nothing was changed`);
  return v;
}

const writeObject = (file, value) => changing(file, () => {
  mkdirSync(dirname(file), { recursive: true });
  writeWhole(existsSync(file) ? realpathSync(file) : file, `${JSON.stringify(value, null, 2)}\n`);
});

// Why a folder is shut, and the command that opens it: chmod is refused to anyone but its owner.
export function cantWrite(dir, code, me = process.getuid?.()) {
  const left = "so this project's tools were left as they were";
  if (code === 'EROFS') return `${dir} is on a read-only disk, ${left}`;
  if (me !== undefined && statSync(dir).uid !== me) return `${dir} belongs to another user, ${left}; to make it yours: sudo chown "$USER" "${dir}"`;
  return `${dir} is read-only, ${left}; to let soloagile write there: chmod u+w "${dir}"`;
}

// A folder that can't be written to is named, with the fix, in place of Node's EACCES (#370).
function changing(file, change) {
  try {
    change();
  } catch (err) {
    if (!['EACCES', 'EPERM', 'EROFS'].includes(err.code)) throw err;
    let dir = dirname(existsSync(file) ? realpathSync(file) : file);
    while (!existsSync(dir)) dir = dirname(dir);
    throw new Error(cantWrite(dir, err.code));
  }
}

// The path the project is kept under: its own, or its old one after the folder was renamed or
// moved. An old path counts when it is gone and every switch it was given is in this
// project's file, since the file moved with the folder. Null when neither is there.
function keptUnder(all, repo) {
  const key = at(repo);
  if (Object.hasOwn(all, key)) return key;
  let local;
  try {
    local = readObject(localFile(key));
  } catch {
    return null;
  }
  const same = ([name, { now }]) => SWITCH[split(name).kind]?.get(local, split(name).name) === now;
  const moved = Object.entries(all).filter(([path, { set }]) => Object.keys(set ?? {}).length && !existsSync(path) && Object.entries(set).every(same));
  // Two that differ can't be told apart, so neither is taken.
  return moved.length && moved.every(([, e]) => e.type === moved[0][1].type) ? moved[0][0] : null;
}

// What the project was given: { type, also, set }, or null when it has no type yet.
export function projectTools(repo) {
  const all = readObject(stateFile());
  const key = keptUnder(all, repo);
  return key === null ? null : all[key];
}

function keep(repo, entry) {
  const all = readObject(stateFile());
  const old = keptUnder(all, repo);
  if (old !== null) delete all[old];
  if (entry) all[at(repo)] = entry;
  writeObject(stateFile(), all);
}

// A tool's own switch in a settings object: undefined when the object says nothing of it.
const SWITCH = {
  plugin: {
    get: (s, name) => s.enabledPlugins?.[name],
    set: (s, name, v) => setIn(s, 'enabledPlugins', name, v),
    value: (on) => on,
  },
  skill: {
    get: (s, name) => s.skillOverrides?.[name],
    set: (s, name, v) => setIn(s, 'skillOverrides', name, v),
    value: (on) => (on ? 'on' : 'off'),
  },
  // A server can only be kept out: there is no setting that lets a denied one back in.
  mcp: {
    get: (s, name) => (denied(s).some((d) => d?.serverName === name) ? 'denied' : undefined),
    set: (s, name, v) => {
      const rest = denied(s).filter((d) => d?.serverName !== name);
      if (v !== undefined) rest.push({ serverName: name });
      if (rest.length) s.deniedMcpServers = rest;
      else delete s.deniedMcpServers;
    },
    value: (on) => (on ? undefined : 'denied'),
  },
};
const denied = (s) => (Array.isArray(s.deniedMcpServers) ? s.deniedMcpServers : []);
function setIn(s, group, name, v) {
  if (v !== undefined) s[group] = { ...s[group], [name]: v };
  else if (s[group]) {
    delete s[group][name];
    if (!Object.keys(s[group]).length) delete s[group];
  }
}
const split = (key) => ({ key, kind: key.slice(0, key.indexOf(':')), name: key.slice(key.indexOf(':') + 1) });

// Takes back what an earlier run wrote. A switch the user has changed since is theirs: it stays.
function takeBack(local, set = {}) {
  for (const [key, { was, now }] of Object.entries(set)) {
    const { kind, name } = split(key);
    if (SWITCH[kind].get(local, name) === now) SWITCH[kind].set(local, name, was ?? undefined);
  }
}

const wants = (entry, key, { type, also }) => entry.types.includes('all') || entry.types.includes(type) || also.includes(key);

// Works out the project's switches afresh from its type and the list, and writes them.
// also adds to the extras it had, and without takes some off.
// Returns { on, off, kept, missing }: kept are the user's own switches that say otherwise.
export function applyTools(repo, { type, also: more = [], without = [] } = {}) {
  repo = at(repo);
  const list = readList();
  if (!list) throw new Error('no tool list yet: /soloagile:tools makes one');
  const before = projectTools(repo);
  type ??= before?.type;
  if (!type) throw new Error(`which type is this project? soloagile tools type "<type>", one of: ${list.types.join(', ')}`);
  if (!list.types.includes(type)) throw new Error(`there is no type "${type}"; the types are ${list.types.join(', ')}`);
  for (const key of more) if (!Object.hasOwn(list.tools, key)) throw new Error(`${key} isn't in the tool list; soloagile tools list prints it`);
  // An extra it had that has since left the list goes with it.
  const had = (before?.also ?? []).filter((key) => Object.hasOwn(list.tools, key));
  const also = [...new Set([...had, ...more])].filter((key) => !without.includes(key));

  const file = localFile(repo);
  // Checked in, the file is everyone's, so one person's tools don't belong in it.
  if (git(repo, 'ls-files', '--error-unmatch', '.claude/settings.local.json').status === 0) throw new Error(".claude/settings.local.json is in this project's git, so its tools were left alone");
  const local = readObject(file);
  takeBack(local, before?.set);

  const [user, shared] = settingsFiles(repo).map((f, i) => (i < 2 ? readObject(f) : {}));
  const outside = [user, shared, switchedOff(repo)];
  const installed = new Set(findTools(repo).map((t) => t.key));
  const result = { on: [], off: [], kept: [], missing: [] };
  const set = {};
  for (const [key, entry] of Object.entries(list.tools)) {
    const tool = split(key);
    const sw = SWITCH[tool.kind];
    if (!sw || /^soloagile@/.test(tool.name)) continue; // an agent has no switch, and soloagile never turns itself off
    const want = wants(entry, key, { type, also });
    if (tool.kind !== 'mcp' && !installed.has(key)) {
      if (want) result.missing.push(key);
      continue;
    }
    if (isOn(tool, [...outside, local]) !== want) {
      const was = sw.get(local, tool.name);
      const now = sw.value(want);
      // Their own switch in this file, or a server denied somewhere else, wins over the list.
      if (was !== undefined || now === undefined) {
        result.kept.push(key);
        continue;
      }
      sw.set(local, tool.name, now);
      set[key] = { was: was ?? null, now };
    }
    result[want ? 'on' : 'off'].push(key);
  }
  const made = before ? before.made : !existsSync(file);
  if (Object.keys(set).length) ignoreLocally(repo);
  // Kept first, so an undo knows of every switch in the file; when the file can't be written,
  // what was kept before is put back, because the old switches are still in it.
  keep(repo, { type, also, set, made });
  try {
    writeOrRemove(file, local, made);
  } catch (err) {
    keep(repo, before);
    throw err;
  }
  return result;
}

function writeOrRemove(file, local, made) {
  if (Object.keys(local).length || (existsSync(file) && !made)) writeObject(file, local);
  else changing(file, () => rmSync(file, { force: true }));
}

// Puts the project's settings back as they were, and forgets its type. False when it had none.
export function undoTools(repo) {
  repo = at(repo);
  const before = projectTools(repo);
  if (!before) return false;
  const file = localFile(repo);
  const local = readObject(file);
  takeBack(local, before.set);
  keep(repo, null);
  try {
    writeOrRemove(file, local, before.made);
  } catch (err) {
    keep(repo, before);
    throw err;
  }
  return true;
}

// Claude Code usually ignores the file for everyone already. Where nothing does, the line goes
// in .git/info/exclude, which is this copy's own, so the project shows no change to commit.
function ignoreLocally(repo) {
  if (git(repo, 'rev-parse', '--git-dir').status !== 0) return;
  if (git(repo, 'check-ignore', '-q', '.claude/settings.local.json').status === 0) return;
  const file = resolve(repo, git(repo, 'rev-parse', '--git-path', 'info/exclude').stdout.trim());
  mkdirSync(dirname(file), { recursive: true });
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  // "**/" because the project may be a folder inside the repo, and the line is read from its top.
  appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}**/.claude/settings.local.json\n`);
}

// The tools to offer at a moment: those the list gives that stage, for this project's type,
// that this project loads. A project with no type gets only the tools meant for every project.
export function toolsFor(repo, stage) {
  if (!Object.hasOwn(STAGES, stage)) throw new Error(`there is no stage "${stage}"; the stages are ${Object.keys(STAGES).join(', ')}`);
  const list = readList();
  if (!list) return [];
  repo = at(repo);
  const { type = null, also = [] } = projectTools(repo) ?? {};
  const files = settingsFiles(repo).map((f) => {
    try {
      return readObject(f);
    } catch {
      return {}; // a broken file is Claude Code's to report; a moment's tools are only a hint
    }
  });
  const settings = [switchedOff(repo), ...files];
  const installed = new Set(findTools(repo).map((t) => t.key));
  return Object.entries(list.tools)
    .filter(([key, t]) => Object.hasOwn(t.stages ?? {}, stage) && wants(t, key, { type, also }))
    .map(([key, t]) => ({ ...split(key), does: t.stages[stage] }))
    .filter((t) => t.kind === 'agent' || (installed.has(t.key) && isOn(t, settings)));
}

const KIND = { plugin: 'plugin', skill: 'skill', mcp: 'MCP server', agent: 'agent' };
export const stageText = (tools) => tools.map((t) => `- ${t.name.replace(/@.*/, '')} (${KIND[t.kind]}): ${t.does}`).join('\n');

// What a session is told of the later moments (#360): which of the user's tools to offer, and
// when. Claude offers; nothing runs that the user didn't pick. Null with none to offer, so
// such a project gets no extra text. The interview is init's own, so it isn't said here.
export function momentsText(repo) {
  const moments = Object.entries(STAGES)
    .filter(([stage]) => stage !== 'interview')
    .map(([stage, when]) => [stage, when, toolsFor(repo, stage)])
    .filter(([, , tools]) => tools.length)
    .map(([stage, when, tools]) => `${when} (${stage}): ${tools.map((t) => t.name.replace(/@.*/, '')).join(', ')}`);
  if (!moments.length) return null;
  return `The user's own tools to offer here: ${moments.join('; ')}. At each moment run \`soloagile tools for <moment>\`, offer its tools in one question (multiSelect), and run only those picked; in an away run, don't offer, and say on the card what wasn't run.`;
}

const names = (keys) => keys.map((k) => split(k).name).join(', ');

export function appliedText(repo, r) {
  const { type } = projectTools(repo);
  return [
    `soloagile: this project is "${type}"`,
    `  on: ${names(r.on) || 'none from the list'}`,
    `  off: ${names(r.off) || 'none from the list'}`,
    ...(r.kept.length ? [`  left as you set them: ${names(r.kept)}`] : []),
    ...(r.missing.length ? [`  not installed here: ${names(r.missing)}`] : []),
    '  An open session sees skills at once, plugins after /reload-plugins, and MCP servers when it is next started.',
    '  soloagile tools undo puts it back.',
  ].join('\n');
}
