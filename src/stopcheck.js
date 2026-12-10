// The checks before Claude finishes (#313): a Stop hook. With the check-on-stop habit on, a
// turn that ends with uncommitted changes outside pm/ runs the project's checks (the commands
// under ## Checks in pm/overview.md). A failure goes back to Claude with its last 40 lines, so
// it fixes the problem before finishing. The third failure in a row tells Claude to stop and
// report instead, and the next stop is let through. It never runs during an away run (away
// checks each card itself), once soloagile usage says stop, or while background work is
// still running, since then the turn is only paused.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAway } from './away.js';
import { habitOn } from './habits.js';
import { ownDir } from './settings.js';

export const TRIES = 3;
const TAIL = 40;

// The commands under "## Checks": each bullet's first `code`.
export function checksOf(overview) {
  const at = overview.search(/^## Checks\s*$/m);
  if (at < 0) return [];
  const body = overview.slice(at).split('\n').slice(1);
  const end = body.findIndex((l) => /^## /.test(l));
  return (end < 0 ? body : body.slice(0, end)).map((l) => l.match(/^\s*[-*]\s+`([^`]+)`/)?.[1]).filter(Boolean);
}

// Changed files, pm/ left out: a board move alone isn't a change to check.
export function dirty(repo) {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) return false;
  return r.stdout.split('\n').filter(Boolean).some((l) => !/^.. "?pm\//.test(l));
}

const triesFile = (session) => join(ownDir(), 'stop-tries', `${String(session).replace(/[^\w.-]/g, '_')}.json`);
const readTries = (session) => {
  try {
    return JSON.parse(readFileSync(triesFile(session), 'utf8')).failed ?? 0;
  } catch {
    return 0;
  }
};
const writeTries = (session, failed) => {
  if (!failed) return rmSync(triesFile(session), { force: true });
  mkdirSync(join(ownDir(), 'stop-tries'), { recursive: true });
  writeFileSync(triesFile(session), `${JSON.stringify({ failed })}\n`);
};

const runCheck = (repo, command) => {
  const r = spawnSync('sh', ['-c', `${command} 2>&1`], { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.error ? `\n${r.error.message}` : ''}` };
};

// What the hook answers: null lets Claude stop; { decision: 'block', reason } sends it back.
// usageStop: resolves true once soloagile usage says stop; asked only when checks would run,
// so a clean or switched-off stop waits for nothing. run: how a check runs, for the tests.
export async function stopCheck(input, { usageStop = async () => false, run = runCheck } = {}) {
  const repo = input?.cwd;
  if (!repo || !existsSync(join(repo, 'pm'))) return null;
  if (!habitOn(repo, 'check-on-stop')) return null;
  if (readAway(repo)) return null; // a live away run; a dead one's file is cleared (#339)
  if ((input.background_tasks ?? []).some((t) => t.status === 'running')) return null;
  const session = input.session_id ?? 'session';
  const failed = readTries(session);
  if (failed >= TRIES) {
    writeTries(session, 0); // reported already: this stop goes through
    return null;
  }
  if (!dirty(repo)) {
    writeTries(session, 0);
    return null;
  }
  if (await usageStop()) return null;
  const overview = join(repo, 'pm', 'overview.md');
  const checks = existsSync(overview) ? checksOf(readFileSync(overview, 'utf8')) : [];
  for (const command of checks) {
    const { ok, out } = run(repo, command);
    if (ok) continue;
    const n = failed + 1;
    writeTries(session, n);
    const tail = out.trimEnd().split('\n').slice(-TAIL).join('\n');
    const then = n >= TRIES
      ? `That is ${TRIES} failures in a row: stop fixing, and tell the user what fails and what you tried.`
      : `Fix it, then finish (try ${n} of ${TRIES}).`;
    return { decision: 'block', reason: `soloagile check-on-stop: \`${command}\` failed with uncommitted changes. ${then}\nIts last ${TAIL} lines:\n${tail}` };
  }
  writeTries(session, 0);
  return null;
}
