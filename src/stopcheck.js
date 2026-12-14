// The checks before Claude finishes (#313): a Stop hook. With the check-on-stop habit on, a
// turn that ends with uncommitted changes outside pm/ runs the project's checks (the commands
// under ## Checks in pm/overview.md). A failure goes back to Claude with its last 40 lines, so
// it fixes the problem before finishing. The third failure in a row tells Claude to stop and
// report instead, and the next stop is let through. It never runs during an away run (away
// checks each card itself), once soloagile usage says stop, or while background work is
// still running, since then the turn is only paused.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

// What this session's Stop hook last found (#340, the user's pick a): { hash, result, failed,
// reason }. hash is the tree's changes when it last looked; result is pass, fail or gave-up.
const stateFile = (session) => join(ownDir(), 'stop-tries', `${String(session).replace(/[^\w.-]/g, '_')}.json`);
const readState = (session) => {
  try {
    return JSON.parse(readFileSync(stateFile(session), 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (session, state) => {
  if (!state) return rmSync(stateFile(session), { force: true });
  mkdirSync(join(ownDir(), 'stop-tries'), { recursive: true });
  writeFileSync(stateFile(session), `${JSON.stringify(state)}\n`);
};

// The tree's changes outside pm/, as one hash: the diff against HEAD and each untracked
// file's name and content. The same hash means nothing changed since the hook last looked.
export function treeHash(repo) {
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).stdout ?? '';
  const h = createHash('sha1');
  h.update(git('diff', 'HEAD', '--', '.', ':(exclude)pm'));
  for (const f of git('ls-files', '--others', '--exclude-standard', '--', '.', ':(exclude)pm').split('\n').filter(Boolean)) {
    h.update(`\0${f}\0`);
    try {
      h.update(readFileSync(join(repo, f)));
    } catch {
      // gone, or a folder: its name is enough
    }
  }
  return h.digest('hex');
}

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
  if (!dirty(repo)) {
    writeState(session, null);
    return null;
  }
  const hash = treeHash(repo);
  const st = readState(session);
  const stopNow = `That is ${TRIES} failures in a row: stop fixing, and tell the user what fails and what you tried.`;
  const blocked = (n, command, tail) => ({
    decision: 'block',
    reason: `soloagile check-on-stop: \`${command}\` failed with uncommitted changes. ${n >= TRIES ? stopNow : `Fix it, then finish (try ${n} of ${TRIES}).`}\nIts last ${TAIL} lines:\n${tail}`,
  });
  // Nothing changed since the last look (#340): a pass or a give-up stands, with no run; an
  // unfixed failure counts as another try, from the output already had.
  if (st.hash === hash) {
    if (st.result === 'pass' || st.result === 'gave-up') return null;
    if (st.result === 'fail') {
      const n = st.failed + 1;
      writeState(session, { hash, result: n >= TRIES ? 'gave-up' : 'fail', failed: n, command: st.command, tail: st.tail });
      return blocked(n, st.command, st.tail);
    }
  }
  if (await usageStop()) return null;
  const overview = join(repo, 'pm', 'overview.md');
  const checks = existsSync(overview) ? checksOf(readFileSync(overview, 'utf8')) : [];
  for (const command of checks) {
    const { ok, out } = run(repo, command);
    if (ok) continue;
    const n = (st.result === 'fail' ? st.failed : 0) + 1;
    const tail = out.trimEnd().split('\n').slice(-TAIL).join('\n');
    // After the third failure the hook gives up on this tree for good: later stops with the
    // same changes go through without a run, so Claude can't loop on a check it can't fix.
    writeState(session, { hash, result: n >= TRIES ? 'gave-up' : 'fail', failed: n, command, tail });
    return blocked(n, command, tail);
  }
  writeState(session, { hash, result: 'pass' });
  return null;
}
