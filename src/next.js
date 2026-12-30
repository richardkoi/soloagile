// soloagile next: the board in a few lines, and the one move to make next. The catchup skill
// loads this instead of the whole board (#171), which is most of what a pickup used to read.
import { HANDS, isLater, placeOf } from './board.js';

const cardsIn = (board, column) => board.columns.find((c) => c.name === column)?.cards ?? [];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const TOP = 5;

// A card's "not before" line as { date } or, with no date in it, { event } (such as "the next
// time the owner uses the laptop"). Null when the card has no such line.
function notBefore(card) {
  const line = card.details.find((d) => /^not before\b/i.test(d));
  if (!line) return null;
  const date = /^not before (\d{4}-\d{2}-\d{2})/i.exec(line)?.[1];
  return date ? { date } : { event: line.replace(/^not before:?\s*/i, '') };
}

// What holds an Up next card back: a date still to come, or an event. Null when it can start.
export function heldBy(card, today) {
  const held = notBefore(card);
  return held?.date && held.date <= today ? null : held;
}

// "2026-12-00" and "2026-02-30" look like days and aren't.
const realDay = (d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);

// Queued cards whose "not before" day has come (#385), the longest past first, for the home
// page: nothing else says so once the day is past. [{ id, title, date }]
export const overdue = (board, today) =>
  ['Up next', 'Ideas'].flatMap((column) => cardsIn(board, column))
    .map((c) => ({ id: c.id, title: c.title, date: notBefore(c)?.date }))
    .filter((c) => c.date && realDay(c.date) && c.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));

// Looks waiting on the user now: a look dated "from" a later day isn't waiting yet.
export const waitingLooks = (board, today) =>
  cardsIn(board, 'Needs your look').filter((c) => !isLater(c, 'Needs your look', today));

// Why a look that isLater can't happen yet: what holds it ("held: until the next match"), or
// else the day it is dated from. A held look's date is only when it went live.
export const laterWhy = (card) => card.details.find((d) => /^held:/i.test(d)) ?? `from ${card.date?.value}`;

// The Your hands jobs in groups (#383): the same place together, then by tool, each in the
// order it first appears, so one trip to the bench clears the bench. "bench" and "Bench" are
// one place. [{ place, tool, cards }]; tool is null when none is named.
export function handGroups(cards) {
  const places = new Map();
  for (const card of cards) {
    const { place, tool } = placeOf(card) ?? { place: 'No place named', tool: null };
    const at = place.toLowerCase();
    if (!places.has(at)) places.set(at, new Map());
    const tools = places.get(at);
    const by = (tool ?? '').toLowerCase();
    if (!tools.has(by)) tools.set(by, { place: [...tools.values()][0]?.place ?? place, tool, cards: [] });
    tools.get(by).cards.push(card);
  }
  return [...places.values()].flatMap((tools) => [...tools.values()]);
}

// The lane in one line, by number: "Bench · calipers #54 #55; Desk · USB cable #38".
export const handsLine = (cards) =>
  handGroups(cards).map((g) => [g.tool ? `${g.place} · ${g.tool}` : g.place, ...g.cards.map((c) => `#${c.id}`)].join(' ')).join('; ');

// "7 jobs for your hands": the count, as the home page and the session start say it.
export const handsCount = (n) => `${plural(n, 'job')} for your hands`;

export function nextText(board, { name, today }) {
  const decide = cardsIn(board, 'Needs your decision');
  const looks = waitingLooks(board, today);
  const doing = cardsIn(board, 'Doing');
  const next = cardsIn(board, 'Up next');
  const hands = cardsIn(board, HANDS);

  const out = [`${name} · ${plural(decide.length, 'decision')}, ${plural(looks.length, 'look')}, ${doing.length} doing, ${next.length} up next${hands.length ? `, ${hands.length} for your hands` : ''}`];
  if (decide.length || looks.length) {
    out.push('Waiting on you:', ...decide.map((c) => `- #${c.id} ${c.title} (decision)`), ...looks.map((c) => `- #${c.id} ${c.title} (look)`));
  }
  if (hands.length) out.push(`Your hands: ${handsLine(hands)}`);
  if (doing.length) out.push('Doing:', ...doing.map((c) => `- #${c.id} ${c.title}${c.stage ? ` (${c.stage})` : ''}`));
  if (next.length) {
    out.push(next.length > TOP ? `Up next (top ${TOP} of ${next.length}):` : 'Up next:');
    for (const c of next.slice(0, TOP)) {
      const held = heldBy(c, today);
      out.push(`- #${c.id} ${c.title}${held?.date ? ` (not before ${held.date})` : held ? ` (waits: ${held.event})` : ''}`);
    }
  }

  out.push(`Next move: ${nextMove(board, today)}`);
  return out.join('\n');
}

// The one move to make next, as a sentence: also what `soloagile board --json` gives as "next".
export function nextMove(board, today) {
  const decide = cardsIn(board, 'Needs your decision');
  const looks = waitingLooks(board, today);
  const doing = cardsIn(board, 'Doing');
  const next = cardsIn(board, 'Up next');
  const free = next.find((c) => !heldBy(c, today));
  const dates = next.map((c) => heldBy(c, today)?.date).filter(Boolean).sort();
  return decide.length
    ? `ask the user about #${decide[0].id} (/soloagile:needs)`
    : looks.length
      ? `get the user's look on #${looks[0].id} (/soloagile:needs)`
      : doing.length
        ? `carry on with #${doing[0].id}${doing[0].stage ? `, at ${doing[0].stage}` : ''}`
        : free
          ? `start #${free.id} ${free.title}`
          : next.length
            ? `nothing can start${dates.length ? ` until ${dates[0]}` : ' yet'}; plan more in pm/plan.md`
            : 'plan the next milestone in pm/plan.md';
}
