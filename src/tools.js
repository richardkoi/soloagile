// The tools a person has installed in Claude Code (plugins, personal skills and MCP
// servers), and which of them this project loads (M54). soloagile names nobody's tools: it
// reads what is on the machine, read only. A tool's key is its kind and the name Claude
// Code's own settings use for it: plugin:<name>@<marketplace>, skill:<folder>, mcp:<server>.
// CLAUDE_CONFIG_DIR moves Claude Code's folder; the tests use it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
// Claude Code keeps MCP servers in ~/.claude.json, or inside the folder when it is moved.
const claudeJson = () => (process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : join(homedir(), '.claude.json'));

// Claude Code owns these files, so one that is missing or odd is read as empty.
function readJson(file) {
  try {
    const v = JSON.parse(readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

const folders = (dir) => {
  try {
    return readdirSync(dir).filter((n) => !n.startsWith('.')).sort();
  } catch {
    return [];
  }
};

// A skill's description, from its front matter: on the description line, or folded under it.
function describe(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return '';
  }
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const m = /^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m.exec(front);
  return (m?.[1] ?? '').replace(/^[|>][+-]?/, '').replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2');
}

function findPlugins() {
  const dir = join(claudeDir(), 'plugins');
  const found = new Map();
  const about = (path) => String(readJson(join(path, '.claude-plugin', 'plugin.json')).description ?? '');
  for (const [name, installs] of Object.entries(readJson(join(dir, 'installed_plugins.json')).plugins ?? {})) {
    const path = Array.isArray(installs) ? installs.at(-1)?.installPath : null;
    found.set(name, typeof path === 'string' ? about(path) : '');
  }
  // Plugins that come with a claude.ai account: one folder an account, older copies as name~g2.
  for (const account of folders(join(dir, 'synced'))) {
    for (const p of readSynced(join(dir, 'synced', account))) found.set(`${p.name}@synced`, String(p.description ?? ''));
  }
  return [...found].map(([name, description]) => ({ key: `plugin:${name}`, kind: 'plugin', name, description }));
}

// The versions of a plugin that Claude Code has installed, one for each scope it is installed in.
export const installedVersions = (plugin) =>
  Object.entries(readJson(join(claudeDir(), 'plugins', 'installed_plugins.json')).plugins ?? {})
    .filter(([name, installs]) => name.startsWith(`${plugin}@`) && Array.isArray(installs))
    .flatMap(([, installs]) => installs.map((i) => i?.version));

const readSynced = (dir) => {
  const list = readJson(join(dir, 'manifest.json')).plugins;
  return Array.isArray(list) ? list.filter((p) => typeof p?.name === 'string') : [];
};

function findSkills() {
  const dir = join(claudeDir(), 'skills');
  return folders(dir)
    .filter((name) => existsSync(join(dir, name, 'SKILL.md')))
    .map((name) => ({ key: `skill:${name}`, kind: 'skill', name, description: describe(join(dir, name, 'SKILL.md')) }));
}

// Names only: a server's settings can hold keys and passwords, so nothing else of it is read out.
// A server can be this project's alone: kept under its path in Claude Code's file, or in .mcp.json.
function findServers(repo) {
  const own = readJson(claudeJson());
  const names = new Set([
    ...Object.keys(own.mcpServers ?? {}),
    ...list(own.claudeAiMcpEverConnected),
    ...(repo ? [...Object.keys(ownEntry(repo).mcpServers ?? {}), ...Object.keys(readJson(join(resolve(repo), '.mcp.json')).mcpServers ?? {})] : []),
  ]);
  return [...names].filter((n) => typeof n === 'string').map((name) => ({ key: `mcp:${name}`, kind: 'mcp', name, description: '' }));
}

const list = (v) => (Array.isArray(v) ? v : []);
const ownEntry = (repo) => readJson(claudeJson()).projects?.[resolve(repo)] ?? {};

// With a repo, the servers only that project has are there too.
export const findTools = (repo = null) => [...findPlugins(), ...findSkills(), ...findServers(repo)];

// The servers the user switched off for this project inside Claude Code, in the shape of a
// settings file, so isOn reads them beside the others.
export function switchedOff(repo) {
  const { disabledMcpServers, disabledMcpjsonServers } = ownEntry(repo);
  return { deniedMcpServers: [...list(disabledMcpServers), ...list(disabledMcpjsonServers)].map((serverName) => ({ serverName })) };
}

// The settings files Claude Code reads for a project, weakest first.
export const settingsFiles = (repo) => [join(claudeDir(), 'settings.json'), join(resolve(repo), '.claude', 'settings.json'), join(resolve(repo), '.claude', 'settings.local.json')];

// Is a tool on in this project? For plugins and skills the last file that names it wins; an
// MCP server is off when any file denies it. A plugin is off until something turns it on.
export function isOn(tool, settings) {
  if (tool.kind === 'mcp') return !settings.some((s) => (Array.isArray(s.deniedMcpServers) ? s.deniedMcpServers : []).some((d) => d?.serverName === tool.name));
  if (tool.kind === 'plugin') return (settings.map((s) => s.enabledPlugins?.[tool.name]).findLast((v) => v !== undefined) ?? tool.name.endsWith('@synced')) === true;
  return settings.map((s) => s.skillOverrides?.[tool.name]).findLast((v) => v !== undefined) !== 'off';
}

// Every tool found, with whether this project loads it.
export function toolsIn(repo) {
  const settings = [switchedOff(repo), ...settingsFiles(repo).map(readJson)];
  return findTools(repo).map((t) => ({ ...t, on: isOn(t, settings) }));
}

const KINDS = { plugin: 'Plugins', skill: 'Personal skills', mcp: 'MCP servers' };
const short = (text, n = 90) => (text.length > n ? `${text.slice(0, n).replace(/\s+\S*$/, '')}…` : text);

export function toolsText(tools) {
  if (!tools.length) return 'No plugins, personal skills or MCP servers found on this machine.';
  return Object.entries(KINDS)
    .map(([kind, title]) => [title, tools.filter((t) => t.kind === kind)])
    .filter(([, list]) => list.length)
    .map(([title, list]) => [`${title}:`, ...list.map((t) => `  ${t.on ? 'on ' : 'off'}  ${t.name}${t.description ? `  ${short(t.description)}` : ''}`)].join('\n'))
    .join('\n');
}
