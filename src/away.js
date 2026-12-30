// A live away run on the page (#330, the user's pick a: a strip under the title).
// `soloagile away start` leaves pm/away.json with the run's start; each card move rebuilds
// the page, which reads it and says the card in hand, the cards done since the start and the
// likely finish. `soloagile away end` takes the file away, and the strip with it.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isApproved, isLater, parseBoard } from './board.js';
import { batchGuess, byWhen, leftSays, readGuess } from './guess.js';
import { localDate } from './init.js';
import { alive, sessionPid } from './lock.js';
import { heldBy } from './next.js';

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
  const reported = new Date(json.reported ?? NaN);
  return Number.isNaN(started.getTime()) ? null : { started, reported: Number.isNaN(reported.getTime()) ? null : reported };
}

const at = (s) => new Date(s.replace(' ', 'T')).getTime();
const lane = (board, name) => (board.columns.find((c) => c.name === name)?.cards ?? []).filter((c) => c.points !== null);

// "Away · #318 in hand · 4 done · likely 15:40". Done counts each card that reached Needs
// your look, or Done on its check (#381), since the run began; the finish is the likely guess for Up next and Doing.
export function awaySays(away, board, events, now = new Date()) {
  if (!away) return null;
  // The history keeps minutes; a card moved in the run's first minute still counts.
  const from = Math.floor(away.started.getTime() / 60000) * 60000;
  const done = new Set(events.filter((e) => ['Needs your look', 'Done'].includes(e.lane) && at(e.at) >= from).map((e) => e.id)).size;
  const doing = lane(board, 'Doing').filter((c) => !isApproved(c)); // an approved card only waits for its merge
  const left = lane(board, 'Up next').length + doing.length;
  const parts = ['Away', doing.length ? `#${doing[0].id} in hand` : 'between cards', `${done} done`];
  const g = left ? batchGuess(events, left) : null;
  if (!left) parts.push('Up next is empty');
  else if (g) parts.push(`likely ${byWhen(now, g.likely)}`);
  return parts.join(' · ');
}

// The status report of a long run (#387): what the user would otherwise have to ask
// for. `soloagile usage` runs between cards, so it asks here: null until 30 minutes have
// passed since the run's start or its last report, then the report, once.
const REPORT_EVERY = 30 * 60000;
export function dueReport(repo, now = new Date()) {
  const away = readAway(repo);
  if (!away || now - (away.reported ?? away.started) < REPORT_EVERY) return null;
  const file = join(repo, 'pm', 'board.md');
  if (!existsSync(file)) return null;
  const board = parseBoard(readFileSync(file, 'utf8'));
  const events = readGuess(repo);
  const cards = (name) => board.columns.find((c) => c.name === name)?.cards ?? [];
  const names = (list) => list.map((c) => `#${c.id} ${c.title}`).join('; ');
  const from = Math.floor(away.started.getTime() / 60000) * 60000;
  const ready = [...new Set(events.filter((e) => ['Needs your look', 'Done'].includes(e.lane) && at(e.at) >= from).map((e) => `#${e.id}`))];
  const approved = cards('Doing').filter(isApproved);
  const count = (n, word) => n && `${n} ${word}${n === 1 ? '' : 's'}`;
  const waiting = [count(cards('Needs your decision').length, 'decision'), count(cards('Needs your look').filter((c) => !isLater(c, 'Needs your look', localDate(now))).length, 'look')].filter(Boolean);
  writeFileSync(awayPath(repo), `${JSON.stringify({ ...JSON.parse(readFileSync(awayPath(repo), 'utf8')), reported: now.toISOString() })}\n`);
  return [
    `Status at ${byWhen(now, 0)}, ${Math.round((now - away.started) / 60000)} min in:`,
    `- Now: ${names(cards('Doing').filter((c) => !isApproved(c))) || 'between cards'}`,
    ...(approved.length ? [`- Approved, to merge: ${names(approved)}`] : []),
    `- Next: ${names(cards('Up next').filter((c) => !heldBy(c, localDate(now))).slice(0, 1)) || 'nothing that can start'}`,
    `- Ready: ${ready.length ? `${ready.length} this run (${ready.join(', ')})` : 'none yet this run'}`,
    `- ${leftSays(events, board, now).replace("What's left:", 'Left:')}`,
    `- Waiting on the user: ${waiting.join(' and ') || 'nothing'}`,
  ].join('\n');
}
