// Turns a project's pm/*.md text into the finished page HTML (no file I/O here,
// so tests can render without touching disk).
import { gzipSync } from 'node:zlib';
import { learningReport } from './learning.js';
import { batchFrom, batchText, byWhen, cardsLeft, dueTimes, shares, spoken } from './guess.js';
import { Marked, marked } from '../vendor/marked.esm.js';
import { archivedDetails, doneCutoff } from './archive.js';
import { COLUMNS, HANDS, SCALE, SHORT_LINE, STAGES, isDesign, isLater, msClass, parseBoard, parsePlan, stageOf } from './board.js';
import { icon } from './icons.js';
import { handGroups } from './next.js';
import { parseHistory } from './history.js';
import { awaySays } from './away.js';
import { renderSettings } from './habits.js';
import { buildTimes, renderReports } from './reports.js';
import { VERSION } from './version.js';

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// The page shows a project's own Markdown, and a cloned repo's pm/ folder is someone
// else's writing. So raw HTML shows as text, never as tags that run or load something, and
// a link with a scheme goes only to a web, mail or file address; a javascript: one is plain text.
// soloagile's own files, such as template/flow.md, are trusted and go through `marked` as
// written (trustedBlock).
const LINK_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const projectMd = new Marked({
  renderer: {
    html: ({ text }) => esc(text),
    link(token) {
      return LINK_SCHEME.test(token.href) && !/^(https?|mailto|file):/i.test(token.href) ? this.parser.parseInline(token.tokens) : false;
    },
  },
});
export const inline = (s) => projectMd.parseInline(s);
// Each file opens with its own "# Heading"; the tab already names it.
const stripTitle = (s) => s.replace(/^# .*\n+/, '');
// Web links open in a new tab so the page stays put behind them.
const newTab = (html) => html.replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener" href="$1');
export const block = (s) => newTab(projectMd.parse(stripTitle(s)));
export const trustedBlock = (s) => newTab(marked.parse(stripTitle(s)));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-09-30" -> "30 Sep"; with a label, "built" -> "Built 30 Sep".
export function shortDate(date) {
  if (!date) return '';
  const [, m, d] = date.value.split('-').map(Number);
  const day = `${d} ${MONTHS[m - 1]}`;
  return date.label ? `${date.label[0].toUpperCase()}${date.label.slice(1)} ${day}` : day;
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const stamp = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---------- board ----------

// Lanes follow the My Board pattern: five in a row, one coloured rail. They
// regroup board.md's six columns; decisions and looks share "Waiting on you".
// This is the order a phone stacks them in. In one row, the CSS puts Done before Ideas,
// so Ideas, the least urgent, is at the far edge (#228, template/head.html).
const LANES = [
  { name: 'Waiting on you', hint: 'your look or answer', empty: 'Nothing waiting on you', key: 'waiting', icon: 'bell-ring', from: ['Needs your decision', 'Needs your look'] },
  { name: 'Doing', hint: 'Claude is on it', empty: "Claude isn't building anything", key: 'doing', icon: 'hammer', from: ['Doing'] },
  { name: 'Up next', hint: 'queued', empty: 'Nothing queued', key: 'up-next', icon: 'list-todo', from: ['Up next'] },
  { name: 'Ideas', hint: 'not planned yet', empty: 'No ideas yet', key: 'ideas', icon: 'lightbulb', from: ['Ideas'] },
  { name: 'Done', hint: 'last 48 hours', empty: 'Nothing finished in the last 48 hours', key: 'done', icon: 'circle-check', from: ['Done'] },
];
// Jobs only the user can do (#383) go right after Waiting on you, on a board that has any.
const HANDS_LANE = { name: 'Your hands', hint: 'jobs only you can do', key: 'hands', icon: 'hand', from: [HANDS] };
export const KIND = {
  'Needs your decision': { label: 'Decide', pill: 'st-hold', icon: 'circle-help' },
  'Needs your look': { label: 'Look', pill: 'st-look', icon: 'eye' },
  [HANDS]: { label: 'Hands', pill: 'st-hands', icon: 'hand' },
};
// A design waiting for the user's yes sits with the decisions, under its own name.
const DESIGN = { label: 'Design', pill: 'st-hold', icon: 'pencil-ruler', tone: 'decide' };
// The pill a card that needs the user wears: Decide, Design, Look or Hands.
export const kindOf = (card, column) => (isDesign(card, column) ? DESIGN : KIND[column]);
// A look that can't happen yet (isLater): shown last in Waiting on you, dimmed and uncounted.
const LATER = { label: 'Later', pill: 'st-quiet', icon: 'clock' };
const kindPill = (k) => `<span class="st ${k.pill}">${icon(k.icon)}${k.label}</span>`;
// A milestone's name, in its own colour wherever the page names it: as a tag, or as plain text.
const withMs = (cls, id) => [cls, msClass(id)].filter(Boolean).join(' ');
// With a short name from the plan ("M9 Public plugin"), the chip says what the milestone is.
const shortName = (short) => (short ? `<span class="ms-short">${esc(short)}</span>` : '');
// A long name may be cut short on a card's face, so the whole of it is also its hover tip.
const milestoneTag = (id, short) => `<span class="${withMs('tag tag-proj', id)}"${short ? ` title="${esc(id)} ${esc(short)}"` : ''}>${icon('flag')}${esc(id)}${shortName(short)}</span>`;
export const milestoneInk = (id) => `<b class="${withMs('ms-ink', id)}">${esc(id)}</b>`;
// The size chip sits at the right of the card's foot: the story points, and the guessed
// build time after a rule when the card has one. The pts-<n> class colours the chip, from
// green at 1 to red at 13.
// Once built, the chip says what the card took instead, with the guess on hover (#229).
// Times read one way across the page: spoken (src/guess.js).
const sizeTag = (n, guess, took = null) => {
  const time = took != null ? `<span class="guess" title="Guessed ${spoken(guess)}">took ${spoken(took)}</span>`
    : guess != null ? `<span class="guess" title="Guessed build time">~${spoken(guess)}</span>` : '';
  return `<span class="tag pts pts-${n}">${n} ${n === 1 ? 'pt' : 'pts'}${time}</span>`;
};

// The wheel: six blocks, filled up to the card's stage, with the stage's name beside them.
function stageBar(stage, name = `${stage[0].toUpperCase()}${stage.slice(1)}`) {
  const at = STAGES.indexOf(stage) + 1;
  const blocks = STAGES.map((_, i) => (i < at ? '<i class="on"></i>' : '<i></i>')).join('');
  return `<p class="stage" title="Stage ${at} of ${STAGES.length}"><span class="stage-bar" aria-hidden="true">${blocks}</span>${name}</p>`;
}

// A decision card's options are the detail lines that start "a) ", "b) " and so on.
const OPTION = /^[a-z]\) /;
// The card's face carries one brief line: the first detail line that isn't an option,
// or else a count of the options. Every line is in the card's modal. A line the board
// already shows another way is passed over: a job's place is its group's heading, and an
// approval is a chip.
const APPROVED = /^approved \d{4}-\d{2}-\d{2}:/;
const shown = (d, column) => (column === HANDS && /^place:/i.test(d)) || (column === 'Doing' && APPROVED.test(d));
function summaryOf(all, column) {
  const details = all.filter((d) => !shown(d, column));
  if (!details.length) return '';
  const line = details.find((d) => !OPTION.test(d));
  if (line) return inline(line);
  return details.length === 1 ? '1 option' : `${details.length} options`;
}

// A Doing card the user has approved, which only waits to be merged.
const isApproved = (card, column) => column === 'Doing' && card.details.some((d) => APPROVED.test(d));
const APPROVED_CHIP = `<p class="card-approved"><span class="tag st-go">${icon('check')}Approved, to merge</span></p>`;

// An option's picture, taken by `soloagile design`, goes under that option in the card's modal.
// It is a link to itself: a click opens it full size in a new tab (template/refresh.html).
// A "chosen <date>: b) …" line, left by `soloagile card choose`, keeps option b's picture,
// so the card shows what was picked until the user's yes on its look (#106).
const CHOSEN = /^chosen [\d-]+: ([a-z])\) /;
const letterOf = (line) => (OPTION.test(line) ? line[0] : line.match(CHOSEN)?.[1]);
const pictureOf = (card, line, pictures) => { const l = letterOf(line); return l && pictures[`${card.id}-${l}`]; };
function optionPicture(card, line, pictures) {
  const pic = pictureOf(card, line, pictures);
  return pic ? `<a class="pic-open" href="${pic.src}" target="_blank" title="Open full size in a new tab"><img class="option-pic" src="${pic.src}" width="${pic.width}" height="${pic.height}" alt="Option ${letterOf(line)}, as a picture" loading="lazy"></a>` : '';
}

