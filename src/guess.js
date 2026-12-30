// soloagile guess: a new card's build time as a range, learned from the project's own
// finished cards and kept apart from its points (M29, #208).
//
// Why a range from past times and not a per-card read: on weatherglider's history, points
// didn't predict time (correlation -0.01), and in #212's trial Claude's own read of 50 cards,
// shown similar finished cards and their times, did no better than the project's median
// (25 of 50 within half to double, against 28). The middle 60% of recent times, though,
// holds about 6 in 10 new cards, so the range is honest about how sure it is.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isApproved } from './board.js';
import { parseHistory } from './history.js';
import { MOVED_AFTER } from './reports.js';

// The range runs from the 20th to the 80th percentile of the last WINDOW finished cards.
// Cards over LONGEST minutes in Doing were left there (overnight, waiting), not built that
// long, so they are left out, as are cards moved through in under MOVED_AFTER minutes.
export const LOW = 0.2;
export const HIGH = 0.8;
export const WINDOW = 150;
export const LONGEST = 600;
// Fewer finished cards than this and there is no range yet: Claude guesses from the card.
export const FEWEST = 5;

const when = (at) => new Date(at.replace(' ', 'T')).getTime();

// Each built card in the order it first reached the user's look:
// [{ id, minutes, start, end }], start being when it first went into Doing. Time is
// counted as buildTimes counts it: only while in Doing, or a design waiting on the user.
export function builtCards(events) {
  const cards = new Map();
  for (const e of events) {
    const c = cards.get(e.id) ?? { id: e.id, since: null, worked: 0, start: null, end: null };
    cards.set(e.id, c);
    if (c.end !== null) continue;
    const working = e.lane === 'Doing' || (e.lane === 'Needs your decision' && e.stage === 'design');
    if (c.since !== null && !working) {
      c.worked += when(e.at) - c.since;
      c.since = null;
    } else if (working && c.since === null) {
      c.since = when(e.at);
      c.start ??= c.since;
    }
    if ((e.lane === 'Needs your look' || e.lane === 'Done') && c.start !== null) c.end = when(e.at);
  }
  return [...cards.values()]
    .filter((c) => c.end !== null)
    .map((c) => ({ id: c.id, minutes: Math.max(1, Math.round(c.worked / 60000)), start: c.start, end: c.end }))
    .sort((a, b) => a.end - b.end || a.id - b.id);
}

const counts = (c) => c.minutes >= MOVED_AFTER && c.minutes <= LONGEST;

function quantile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

// The range from a list of built cards, oldest first: { mid, low, high, count } or null.
export function rangeOf(cards, fewest = FEWEST) {
  const recent = cards.filter(counts).slice(-WINDOW);
  if (recent.length < fewest) return null;
  const times = recent.map((c) => c.minutes).sort((a, b) => a - b);
  return { mid: quantile(times, 0.5), low: quantile(times, LOW), high: quantile(times, HIGH), count: recent.length };
}

// The range a card added now gets.
export const guessRange = (events) => rangeOf(builtCards(events));

