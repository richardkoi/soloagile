// A person's own list of their tools: which project types each is for, and at which moments
// it helps (M54). It is theirs alone, in ~/.soloagile/tools.json, so nobody's tools are named
// in soloagile. Claude drafts it in /soloagile:tools and saves it here on the user's yes.
//   { "types": ["hardware", "game", "web app", "other"],
//     "tools": { "skill:printer": { "types": ["hardware"], "stages": { "parts": "prints a case" } } } }
// stages: the moments Claude offers it, each with what it does then; a tool may have none.
// types: ["all"] is for every project, and [] for none, so it is off in every sorted project.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownDir } from './settings.js';
import { findTools } from './tools.js';
import { writeWhole } from './write.js';

export const DEFAULT_TYPES = ['hardware', 'game', 'web app', 'other'];
// The moments a tool can step in at, in the order a project meets them.
export const STAGES = {
  interview: "a new project's interview",
  plan: 'planning a project or a milestone',
  parts: 'before buying or wiring parts',
  deploy: 'before the first deploy',
  retro: "a milestone's retro",
};
// An agent has no switch of its own, but it can still be named for a stage.
const KEY = /^(plugin|skill|mcp|agent):\S.*$/;

export const listFile = () => join(ownDir(), 'tools.json');
const offeredFile = () => join(ownDir(), 'tools-offered.json');

const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s.trim());

// Throws with every mistake named, so a list is saved right or not at all.
export function checkList(list) {
  const wrong = [];
  const types = list?.types ?? DEFAULT_TYPES;
  if (!strings(types) || types.includes('all')) wrong.push('types must be a list of type names, without "all"');
  const tools = list?.tools;
  if (!tools || typeof tools !== 'object' || Array.isArray(tools)) wrong.push('tools must be an object, one entry a tool');
  else
    for (const [key, t] of Object.entries(tools)) {
      if (!KEY.test(key)) wrong.push(`"${key}" must start with plugin:, skill:, mcp: or agent:`);
      if (!strings(t?.types)) wrong.push(`${key} needs types: a list, ["all"], or [] for no project`);
      else for (const x of t.types) if (x !== 'all' && strings(types) && !types.includes(x)) wrong.push(`${key}: there is no type "${x}"; the types are ${types.join(', ')}`);
      if (t?.stages === undefined) continue;
      if (!t.stages || typeof t.stages !== 'object' || Array.isArray(t.stages)) {
        wrong.push(`${key}: stages must be an object, each stage with what the tool does then`);
        continue;
      }
      for (const [s, does] of Object.entries(t.stages)) {
        if (!Object.hasOwn(STAGES, s)) wrong.push(`${key}: there is no stage "${s}"; the stages are ${Object.keys(STAGES).join(', ')}`);
        else if (typeof does !== 'string' || !does.trim() || /[\r\n]/.test(does)) wrong.push(`${key}: say in one line what it does at ${s}`);
      }
    }
  if (wrong.length) throw new Error(wrong.join('\n'));
  return { types, tools };
}

// The saved list, or null when the person has none: then soloagile works as it did before.
export function readList() {
  const file = listFile();
  if (!existsSync(file)) return null;
  let list;
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${err.message}`);
  }
  try {
    return checkList(list);
  } catch (err) {
    throw new Error(`${file}: ${err.message}`);
  }
}

// Adds entries to the list, or replaces them, keeping the rest. A null entry takes a tool off.
export function saveList(change) {
  const now = readList() ?? { types: DEFAULT_TYPES, tools: {} };
  const tools = { ...now.tools, ...(change?.tools ?? {}) };
  for (const [key, t] of Object.entries(tools)) if (t === null) delete tools[key];
  const list = checkList({ types: change?.types ?? now.types, tools });
  mkdirSync(ownDir(), { recursive: true });
  // The file may be a link to a copy the person keeps in git: write that, and keep the link.
  const file = listFile();
  writeWhole(existsSync(file) ? realpathSync(file) : file, `${JSON.stringify(list, null, 2)}\n`);
  markOffered(findTools().map((t) => t.key));
  return list;
}

function offered() {
  try {
    const v = JSON.parse(readFileSync(offeredFile(), 'utf8'));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function markOffered(keys) {
  mkdirSync(ownDir(), { recursive: true });
  writeFileSync(offeredFile(), `${JSON.stringify([...new Set([...offered(), ...keys])].sort(), null, 2)}\n`);
}

// Tools installed since the list was made, that the user hasn't been asked about yet.
export function newTools() {
  const list = readList();
  if (!list) return [];
  const seen = new Set([...Object.keys(list.tools), ...offered()]);
  return findTools().filter((t) => !seen.has(t.key));
}

// One line for the session start, said once for each new tool.
export function offerNewTools() {
  const fresh = newTools();
  if (!fresh.length) return null;
  markOffered(fresh.map((t) => t.key));
  return `New since the user's tool list was made: ${fresh.map((t) => t.name).join(', ')}. Offer once to sort ${fresh.length === 1 ? 'it' : 'them'} with /soloagile:tools.`;
}