// A photo icon in the card's top row, with how many pictures are inside, so the user knows
// to open it.
function picturesTag(card, pictures) {
  const n = card.details.filter((d) => pictureOf(card, d, pictures)).length + (pictures[`card-${card.id}`]?.count ?? 0);
  return n ? `<span class="tag tag-pics" title="${n} ${n === 1 ? 'picture' : 'pictures'} inside">${icon('image')}${n}</span>` : '';
}

// A card with its own page of pictures (soloagile pictures) links it, in a new tab.
function picturePage(card, pictures) {
  const page = pictures[`card-${card.id}`];
  const run = pictures[`run-${card.id}`] ? `<a class="pic-page" href="docs/run-${card.id}.html" target="_blank">${icon('file-text')}Fleet run</a>` : '';
  return (page ? `<a class="pic-page" href="designs/card-${card.id}/index.html" target="_blank">${icon('image')}Open its picture page (${page.count})</a>` : '') + run;
}

// How long a card has waited on the user, as a note after its date: "waiting 6 days". It
// counts from the card's own date (`live`, `asked`, or a `from` day that has come), so a
// card with no date has none. The page's script counts again when the page is opened
// (template/refresh.html), because a quiet project's page may be days old.
export const daysBetween = (from, to) => Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / 86400000);
export function ageNote(card, column, today) {
  if (!KIND[column] || !card.date || isLater(card, column, today)) return '';
  const days = daysBetween(card.date.value, today);
  if (days < 0) return '';
  return `<span class="age" data-since="${card.date.value}">${days ? `waiting ${days} day${days === 1 ? '' : 's'}` : 'since today'}</span>`;
}

