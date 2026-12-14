// A live away run on the page (#330, the user's pick a: a strip under the title).
// `soloagile away start` leaves pm/away.json with the run's start; each card move rebuilds
// the page, which reads it and says the card in hand, the cards done since the start and the
// likely finish. `soloagile away end` takes the file away, and the strip with it.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { batchGuess, byWhen } from './guess.js';
import { alive, sessionPid } from './lock.js';

export const awayPath = (repo) => join(repo, 'pm', 'away.json');

// The file names the run's Claude session by its process (#339), so a run that died, its
// terminal closed or the machine restarted, can be told from one still going.
export function startAway(repo, now = new Date(), pid = sessionPid()) {
  writeFileSync(awayPath(repo), `${JSON.stringify({ started: now.toISOString(), pid })}\n`);
}

// True when there was a run to end.
export function endAway(repo) {
  const p = awayPath(repo);
  if (!existsSync(p)) return false;
  rmSync(p);
  return true;
}

// { started: Date } or null; a file that can't be read is no run. A run whose session has
// gone (#339, Fable's finding 5) is no run either: its file is removed here, so the next
// build drops the strip and the Stop hook works again. A file from before #339 names no
// session and is taken as live.
export function readAway(repo) {
  let json;
  try {
    json = JSON.parse(readFileSync(awayPath(repo), 'utf8'));
  } catch {
    return null;
  }
  if (Number.isInteger(json.pid) && !alive(json.pid)) {
    rmSync(awayPath(repo), { force: true });
    return null;
  }
  const started = new Date(json.started);
  return Number.isNaN(started.getTime()) ? null : { started };
}

const at = (s) => new Date(s.replace(' ', 'T')).getTime();
const lane = (board, name) => (board.columns.find((c) => c.name === name)?.cards ?? []).filter((c) => c.points !== null);

// "Away · #318 in hand · 4 done · likely 15:40". Done counts each card that reached Needs
// your look since the run began; the finish is the likely guess for Up next and Doing.
export function awaySays(away, board, events, now = new Date()) {
  if (!away) return null;
  // The history keeps minutes; a card moved in the run's first minute still counts.
  const from = Math.floor(away.started.getTime() / 60000) * 60000;
  const done = new Set(events.filter((e) => e.lane === 'Needs your look' && at(e.at) >= from).map((e) => e.id)).size;
  const doing = lane(board, 'Doing');
  const left = lane(board, 'Up next').length + doing.length;
  const parts = ['Away', doing.length ? `#${doing[0].id} in hand` : 'between cards', `${done} done`];
  const g = left ? batchGuess(events, left) : null;
  if (!left) parts.push('Up next is empty');
  else if (g) parts.push(`likely ${byWhen(now, g.likely)}`);
  return parts.join(' · ');
}
