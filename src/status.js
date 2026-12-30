// soloagile status (#386): where things stand in four lines, for the status skill: what is
// being built, what comes next, when the next build is ready and what is blocked. Made from
// the board, its history and the clock, so nobody reads the whole board to answer "eta".
import { HANDS, isApproved } from './board.js';
import { byWhen, spoken } from './guess.js';
import { heldBy, laterWhy, waitingLooks } from './next.js';
import { localDate } from './init.js';

const cardsIn = (board, column) => board.columns.find((c) => c.name === column)?.cards ?? [];
const SHOWN = 3;
const ids = (cards) => cards.slice(0, SHOWN).map((c) => `#${c.id}`).join(', ') + (cards.length > SHOWN ? ` and ${cards.length - SHOWN} more` : '');
const count = (cards, word, rest = '') => cards.length && `${cards.length} ${word}${cards.length === 1 ? '' : 's'}${rest} (${ids(cards)})`;

// Minutes a card has been built for: its time in Doing only. The page's own timers also count
// a design waiting on the user, which would call a card late the moment its build began.
// A card sent back from a look starts again from nothing.
function builtFor(events, id, now) {
  const at = (e) => new Date(e.at.replace(' ', 'T')).getTime();
  const all = events.filter((e) => e.id === id);
  const own = all.slice(all.findLastIndex((e) => e.lane === 'Needs your look' || e.lane === 'Done') + 1);
  const spells = own.map((e, i) => (e.lane === 'Doing' ? (own[i + 1] ? at(own[i + 1]) : now.getTime()) - at(e) : 0));
  return spells.reduce((sum, ms) => sum + ms, 0) / 60000;
}

// When the next build is ready: the Doing card due soonest, else the next card if it began now.
function readyLine(events, doing, next, now) {
  const timed = doing.filter((c) => c.guess != null)
    .map((c) => ({ ...c, spent: builtFor(events, c.id, now), top: c.range?.[1] ?? c.guess }))
    .sort((a, b) => a.guess - a.spent - (b.guess - b.spent));
  const late = timed.filter((c) => c.spent > c.top).map((c) => `#${c.id} is late: ${spoken(c.spent)} so far, and cards here usually take up to ${spoken(c.top)}`);
  const first = timed.find((c) => c.spent <= c.top);
  if (first) {
    const { id, guess, spent, top } = first;
    return [`#${id} ${spent < guess ? `about ${byWhen(now, guess - spent)}` : 'any minute now'}${top > guess ? `, likely by ${byWhen(now, top - spent)}` : ''}`, ...late].join('; ');
  }
  if (late.length) return late.join('; ');
  if (doing.length) return `no guess for #${doing[0].id}`;
  if (!next) return 'nothing is being built';
  return next.guess == null ? `no guess for #${next.id}` : `#${next.id} about ${byWhen(now, next.guess)} if it starts now`;
}

export function statusText(board, events, now = new Date()) {
  const today = localDate(now);
  const doing = cardsIn(board, 'Doing').filter((c) => !isApproved(c));
  const merging = cardsIn(board, 'Doing').filter(isApproved);
  const queue = cardsIn(board, 'Up next');
  const next = queue.find((c) => !heldBy(c, today));
  const held = queue.filter((c) => heldBy(c, today));
  const later = cardsIn(board, 'Needs your look').filter((c) => !waitingLooks(board, today).includes(c));
  const onUser = [
    count(cardsIn(board, 'Needs your decision'), 'decision'),
    count(waitingLooks(board, today), 'look'),
    count(cardsIn(board, HANDS), 'job', ' for your hands'),
  ].filter(Boolean);
  const waits = [
    ...held.map((c) => [c, heldBy(c, today)]).map(([c, h]) => `#${c.id} (${h.date ? `not before ${h.date}` : h.event})`),
    ...later.map((c) => `#${c.id} (${laterWhy(c)})`),
  ];
  const blocked = [
    onUser.length && `on you: ${onUser.join(', ')}`,
    waits.length && `waiting for its time: ${waits.slice(0, SHOWN).join(', ')}${waits.length > SHOWN ? ` and ${waits.length - SHOWN} more` : ''}`,
  ].filter(Boolean);
  const titled = (c) => `#${c.id} ${c.title}`;
  return [
    `Now: ${doing.map((c) => `${titled(c)}${c.stage ? ` (${c.stage})` : ''}`).join('; ') || 'nothing is being built'}${merging.length ? `; ${ids(merging)} approved, waiting to merge` : ''}`,
    `Next: ${next ? titled(next) : 'nothing that can start'}`,
    `Next build ready: ${readyLine(events, doing, next, now)}`,
    `Blocked: ${blocked.join('; ') || 'nothing'}`,
  ].join('\n');
}