// A detail line in a card's pop-up (#225). A short label before ": " ("done when", "tested",
// "found by #1489, notes 14 and 48") is set in bold, so the lines are told apart at a glance.
// An options line ("options: a) … b) … c) …") lists each option on a line of its own. An
// option line ("a) Yes: …"), a link, or a "label" with a full stop in it is left as written.
const LABEL = /^([^:.]{1,40}?):\s+([^]*)$/;
const SPLIT_OPTIONS = /\s+(?=[b-z]\) )/;
function detailLine(d) {
  const m = d.match(LABEL);
  if (!m || OPTION.test(d) || /^\/\//.test(m[2]) || /https?$/i.test(m[1])) return inline(d);
  const label = `<b class="detail-label">${inline(m[1])}:</b>`;
  const parts = m[2].split(SPLIT_OPTIONS);
  if (/options$/i.test(m[1]) && OPTION.test(m[2]) && parts.length > 1) {
    return `${label}<ul class="detail-options">${parts.map((o) => `<li>${inline(o)}</li>`).join('')}</ul>`;
  }
  return `${label} ${inline(m[2])}`;
}

// laneKey picks the card's colour; decisions and looks get their own within Waiting on you.
// A card with detail lines opens them in a modal: its title becomes a button that the CSS
// stretches over the whole card. The modal is a <dialog> (modalId is its id) that the button
// opens with command="show-modal": the page behind goes inert, so Tab stays inside, and
// closedby="any" closes it on Esc or a tap outside, with focus back on the card (#259).
// No script is needed.
// shorts: each milestone's short name, by id (parsePlan).
function renderCard(c, column, laneKey, modalId, later, pictures, today, shorts) {
  // Ideas and Up next are all at Plan, so their bar would say nothing; it shows from Doing on (#222).
  const stage = stageOf(c, column);
  const wheel = stage && stage !== 'plan' ? stageBar(stage) : '';
  const kind = later ? LATER : kindOf(c, column);
  const tone = kind ? (kind.tone ?? kind.label.toLowerCase()) : laneKey;
  // The head: what kind of wait, whose milestone, and the number at the right. The photo
  // icon is on the card's face only: in the modal the pictures are in view.
  const topWith = (pics) => [
    kind ? kindPill(kind) : '',
    c.milestone ? milestoneTag(c.milestone, shorts[c.milestone]) : '',
    pics,
    c.id !== null ? `<span class="card-id">#${c.id}</span>` : '',
  ].join('');
  const top = topWith('');
  const title = inline(c.title);
  let meta = c.date ? `<p class="card-meta">${icon('calendar')}${esc(shortDate(c.date))}${ageNote(c, column, today)}</p>` : '';
  // The foot: how far along on the left, how big on the right. A card with no stage, such
  // as a Done card, puts its date there instead, so the chip doesn't take a row alone.
  // A built card's chip says what it took (#223, #229); the pop-up says the guess beside it.
  const built = c.guess != null && c.took != null;
  const size = c.points !== null ? sizeTag(c.points, c.guess, built ? c.took : null) : '';
  const left = wheel || (size ? meta : '');
  let foot = left || size ? `<div class="card-foot">${left}${size}</div>` : '';
  if (left === meta) meta = '';
  // Once built, a guessed card says how close the guess came, under its foot.
  const tookLine = built ? `<p class="card-took">guessed ${spoken(c.guess)}, took ${spoken(c.took)}</p>` : '';
  // The range a guess came with (#208) shows in the pop-up only; the chip keeps the middle (#207, the user's pick b).
  const rangeLine = c.range ? `<p class="card-range">usually ${spoken(c.range[0])} to ${spoken(c.range[1])} for a card like this</p>` : '';
  // data-ms and data-later are for the milestone filter, data-id for the search box (template/refresh.html).
  const li = `<li class="card-x card-${tone}" data-ms="${esc(c.milestone ?? '')}"${c.id !== null ? ` data-id="${c.id}"` : ''}${later ? ' data-later' : ''}>`;
  // When a Doing card should be done (#272): the build writes it, the page's script says it
  // again in the reader's time and how far over once past (template/refresh.html).
  const due = c.due ? `<p class="card-due" data-due="${c.due.toISOString()}">${icon('clock')}by ${byWhen(c.due, 0)}</p>` : '';
  foot += due;
  if (!c.details.length) {
    return `${li}<div class="card-top">${top}</div><h3 class="card-title">${title}</h3>${meta}${foot}${picturePage(c, pictures)}</li>`;
  }
  const approved = isApproved(c, column) ? APPROVED_CHIP : '';
  const note = summaryOf(c.details, column);
  const open = `<button class="card-open" type="button" commandfor="${modalId}" command="show-modal">${title}</button>`;
  const close = `<button class="modal-close" type="button" commandfor="${modalId}" command="close" aria-label="Close">${icon('x')}</button>`;
  const lines = c.details.map((d) => `<li>${newTab(detailLine(d))}${optionPicture(c, d, pictures)}</li>`).join('');
  const modal = `<dialog class="card-modal" id="${modalId}" closedby="any" aria-labelledby="${modalId}-h"><div class="card-top">${top}${close}</div><h2 class="modal-title" id="${modalId}-h">${title}</h2>${approved}${meta}${foot}${rangeLine}${tookLine}${picturePage(c, pictures)}<ul class="modal-body">${lines}</ul></dialog>`;
  return `${li}<div class="card-top">${topWith(picturesTag(c, pictures))}</div><h3 class="card-title">${open}</h3>${note ? `<p class="card-note">${note}</p>` : ''}${approved}${meta}${foot}${modal}</li>`;
}

// Lanes that fold, and the way their arrow points: towards the board's right side, where
// both sit five in a row (#228).
const FOLDS = { ideas: 'chevron-right', done: 'chevron-right' };
// Your hands is in groups (#383): a small heading, "Bench · calipers" and its count, over the
// jobs done at that place with that tool. The page's script hides a heading whose cards are
// all hidden (template/refresh.html).
function handHeadings(cards) {
  const heads = new Map(); // each group's first card -> its heading
  for (const g of handGroups(cards.map((c) => c.card))) {
    heads.set(g.cards[0], `<li class="hand-group"><h3><b>${esc(g.place)}</b> · ${esc(g.tool ?? 'no tool')}</h3><span>${g.cards.length}</span></li>\n`);
  }
  return heads;
}
// batchOf: n -> a batch's guess for n cards (src/guess.js), or null; Up next shows it (#209).
function renderLane(lane, cards, pictures, today, shorts, batchOf = () => null) {
  const heads = lane.key === 'hands' ? handHeadings(cards) : new Map();
  const body = cards.length
    ? `<ul class="lane-body">${cards.map(({ card, column, later }, i) => (heads.get(card) ?? '') + renderCard(card, column, lane.key, `card-${lane.key}-${i}`, later, pictures, today, shorts)).join('\n')}</ul>`
    : `<p class="lane-empty">${esc(lane.empty ?? 'No cards')}</p>`; // in words, not a dash (#226)
  // The lane's count and its total points (#133) leave out looks that can't happen yet.
  const shown = cards.filter((c) => !c.later);
  const points = shown.reduce((sum, { card }) => sum + (card.points ?? 0), 0);
  // Ideas and Done can fold to a thin strip (#134); template/refresh.html remembers it.
  const guess = lane.key === 'up-next' && shown.length ? batchOf(shown.length) : null;
  // The page's script adds when it would end, "(by 16:30)", from the time it is opened.
  // Two lines, likely over surely, so it fits the heading's second row (#224).
  const batch = guess ? `<span class="lane-batch" data-likely="${guess.likely}" data-surely="${guess.surely}">${batchText(guess).split(' · ').map((t) => `<span>${esc(t)}</span>`).join('')}</span>` : '';
  // Every heading is two rows (#224): the name and count, then a hint (on Up next, its batch
  // guess) and the points. The CSS gives the second row the same height in every lane.
  // Doing's head: when the last of its cards should be done (#272).
  const dues = lane.key === 'doing' ? shown.map(({ card }) => card.due).filter(Boolean) : [];
  const last = dues.length ? new Date(Math.max(...dues.map((d) => d.getTime()))) : null;
  const lastDue = last ? `<span class="lane-hint lane-due" data-due="${last.toISOString()}">last by ${byWhen(last, 0)}</span>` : '';
  const hint = batch || lastDue || (lane.hint ? `<span class="lane-hint">${esc(lane.hint)}</span>` : '');
  // The points total sits at the hint row's right end: on the first row it pushed a long
  // name like "Waiting on you" out of a 1400px window's lane.
  const total = points ? `<span class="lane-points">${points} ${points === 1 ? 'pt' : 'pts'}</span>` : '';
  const sub = `<div class="lane-sub"><div class="lane-hints">${hint}</div>${total}</div>`;
  const fold = FOLDS[lane.key] ? `<button type="button" class="lane-fold" aria-expanded="true" aria-label="${esc(lane.name)}" title="Fold or unfold">${icon(FOLDS[lane.key])}</button>` : '';
  // The lane's name is its h2 and each card's title an h3, so a screen reader can jump
  // between them; the <section> has no name, so it is not one of five region landmarks (#261).
  return `<section class="lane lane-${lane.key}">
<div class="lane-head"><div class="lane-title"><span class="lane-icon">${icon(lane.icon)}</span><h2 class="lane-name">${esc(lane.name)}</h2><span class="lane-count">${shown.length}</span>${fold}</div>${sub}</div>
${body}
</section>`;
}

// Done shows the last 48 hours (doneCutoff, src/archive.js). Older cards are hidden here
// until `soloagile archive` takes them off board.md; a card with no date always shows.
function recentlyDone(builtAt) {
  const cutoff = doneCutoff(ymd(builtAt));
  return ({ card, column }) => column !== 'Done' || !card.date || card.date.value >= cutoff;
}

// The search box above the lanes (#132): words light the cards that match and dim the rest;
// a card's number and Enter opens it. The finding is done by template/refresh.html.
const FIND_BOX = '<div class="card-find"><input type="search" placeholder="Find a card: words, or #12 and Enter" aria-label="Find a card" autocomplete="off"><span class="card-find-note" aria-live="polite"></span></div>';

// The milestone menu beside the search box (#217): All, then each milestone that has an open
// card on the board, in plan order. A milestone whose cards are all Done leaves it at once,
// though its cards stay under Done for their 48 hours (#183). Picking one shows only that
// milestone's cards; the page's script does it and remembers the pick (template/refresh.html).
// One milestone or none needs no menu.
function renderFilter(cards, shorts) {
  const present = new Set(cards.filter(({ column }) => column !== 'Done').map(({ card }) => card.milestone).filter(Boolean));
  const order = [...Object.keys(shorts), ...[...present].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))];
  const ids = [...new Set(order)].filter((id) => present.has(id));
  if (ids.length < 2) return '';
  const option = (id) => `<option value="${esc(id)}">${esc(id)}${shorts[id] ? ` ${esc(shorts[id])}` : ''}</option>`;
  return `<label class="ms-filter"><span class="ms-filter-label">Milestone</span><select aria-label="Show one milestone's cards"><option value="">All</option>${ids.map(option).join('')}</select></label>`;
}

