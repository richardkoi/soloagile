// Projects take turns on shared things (#332): Godot, the graphics card, the laptop. A card
// that needs one says so in a "needs: godot" line, and its build holds a machine-wide lock
// for it: a file per thing in ~/.local/state/soloagile/locks (the user's pick a), naming the
// project, the card and the Claude session's process. A lock whose process has gone is
// stale and is cleared by the next taker.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

// The tests point SOLOAGILE_DIR at a folder of their own, and the locks follow it there.
export const lockDir = () =>
  process.env.SOLOAGILE_DIR
    ? join(process.env.SOLOAGILE_DIR, 'locks')
    : join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'soloagile', 'locks');

// A name is one word of letters, digits, dots and dashes, so it is a safe file name.
const NAME = /^[a-z0-9][a-z0-9.-]{0,39}$/;
const fileOf = (name) => join(lockDir(), `${name}.json`);

// The soloagile command itself ends at once, and so does the shell Claude runs it in, so
// the lock names the Claude session above them: the nearest parent process called claude,
// else the command's parent. Linux keeps the chain in /proc; elsewhere the parent it is.
export function sessionPid(start = process.ppid) {
  let pid = start;
  for (let i = 0; i < 12 && pid > 1; i++) {
    try {
      if (readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'claude') return pid;
      pid = Number(readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) /s, '').split(' ')[1]);
    } catch {
      break;
    }
  }
  return start;
}

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // there, but someone else's
  }
}

export function readLock(name) {
  try {
    return { name, ...JSON.parse(readFileSync(fileOf(name), 'utf8')) };
  } catch {
    return null;
  }
}

// { ok: true, lock, cleared } when this project now holds it (taken, kept, or taken over
// from a stale holder); { ok: false, lock } when another live session has it.
export function takeLock(name, { repo, card = null, pid = sessionPid(), now = new Date() }) {
  if (!NAME.test(name)) throw new Error(`"${name}" isn't a lock name: one word, such as godot or gpu`);
  mkdirSync(lockDir(), { recursive: true });
  const project = basename(repo);
  const held = readLock(name);
  let cleared = null;
  if (held && alive(held.pid) && held.project !== project) return { ok: false, lock: held };
  if (held && !alive(held.pid)) cleared = held;
  const lock = { project, repo, card, pid, at: now.toISOString() };
  const keep = held && !cleared && held.project === project;
  // A fresh lock is written only if no file is there, so two takers at once can't both win.
  try {
    if (held) rmSync(fileOf(name), { force: true });
    writeFileSync(fileOf(name), `${JSON.stringify(keep ? { ...lock, at: held.at } : lock)}\n`, { flag: 'wx' });
  } catch (err) {
    if (err.code === 'EEXIST') return { ok: false, lock: readLock(name) };
    throw err;
  }
  return { ok: true, lock: { name, ...lock }, cleared };
}

// Frees a lock this project holds; another project's live lock is left alone unless forced.
// 'freed' | 'none' | { held } (another project has it).
export function freeLock(name, { repo, force = false }) {
  const held = readLock(name);
  if (!held) return 'none';
  if (!force && held.project !== basename(repo) && alive(held.pid)) return { held };
  rmSync(fileOf(name), { force: true });
  return 'freed';
}

// A lock ends with its card (#338, Fable's finding 4): when card id of this project leaves
// Doing for Needs your look, Needs your decision or Done, every lock it holds is freed, so a
// forgotten unlock can't keep another project waiting. Returns the names freed.
export function freeCardLocks(repo, id) {
  const project = basename(repo);
  const mine = listLocks().filter((l) => l.project === project && l.card != null && Number(l.card) === Number(id));
  for (const l of mine) rmSync(fileOf(l.name), { force: true });
  return mine.map((l) => l.name);
}

export function listLocks() {
  if (!existsSync(lockDir())) return [];
  return readdirSync(lockDir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => readLock(f.slice(0, -5)))
    .filter(Boolean)
    .map((l) => ({ ...l, stale: !alive(l.pid) }));
}

const hhmm = (iso) => new Date(iso).toTimeString().slice(0, 5);
export const holderText = (l) => `${l.name} is held by ${l.project}${l.card ? ` #${l.card}` : ''} since ${hhmm(l.at)}`;

export function locksText(locks) {
  if (!locks.length) return 'soloagile: no locks held';
  return locks.map((l) => `${holderText(l)}${l.stale ? ' (stale: its session has gone; the next lock clears it)' : ''}`).join('\n');
}