// A card that waits on a real run, such as an away day or a fleet run, takes far longer than
// the usual card (#290): weatherglider's took about 70 min against a usual 6. Its range comes
// from the finished cards that waited on one, those with a "not before", "report:" or
// "waits:" line in pm/finished-cards.md; 3 of them are enough. null when there are fewer.
export const RUN_LINE = /^\s+(not before\b|report:|waits:)/;
export function runRange(events, archiveMd) {
  const ids = new Set();
  let id = null;
  for (const line of String(archiveMd ?? '').split('\n')) {
    const card = line.match(/^- #(\d+)/);
    if (card) id = Number(card[1]);
    else if (id !== null && RUN_LINE.test(line)) ids.add(id);
  }
  return rangeOf(builtCards(events).filter((c) => ids.has(c.id)), 3);
}

// Replaying the history: each built card is guessed only from the cards that reached the
// look before it first went into Doing. Counts, as M29's done when says, the cards with
// MOVED_AFTER minutes to LONGEST in Doing that had a range: { inside, of }.
export function replayRanges(events) {
  const cards = builtCards(events);
  let inside = 0;
  let of = 0;
  for (const c of cards) {
    if (!counts(c)) continue;
    const r = rangeOf(cards.filter((p) => p.end < c.start));
    if (!r) continue;
    of++;
    if (c.minutes >= r.low && c.minutes <= r.high) inside++;
  }
  return { inside, of };
}

// What `soloagile guess` prints, and the session start's line about guesses.
export function guessSays(events) {
  const r = guessRange(events);
  if (!r) return "Time guesses: too few finished cards yet, so guess each new card's build time from the card itself, with --guess.";
  return `Time guesses: card add gives a new card ~${r.mid} min, likely ${r.low}-${r.high} min, from this project's last ${r.count} finished cards (6 in 10 land inside). Points are a card's size only, not its time. Give --guess only when you know the card is unusual.`;
}

export function readGuess(repo) {
  const file = join(resolve(repo), 'pm', 'history.md');
  return existsSync(file) ? parseHistory(readFileSync(file, 'utf8')) : [];
}

// ---- A batch's guess (#209) ------------------------------------------------------------
// Card times overlap when helpers build several at once, so a batch's time is not the sum
// of its cards' times (summed, they missed weatherglider's days 10 times in 15). Each built
// card gets a share of the busy time instead: every minute it was in Doing is split evenly
// between the cards in Doing at that minute. A day's shares add up to its busy time.

// Each built card's Doing spells: [{ id, spells: [[from, to]], minutes, start, end }].
function spellsOf(events) {
  const cards = new Map();
  for (const e of events) {
    const c = cards.get(e.id) ?? { id: e.id, since: null, spells: [], start: null, end: null };
    cards.set(e.id, c);
    if (c.end !== null) continue;
    const working = e.lane === 'Doing' || (e.lane === 'Needs your decision' && e.stage === 'design');
    if (c.since !== null && !working) {
      c.spells.push([c.since, when(e.at)]);
      c.since = null;
    } else if (working && c.since === null) {
      c.since = when(e.at);
      c.start ??= c.since;
    }
    if ((e.lane === 'Needs your look' || e.lane === 'Done') && c.start !== null) c.end = when(e.at);
  }
  return [...cards.values()]
    .filter((c) => c.end !== null && c.spells.length)
    .map((c) => ({ ...c, minutes: c.spells.reduce((s, [a, b]) => s + (b - a), 0) / 60000 }))
    .filter(counts);
}

// [{ id, share, together, start, end, day }], oldest first: share is the card's minutes of
// busy time; together is how many cards were in Doing with it, on average (1 = alone).
export function shares(events) {
  const cards = spellsOf(events);
  const cuts = [...new Set(cards.flatMap((c) => c.spells.flat()))].sort((a, b) => a - b);
  const share = new Map(cards.map((c) => [c.id, 0]));
  const crowd = new Map(cards.map((c) => [c.id, 0]));
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]];
    const on = cards.filter((c) => c.spells.some(([x, y]) => x <= a && y >= b));
    for (const c of on) {
      share.set(c.id, share.get(c.id) + (b - a) / 60000 / on.length);
      crowd.set(c.id, crowd.get(c.id) + ((b - a) / 60000) * on.length);
    }
  }
  const day = (t) => new Date(t).toDateString();
  return cards
    .map((c) => ({ id: c.id, share: share.get(c.id), together: crowd.get(c.id) / c.minutes, start: c.start, end: c.end, day: day(c.end) }))
    .sort((a, b) => a.end - b.end || a.id - b.id);
}