// A Done card is one line on the board. Its detail lines are in the archive, so it still
// opens in full. `finished` is that archive's text.
// took: card number -> minutes it spent being built, from the history (buildTimes).
// due: card number -> when a Doing card should be done (dueTimes, #272).
function renderBoard(board, builtAt, pictures, finished = '', shorts = {}, took = new Map(), batchOf = () => null, due = new Map()) {
  const today = ymd(builtAt);
  const kept = finished ? archivedDetails(finished) : new Map();
  const full = (card, column) => (column === 'Done' && !card.details.length && kept.has(card.id) ? { ...card, details: kept.get(card.id) } : card);
  const inFull = (card, column) => ({ ...full(card, column), took: took.get(card.id) ?? null, due: column === 'Doing' && !isApproved(card, column) ? due.get(card.id) ?? null : null }); // an approved card is built: no "over by"
  const cardsOf = (names) =>
    names
      .flatMap((column) => (board.columns.find((c) => c.name === column)?.cards ?? []).map((card) => ({ card: inFull(card, column), column, later: isLater(card, column, today) })))
      .filter(recentlyDone(builtAt))
      .sort((a, b) => a.later - b.later); // looks for later go last; the sort keeps every other order
  // Columns with unexpected names (already reported as problems) still show, as extra lanes.
  const extra = board.columns
    .filter((c) => c.name !== HANDS && !COLUMNS.includes(c.name))
    .map((c) => ({ name: c.name, hint: '', key: slug(c.name), icon: 'circle', from: [c.name] }));
  // The user's jobs in the order their groups show, so the headings and Show all agree.
  const jobs = cardsOf([HANDS]);
  const inGroups = handGroups(jobs.map((j) => j.card)).flatMap((g) => g.cards.map((card) => jobs.find((j) => j.card === card)));
  const cardsFor = (lane) => (lane === HANDS_LANE ? inGroups : cardsOf(lane.from));
  const lanes = [LANES[0], ...(jobs.length ? [HANDS_LANE] : []), ...LANES.slice(1), ...extra];
  return {
    html: lanes.map((lane) => renderLane(lane, cardsFor(lane), pictures, today, shorts, batchOf)).join('\n'),
    filter: `<div class="board-tools">${FIND_BOX}${renderFilter(lanes.flatMap(cardsFor), shorts)}</div>`,
    waiting: cardsOf(LANES[0].from).filter((c) => !c.later).length,
  };
}

const swatches = ['decide', 'look', 'hands', 'doing', 'up-next', 'ideas', 'done'].map((t) => `<i class="card-${t}"></i>`).join('');
const pointSwatches = SCALE.map((n) => `<i class="pts pts-${n}"></i>`).join('');
const KEY = `<section class="key" aria-labelledby="key-h">
<h2 class="key-h" id="key-h">Key</h2>
<div class="key-cols">
<div class="key-row"><span>${kindPill(KIND['Needs your decision'])}</span><span class="key-name">Decision</span><span class="key-def">Needs your answer. Click the card for the options.</span></div>
<div class="key-row"><span>${kindPill(DESIGN)}</span><span class="key-name">Design</span><span class="key-def">An approach to approve before Claude builds it.</span></div>
<div class="key-row"><span>${kindPill(KIND['Needs your look'])}</span><span class="key-name">Look</span><span class="key-def">Live. Needs you to check it.</span></div>
<div class="key-row"><span>${kindPill(KIND[HANDS])}</span><span class="key-name">Hands</span><span class="key-def">A job only you can do, such as measuring or plugging in. Grouped by place and tool; not counted as waiting.</span></div>
<div class="key-row"><span>${kindPill(LATER)}</span><span class="key-name">Later</span><span class="key-def">A look that can't happen yet: before its date, or held by something. Not counted as waiting.</span></div>
<div class="key-row"><span class="key-hues" aria-hidden="true">${swatches}</span><span class="key-name">Card colour</span><span class="key-def">Shows the lane: amber decide, pink look, teal your hands, orange doing, blue up next, purple ideas, green done.</span></div>
<div class="key-row"><span>${milestoneTag('M1')}</span><span class="key-name">Milestone</span><span class="key-def">The plan milestone the card belongs to.</span></div>
<div class="key-row"><span><span class="tag tag-pics">${icon('image')}2</span></span><span class="key-name">Pictures</span><span class="key-def">Pictures inside. Click one to see it full size.</span></div>
<div class="key-row"><span class="key-hues" aria-hidden="true">${pointSwatches}</span><span class="key-name">Points</span><span class="key-def">Claude's quick guess at the card's size, from green (1, tiny) to red (13, too big).</span></div>
<div class="key-row"><span>${stageBar('develop', '')}</span><span class="key-name">Stage</span><span class="key-def">How far round the wheel: Plan, Design, Develop, Test, Release, Feedback. Shown once a card is under way; Ideas and Up next are all at Plan.</span></div>
<div class="key-row"><span class="card-id">#7</span><span class="key-name">Card number</span><span class="key-def">Answer with it, e.g. "#7 yes".</span></div>
<div class="key-row"><span class="card-id">&hellip;</span><span class="key-name">Short line</span><span class="key-def">Click the card for its full description.</span></div>
</div>
</section>`;