// A small seeded random number source, so the same history always gives the same guess.
function seeded(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The days to learn from: the last DAYS days with at least 3 built cards, each a list of
// its cards' shares. `helpers` keeps only days built alone (1) or several at once (2+).
const DAYS = 20;
function pastDays(list, helpers) {
  const days = new Map();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  let all = [...days.values()].filter((d) => d.length >= 3);
  if (helpers) {
    const alone = (d) => d.reduce((t, s) => t + s.together, 0) / d.length < 1.5;
    const picked = all.filter((d) => (helpers > 1 ? !alone(d) : alone(d)));
    if (picked.length >= 3) all = picked;
  }
  return all.slice(-DAYS).map((d) => d.map((s) => s.share));
}

// The guess for a batch of `n` cards: { likely, surely, days } in minutes of busy time, the
// 50th and 85th percentile of DRAWS made-up runs. Each made-up run picks one past day and
// draws the batch's cards from that day's shares, so a slow day stays slow throughout.
const DRAWS = 2000;
export function batchFrom(list, n, { helpers = 0 } = {}) {
  const days = pastDays(list, helpers);
  if (days.length < 3 || n < 1) return null;
  const random = seeded(n);
  const runs = [];
  for (let r = 0; r < DRAWS; r++) {
    const day = days[Math.floor(random() * days.length)];
    let sum = 0;
    for (let i = 0; i < n; i++) sum += day[Math.floor(random() * day.length)];
    runs.push(sum);
  }
  runs.sort((a, b) => a - b);
  return { likely: Math.round(quantile(runs, 0.5)), surely: Math.round(quantile(runs, 0.85)), days: days.length };
}

export const batchGuess = (events, n, options) => batchFrom(shares(events), n, options);

// Replaying the history: each day with at least 4 built cards is guessed as a batch from
// the days before it, and its busy time (its cards' shares added up) is compared with the
// guess. { held, of, under }: days whose time was within the 85% guess, of those guessed,
// and how many came in within the 50% guess.
export function replayBatches(events) {
  const list = shares(events);
  const days = new Map();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  let held = 0;
  let of = 0;
  let under = 0;
  for (const cards of days.values()) {
    if (cards.length < 4) continue;
    const first = Math.min(...cards.map((c) => c.start));
    const guess = batchFrom(list.filter((s) => s.end < first), cards.length);
    if (!guess) continue;
    const took = cards.reduce((t, c) => t + c.share, 0);
    of++;
    if (took <= guess.surely) held++;
    if (took <= guess.likely) under++;
  }
  return { held, of, under };
}

// "likely 3.5 h · surely 5 h", the way a batch's guess is said (#207, the user's pick a).
export const batchText = (g, { clock = null } = {}) => {
  const at = (m) => (clock ? ` (by ${byWhen(clock, m)})` : '');
  return `likely ${spoken(g.likely)}${at(g.likely)} · surely ${spoken(g.surely)}${at(g.surely)}`;
};
// The one way the page says a time (#229): minutes under 90, then hours in halves.
export const spoken = (m) => (m < 90 ? `${Math.max(1, Math.round(m))} min` : `${Math.round(m / 30) / 2} h`);
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
// "16:30" today; "Thu 16:30" on another day.
export function byWhen(from, minutes) {
  const end = new Date(from.getTime() + minutes * 60000);
  return end.toDateString() === from.toDateString() ? hhmm(end) : `${end.toLocaleDateString('en-GB', { weekday: 'short' })} ${hhmm(end)}`;
}

// A milestone's cards still to build: in Up next, Doing, or a design waiting on the user.
// An approved card waiting in Doing for its merge (#384) is built, so it counts nowhere below.
export function cardsLeft(board, id) {
  const lanes = ['Up next', 'Doing', 'Needs your decision'];
  return board.columns.filter((c) => lanes.includes(c.name)).flatMap((c) => c.cards).filter((c) => c.milestone === id && c.points !== null && !isApproved(c)).length;
}

// ---- What's left during a run (#210) ----------------------------------------------------
// Worked out again each time a card lands, and when a card in Doing runs past its range:
// the cards still to build are those in Up next and Doing.

// Doing cards that have been in Doing longer than the top of their range:
// [{ id, minutes, high }]. Minutes count every spell, the open one up to `now`.
export function overrunning(events, board, now = new Date()) {
  const doing = (board.columns.find((c) => c.name === 'Doing')?.cards ?? []).filter((c) => !isApproved(c));
  const out = [];
  for (const card of doing) {
    if (!card.range) continue;
    let since = null;
    let worked = 0;
    for (const e of events) {
      if (e.id !== card.id) continue;
      const working = e.lane === 'Doing' || (e.lane === 'Needs your decision' && e.stage === 'design');
      if (since !== null && !working) {
        worked += when(e.at) - since;
        since = null;
      } else if (working && since === null) since = when(e.at);
    }
    if (since !== null) worked += now.getTime() - since;
    const minutes = Math.round(worked / 60000);
    if (minutes > card.range[1]) out.push({ id: card.id, minutes, high: card.range[1] });
  }
  return out;
}

// When each Doing card should be done (#272, the user's pick: a clock time): its guess after
// the open spell in Doing began, less the minutes earlier spells already spent. Map id → Date;
// a card with no guess has none.
export function dueTimes(events, board) {
  const doing = (board.columns.find((c) => c.name === 'Doing')?.cards ?? []).filter((c) => !isApproved(c));
  const due = new Map();
  for (const card of doing) {
    if (card.guess == null) continue;
    let since = null;
    let worked = 0;
    for (const e of events) {
      if (e.id !== card.id) continue;
      const working = e.lane === 'Doing' || (e.lane === 'Needs your decision' && e.stage === 'design');
      if (since !== null && !working) {
        worked += when(e.at) - since;
        since = null;
      } else if (working && since === null) since = when(e.at);
    }
    if (since !== null) due.set(card.id, new Date(since + card.guess * 60000 - worked));
  }
  return due;
}

// "What's left: 2 in Up next and 1 in Doing · likely 40 min (by 17:20) · surely 1 h (by 17:40)".
export function leftSays(events, board, now = new Date()) {
  const count = (name) => (board.columns.find((c) => c.name === name)?.cards ?? []).filter((c) => c.points !== null && !isApproved(c)).length;
  const [next, doing] = [count('Up next'), count('Doing')];
  if (!next && !doing) return "What's left: nothing in Up next or Doing.";
  const parts = [next && `${next} in Up next`, doing && `${doing} in Doing`].filter(Boolean).join(' and ');
  const g = batchGuess(events, next + doing);
  return g ? `What's left: ${parts} · ${batchText(g, { clock: now })}` : `What's left: ${parts}; too few past days to guess from yet.`;
}

// Replaying the history: on each day with 4 or more built cards, after each card but the
// last lands, the cards still to come that day are guessed from the days before, and their
// busy time is compared with the guess. { held, of, under }, as replayBatches counts.
export function replayLeft(events) {
  const list = shares(events);
  const days = new Map();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  let held = 0;
  let of = 0;
  let under = 0;
  for (const cards of days.values()) {
    if (cards.length < 4) continue;
    const first = Math.min(...cards.map((c) => c.start));
    const past = list.filter((s) => s.end < first);
    for (let i = 1; i < cards.length; i++) {
      const rest = cards.slice(i);
      const guess = batchFrom(past, rest.length);
      if (!guess) continue;
      const took = rest.reduce((t, c) => t + c.share, 0);
      of++;
      if (took <= guess.surely) held++;
      if (took <= guess.likely) under++;
    }
  }
  return { held, of, under };
}

// ---- The rows behind the report (#211) --------------------------------------------------

// Each counted built card, oldest first, with what it would have been given and what it
// carried: { id, end, minutes, low, high, median, guess, range }. low/high are the range
// from the cards finished before it started (null with too few); guess and range are what
// its own card line carried, from the history (null when it had none).
export function cardRows(events) {
  const carried = new Map();
  for (const e of events) {
    const c = carried.get(e.id) ?? { guess: null, range: null };
    if (e.guess != null) Object.assign(c, { guess: e.guess, range: e.range ?? null });
    carried.set(e.id, c);
  }
  const cards = builtCards(events);
  return cards.filter(counts).map((c) => {
    const r = rangeOf(cards.filter((p) => p.end < c.start));
    return { id: c.id, end: c.end, minutes: c.minutes, low: r?.low ?? null, high: r?.high ?? null, median: r?.mid ?? null, ...carried.get(c.id) };
  });
}

// Each day with 4 or more built cards, guessed as a batch from the days before:
// { day: Date, cards, likely, surely, took }, oldest first; days with too little before are left out.
export function dayRows(events) {
  const list = shares(events);
  const days = new Map();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  const rows = [];
  for (const cards of days.values()) {
    if (cards.length < 4) continue;
    const first = Math.min(...cards.map((c) => c.start));
    const g = batchFrom(list.filter((s) => s.end < first), cards.length);
    if (g) rows.push({ day: new Date(cards[0].end), cards: cards.length, likely: g.likely, surely: g.surely, took: Math.round(cards.reduce((t, c) => t + c.share, 0)) });
  }
  return rows;
}