// ---------- header ----------

const TABS = [
  ['board', 'Board', 'square-kanban'],
  ['plan', 'Plan', 'map'],
  ['reports', 'Reports', 'chart-line'],
  ['releases', 'Releases', 'rocket'],
  ['docs', 'Docs', 'book-open'],
  ['links', 'Links', 'link'],
  ['settings', 'Settings', 'sliders-horizontal'],
];

// The badge's words sit in a visually-hidden span: a plain <span> can't be named with
// aria-label (#264).
function renderNav(waiting) {
  const badge = waiting ? `<span class="badge">${waiting}<span class="visually-hidden"> waiting on you</span></span>` : '';
  return TABS.map(([id, label, ic]) => `<a href="#${id}">${icon(ic)}${label}${id === 'board' ? badge : ''}</a>`).join('');
}

const STATUS = {
  done: { tone: 'st-go', icon: 'check', label: 'Done' },
  'in progress': { tone: 'st-open', icon: 'circle-dot', label: 'In progress' },
  'not started': { tone: 'st-quiet', icon: 'circle', label: 'Not started' },
};
// The milestone in hand is the one whose cards are moving: Doing decides it, then the
// cards waiting on the user, then Up next. Within those, the milestone with the most cards
// wins, and a tie goes to the later one in the plan. A finished milestone is never in
// hand. With no such card it is the plan's first open milestone.
const IN_HAND = [['Doing'], ['Needs your look', 'Needs your decision', HANDS], ['Up next']];
export function currentMilestone(plan, board) {
  const open = plan.milestones.filter((m) => m.status !== 'done');
  for (const lanes of IN_HAND) {
    const cards = (board?.columns ?? []).filter((c) => lanes.includes(c.name)).flatMap((c) => c.cards);
    const count = (m) => cards.filter((c) => c.milestone === m.id).length;
    const most = open.reduce((best, m) => (count(m) && count(m) >= (best ? count(best) : 0) ? m : best), null);
    if (most) return most;
  }
  return open.find((m) => m.status === 'in progress') ?? open.find((m) => m.status === 'not started');
}

// The header's line under the name: the milestone whose cards are moving (#217 took the
// row of milestone chips away; the board's menu and the Plan tab list them).
function renderMilestones(plan, board) {
  const current = currentMilestone(plan, board);
  return current
    ? `Working on ${milestoneInk(current.id)} ${inline(current.title)}`
    : plan.milestones.length
      ? 'Every milestone is done'
      : '';
}

// ---------- prose tabs ----------

// Puts an icon before any <h2> whose text is in `map` (heading text -> icon name).
function iconHeadings(html, map) {
  return html.replace(/<h2>(.*?)<\/h2>/g, (whole, text) => {
    const name = map[text.replace(/&#39;/g, "'")];
    return name ? `<h2 class="h-icon">${icon(name)}${text}</h2>` : whole;
  });
}

// "## 2026-09-30 · M0 finished · a85e8c3" -> icon, title, date chip, commit chip.
function datedHeadings(html, iconName) {
  return html.replace(/<h2>(\d{4}-\d{2}-\d{2}) · (.*?)<\/h2>/g, (_, date, rest) => {
    const parts = rest.split(' · ');
    const sha = /^[0-9a-f]{7,40}$/.test(parts.at(-1)) && parts.length > 1 ? parts.pop() : null;
    return `<h2 class="dated">${icon(iconName)}<span class="dated-title">${parts.join(' · ')}</span><span class="tag tag-proj">${icon('calendar')}${shortDate({ label: null, value: date })}</span>${sha ? `<code class="sha">${icon('git-commit-horizontal')}${sha}</code>` : ''}</h2>`;
  });
}

function renderProgress(plan) {
  const total = plan.milestones.length;
  if (!total) return '';
  const done = plan.milestones.filter((m) => m.status === 'done').length;
  const segs = plan.milestones
    .map((m) => `<span class="seg seg-${slug(m.status)}" title="${esc(`${m.id}: ${m.status}`)}"></span>`)
    .join('');
  return `<div class="progress"><div class="progress-bar" aria-hidden="true">${segs}</div><p class="progress-label">${icon('flag')}<b>${done} of ${total}</b> milestones done</p></div>`;
}

// "### M1 — The page · in progress" and the text under it -> a fold-out: the milestone's
// tag, name and status pill in an h3, its text below. Done ones start folded.
// The h3 holds the button that folds it, not <details>: a heading inside <summary> is lost
// to screen readers that read <summary> as a button (#261). template/refresh.html folds it
// and opens it for a #plan-M9 link; hidden="until-found" lets Ctrl+F still find a folded one.
// A milestone not done says how long its cards still to build should take (#209).
function milestoneHeadings(html, plan, board, batchOf = () => null) {
  const current = currentMilestone(plan, board);
  return html.replace(
    /<h3>(M\d+) [—–-] (.+?) · (not started|in progress|done)(?: (\d{4}-\d{2}-\d{2}))?<\/h3>([\s\S]*?)(?=<h[23]>|$)/g,
    (_, id, title, status, date, body) => {
      const s = STATUS[status];
      const isCurrent = current?.id === id;
      const pill = `${s.label}${date ? ` ${shortDate({ label: null, value: date })}` : ''}`;
      const open = status !== 'done';
      const h3 = `<h3 class="ms-h ms-h-${slug(status)}"><button class="ms-toggle" type="button" aria-expanded="${open}" aria-controls="plan-${id}-body"><span class="ms-row">${milestoneTag(id)}<span>${title}</span><span class="st ${isCurrent ? 'st-open' : s.tone}">${pill}</span></span></button></h3>`;
      const left = status === 'done' ? 0 : cardsLeft(board, id);
      const guess = left ? batchOf(left) : null;
      const leftLine = guess ? `<p class="ms-left">${left} card${left === 1 ? '' : 's'} left · ${esc(batchText(guess))}</p>` : '';
      return `<div class="ms-fold" id="plan-${id}">${h3}<div class="ms-body" id="plan-${id}-body"${open ? '' : ' hidden="until-found"'}>${leftLine}${body}</div></div>`;
    },
  );
}

function renderPlanTab(md, plan, board, batchOf) {
  // A milestone's "short:" line names its chip; the Plan tab already shows its full title.
  md = md.split('\n').filter((line) => !SHORT_LINE.test(line)).join('\n');
  const html = milestoneHeadings(iconHeadings(block(md), { Goal: 'target', 'Out of scope': 'ban', Milestones: 'flag' }), plan, board, batchOf);
  return renderProgress(plan) + html;
}

function renderReleases(md) {
  return datedHeadings(block(md), 'rocket').replace(
    /<strong>What(?:&#39;|')s new<\/strong>/g,
    `<strong class="h-icon">${icon('sparkles')}What's new</strong>`,
  );
}

// The away strip (#330): a live run's card in hand, cards done and likely finish, or nothing.
const awayStrip = (says) => (says ? `<p class="away-strip" role="status">${icon('hammer')}${esc(says)}</p>` : '');

const OVERVIEW_ICONS = { 'What it is': 'info', 'How to run it': 'terminal', "How it's built": 'wrench', Checks: 'list-todo' };
const LINK_SECTION_ICONS = {
  'This page': 'layout-dashboard', Live: 'globe', Local: 'server', Code: 'git-branch',
  Artifacts: 'file-text', References: 'book-marked', Phone: 'smartphone',
};

// Picks a link's icon from where it points: repo, artifact, local server, file or website.
export function linkIcon(href) {
  if (href.startsWith('file:')) return 'file';
  let host = '';
  try {
    host = new URL(href.replace(/&amp;/g, '&')).hostname;
  } catch {
    return 'link';
  }
  if (host === 'github.com') return 'git-branch';
  if (host.endsWith('claude.ai')) return 'sparkles';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host === 'localhost' || !host.includes('.')) return 'server';
  return 'globe';
}

// "- [label](url) · note · added date" -> icon, link, muted note.
function renderLinks(md) {
  const html = iconHeadings(block(md), LINK_SECTION_ICONS);
  return html.replace(/<li>(<a [^>]*href="([^"]+)"[^>]*>.*?<\/a>)(.*?)<\/li>/g, (_, link, href, rest) => {
    const note = rest.replace(/^\s*·\s*/, '');
    return `<li class="link-row">${icon(linkIcon(href))}${link}${note ? `<span class="link-note">${note}</span>` : ''}</li>`;
  });
}

// A long tab's HTML, gzipped into a script element the browser never runs; template/refresh.html
// unpacks it the first time the tab is opened (#366). A decisions.md grows for as long as
// its project does, and few visits read it. The page stays one file, so it still opens
// from disk and a server needs no new rule. A short tab is left as it is.
export const PACK_OVER = 100_000;
export function packed(html) {
  if (Buffer.byteLength(html) <= PACK_OVER) return html;
  return `<p class="empty" role="status" data-unpack>Opening…</p><noscript><p class="empty">This tab is long, so it needs JavaScript to open.</p></noscript><script type="text/plain" data-packed>${gzipSync(html, { level: 9 }).toString('base64')}</script>`;
}

// md: { board, plan, releases, overview, decisions, links, history, finished } — missing files are ''.
// pictures: design cards' option pictures, keyed "<card>-<letter>" (src/design.js).
// stampUrl: where the build leaves the page's stamp, for a page opened as a file (src/settings.js).
// habits: the project's habit states (src/habits.js), for the Settings tab.
// away: a live away run from pm/away.json (src/away.js), shown as a strip under the title (#330).
export function renderPage({ name, md, builtAt, template, pictures = {}, stampUrl = '', habits = [], away = null }) {
  const board = parseBoard(md.board);
  const plan = parsePlan(md.plan);
  const now = renderMilestones(plan, board);
  const events = parseHistory(md.history ?? '');
  const took = new Map(buildTimes(events).map((c) => [c.id, c.minutes]));
  const list = shares(events);
  const batchOf = (n) => batchFrom(list, n);
  const { html: boardHtml, filter, waiting } = renderBoard(board, builtAt, pictures, md.finished ?? '', Object.fromEntries(plan.milestones.map((m) => [m.id, m.short])), took, batchOf, dueTimes(events, board));
  const empty = (what) => `<p class="empty">No ${what} yet.</p>`;
  const parts = {
    name: esc(plan.title ?? name),
    now,
    nav: renderNav(waiting),
    away: awayStrip(awaySays(away, board, events, builtAt)),
    built: `${icon('clock')}<span class="updated-word">Updated </span>${esc(stamp(builtAt))}`, // a phone leaves out the word (#227)
    stamp: builtAt.toISOString(),
    stampUrl,
    version: VERSION,
    board: boardHtml,
    filter,
    key: KEY,
    plan: md.plan.trim() ? renderPlanTab(md.plan, plan, board, batchOf) : empty('plan'),
    reports: renderReports({ history: md.history ?? '', plan, builtAt }) + learningReport(events),
    releases: md.releases.trim() ? renderReleases(md.releases) : empty('releases'),
    docs: packed(
      (md.overview.trim() ? iconHeadings(block(md.overview), OVERVIEW_ICONS) : empty('overview')) +
      (md.decisions.trim()
        ? `<h2 class="md-sec h-icon">${icon('scale')}Decisions</h2>${datedHeadings(block(md.decisions), 'circle-check')}`
        : ''),
    ),
    links: md.links.trim() ? renderLinks(md.links) : empty('links'),
    settings: renderSettings(habits),
  };
  // One pass, so a "{{…}}" inside the project's own Markdown is never expanded.
  const html = template.replace(/\{\{(\w+)\}\}/g, (_, key) => parts[key] ?? '');
  return { html, problems: [...board.problems, ...plan.problems] };
}
