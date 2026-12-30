// `soloagile card`: adds, moves and notes cards on pm/board.md, so a card is right the first
// time: numbered, with its milestone and points, and in a lane it is ready for. A wrong move
// is refused with the reason and nothing is written. Editing board.md by hand still works;
// `soloagile build` checks it afterwards. Everything here is text in, text out.
import { finishedCards, archivedDetails } from './archive.js';
import { readFlags } from './flags.js';
import { APPROVED, COLUMNS, HANDS, MARKS, SCALE, guessText, isLater, parseBoard, parseCardLine, parsePlan } from './board.js';

// A move that would leave the board wrong. Its message says what to do instead.
export class Refused extends Error {}
const refuse = (why) => {
  throw new Refused(why);
};

// The short names the command takes for each lane.
const LANES = { ideas: 'Ideas', next: 'Up next', doing: 'Doing', look: 'Needs your look', decision: 'Needs your decision', hands: HANDS, done: 'Done' };
export const LANE_NAMES = Object.keys(LANES);
const DOING_STAGES = ['design', 'develop', 'test', 'release'];
const OPTION = /^[a-z]\) /;
const HOLD = /^(held|not looked yet):/i;
// The one shape of "to look:" line that says no look is needed: anything else on it may be
// something to look at ("nothing to see here on the desktop; check the phone").
const UNSEEN = /^to look:\s*nothing to see\s*([:;]|$)/i;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '');

// "- #12 Title · M1 · 3 pts · test · live 2026-10-02", as board.md writes a card.
function cardLine(c) {
  const meta = [c.milestone, c.points !== null && `${c.points} ${c.points === 1 ? 'pt' : 'pts'}`, c.guess != null && guessText(c.guess, c.range), c.mark, c.stage, c.date && [c.date.label, c.date.value].filter(Boolean).join(' ')];
  return `- #${c.id} ${c.title}${meta.filter(Boolean).map((m) => ` · ${m}`).join('')}`;
}

// Where card `id` is: its lane, its parsed line, and the lines it takes up.
function find(lines, id) {
  const at = lines.findIndex((l) => new RegExp(`^- #${id}(?!\\d)`).test(l));
  if (at < 0) return null;
  // The board reader's own rule (#343): blank lines don't end a card's notes, other text
  // does, so a blank line inside the notes can't split the card on a move. end is just
  // past its last note; the blank lines between notes go with it and are not kept.
  let end = at + 1;
  for (let i = at + 1; i < lines.length; i++) {
    if (/^\s{2,}\S/.test(lines[i])) end = i + 1;
    else if (lines[i].trim()) break;
  }
  const lane = lines.slice(0, at).findLast((l) => l.startsWith('## '))?.slice(3).trim();
  return { at, end, lane, card: parseCardLine(lines[at].slice(2)), details: lines.slice(at + 1, end).filter((l) => l.trim()) };
}

// Puts a card's lines at the foot of a lane, above the blank line that ends it.
function put(lines, lane, block) {
  let head = lines.findIndex((l) => l.trim() === `## ${lane}`);
  // Your hands is only on boards that need it (#383): its first card brings its heading.
  const done = lines.findIndex((l) => l.trim() === '## Done');
  if (head < 0 && lane === HANDS && done >= 0) {
    lines.splice(done, 0, `## ${HANDS}`, '');
    head = done;
  }
  if (head < 0) refuse(`board.md has no "## ${lane}" lane; the six are ${COLUMNS.join(', ')}`);
  let end = lines.findIndex((l, i) => i > head && l.startsWith('## '));
  if (end < 0) end = lines.length;
  while (end - 1 > head && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, ...block);
}

// A title is one line (#343): a line break would start a stray line, or a fake lane.
const singleLine = (title) => (/[\r\n]/.test(title ?? '') ? refuse('a card\'s title is one line: take the line break out, and put the detail in a note') : title);

const laneOf = (word) => LANES[word] ?? refuse(`there is no "${word}" lane; use ${LANE_NAMES.slice(0, -1).join(', ')} or ${LANE_NAMES.at(-1)}`);
const numberOf = (word) => (/^#?\d+$/.test(word ?? '') ? Number(String(word).replace('#', '')) : refuse(`"${word ?? ''}" is not a card number; give one such as 12`));

function checkMilestone(planMd, milestone) {
  if (!/^M\d+$/.test(milestone ?? '')) refuse('a card needs a milestone: --milestone M3. Use the closest one in pm/plan.md, or add a milestone for it there first');
  const known = parsePlan(planMd).milestones.map((m) => m.id);
  if (!known.includes(milestone)) refuse(`pm/plan.md has no ${milestone}${known.length ? ` (it has ${known.join(', ')})` : ''}; add the milestone there first`);
}
function checkPoints(points) {
  if (!SCALE.includes(points)) refuse(`a card needs story points: --points ${SCALE.slice(0, -1).join(', ')} or ${SCALE.at(-1)}`);
}

function gone(archiveMd, id) {
  return finishedCards(archiveMd, [String(id)])
    ? `#${id} is finished and off the board; \`soloagile finished ${id}\` prints it. To work on it again, add a new card`
    : `there is no card #${id} on the board`;
}

// soloagile card add "<title>" --milestone M3 --points 3 [--lane next] [--done-when "…"]
//   [--note "…"]… [--option "…"]… [--design]
// `past` is the range from the project's finished cards (guess.js): a work card given no
// --guess gets its middle and keeps the range (#208).
export function addCard(boardMd, planMd, { title, milestone, points = null, guess = null, lane = 'next', doneWhen, notes = [], options = [], stillWorks = [], design = false, waitsOnRun = false, place, tool, today, past = null }) {
  if (place !== undefined || tool !== undefined) refuse('--place and --tool go with a move: add the card, then soloagile card move <n> hands --place Bench --tool calipers');
  const column = laneOf(lane);
  if (!title?.trim()) refuse('a card needs a title: soloagile card add "<title>" --milestone M3 --points 3');
  singleLine(title);
  if (['Needs your look', HANDS, 'Done'].includes(column)) refuse(`a new card can't start in ${column}; add it to doing, then move it`);
  checkMilestone(planMd, milestone);
  const question = column === 'Needs your decision' && !design;
  if (question) {
    if (points !== null) refuse('a question has no size, so no points; a design card takes --design and keeps its points');
    if (guess !== null) refuse('a question has no size, so no guess at its build time');
  } else {
    checkPoints(points);
  }
  if (column === 'Needs your decision' && options.length < 2) refuse('a decision card needs its options, the recommended one first and an open one last: --option "…" --option "…"');
  if ((column === 'Up next' || column === 'Doing') && !doneWhen?.trim()) refuse('a card to be built needs its finish line: --done-when "…"');

  const lines = boardMd.split('\n');
  const next = lines.findIndex((l) => /<!--\s*next-id:\s*\d+\s*-->/.test(l));
  if (next < 0) refuse('board.md is missing its <!-- next-id: N --> line');
  const highest = Math.max(0, ...parseBoard(boardMd).columns.flatMap((c) => c.cards.map((k) => k.id ?? 0)));
  const id = Math.max(Number(lines[next].match(/next-id:\s*(\d+)/)[1]), highest + 1);
  lines[next] = lines[next].replace(/next-id:\s*\d+/, `next-id: ${id + 1}`);

  const card = {
    id,
    title: title.trim(),
    milestone,
    points,
    guess: guess ?? (!question && past ? past.mid : null),
    range: guess === null && !question && past ? [past.low, past.high] : null,
    stage: column === 'Doing' ? 'develop' : design ? 'design' : null,
    date: column === 'Needs your decision' ? { label: 'asked', value: today } : null,
  };
  // still works: behaviour the change must not break (#320); the build adds a test for each.
  const kept = stillWorks.map((w) => w.trim()).filter(Boolean).map((w) => `still works: ${w}`);
  // waits on a real run (#290): past is then the range of past run cards (guess.js runRange).
  const waits = waitsOnRun && `waits: a real run; ${guess !== null ? 'guessed by hand' : past ? `guessed from ${past.count} past runs` : 'too few past runs to guess from: give --guess'}`;
  const details = [...notes, ...options.map((o, i) => `${String.fromCharCode(97 + i)}) ${o}`), doneWhen?.trim() && `done when: ${doneWhen.trim()}`, ...kept, waits].filter(Boolean);
  const block = [cardLine(card), ...details.map((d) => `  ${d}`)];
  // A new Up next card goes at the end of its milestone's group (#205).
  const spot = column === 'Up next' ? groupSpot(lines, planMd, milestone) : null;
  if (spot === null) put(lines, column, block);
  else lines.splice(spot, 0, ...block);
  return { board: lines.join('\n'), id, milestone, said: `added #${id} to ${column}` };
}

// Where in Up next a card goes (#204): first, or just before or after another Up next card.
// Returns the line to put it at, in `lines` with the card itself already taken out.
function placeAt(lines, id, { top, before, after }) {
  if ([top, before, after].filter(Boolean).length > 1) refuse('give one place: --top, --before <number> or --after <number>');
  if (top) {
    const head = lines.findIndex((l) => l.trim() === '## Up next');
    const first = lines.findIndex((l, i) => i > head && (l.startsWith('## ') || /^- #\d/.test(l)));
    return first >= 0 && /^- #\d/.test(lines[first]) ? first : null;
  }
  const other = numberOf(String(before ?? after));
  if (other === id) refuse(`#${id} can't go next to itself`);
  const beside = find(lines, other);
  if (beside?.lane !== 'Up next') refuse(`#${other} is not in Up next${beside ? ` (it is in ${beside.lane})` : ''}; place #${id} beside a card that is`);
  return before ? beside.at : beside.end;
}

// soloagile card move <number> <lane> [stage] [--design] [--from <date>] [--option "…"]…
//   [--top | --before <number> | --after <number>]: a place in Up next; the lane may be left out.
// --nothing-to-see "<check>" (#373, #381): with the nothing-to-see habit on (onCheck), a card nobody
//   needs to see or hear goes to Done once that check passes, dated "checked" so the session
//   start names it.
// doing --approved, then done --merged "<check>" (#384): a yes on a card not merged yet is kept
//   while it waits in Doing, and it is Done once that check passes, with no second look.
export function moveCard(boardMd, archiveMd, { id, lane, stage, design = false, from, options = [], top = false, before, after, nothingToSee, approved = false, merged, place, tool, onCheck = false, today }) {
  const placed = top || before !== undefined || after !== undefined;
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  if (placed && lane === undefined && found.lane !== 'Up next') refuse(`#${id} is in ${found.lane}, not Up next; to bring it in at that place: soloagile card move ${id} next ${top ? '--top' : before !== undefined ? `--before ${before}` : `--after ${after}`}`);
  const column = laneOf(lane ?? (placed ? 'next' : refuse(`say which lane: soloagile card move ${id} doing`)));
  if (placed && column !== 'Up next') refuse('--top, --before and --after set a place in Up next only');
  const { card } = found;
  let details = found.details;
  // A card coming back from Done gets its text back from the archive.
  if (found.lane === 'Done' && column !== 'Done' && !details.length) {
    details = (archivedDetails(archiveMd).get(id) ?? []).map((d) => `  ${d}`);
  }
  // One that was done on its check is brought back because the user wants to see it (#381).
  if (found.lane === 'Done' && column === 'Needs your look' && card.date?.label === 'checked') {
    details = [...details.filter((d) => !/^nothing to see:/i.test(d.trim())), '  to look: needs your eyes: brought back after it was done on its check'];
  }
  // Any move out of the look lane, or to it, ends a hold and its count (#385). Letting go of a
  // held look asks for no new lines: one parked from an old board may never have had them.
  const letGo = found.lane === 'Needs your look' && column === found.lane && details.some((d) => /^held:/i.test(d.trim()));
  if (found.lane === 'Needs your look') details = details.filter((d) => !HOLD.test(d.trim()));
  // A note from the build that only starts like a hold is kept, but can't hold the look.
  else if (column === 'Needs your look') details = details.map((d) => (HOLD.test(d.trim()) ? `  note: ${d.trim()}` : d));
  if (options.length && column !== 'Needs your decision') refuse(`--option is for a question or design going to decision: soloagile card move ${id} decision --option "…" --option "…"`);
  // Options given with the move are lettered on after any the card has already.
  const had = details.filter((d) => OPTION.test(d.trim())).length;
  details = [...details, ...options.map((o, i) => `  ${String.fromCharCode(97 + had + i)}) ${o.trim()}`)];
  const has = (test) => details.some((d) => test(d.trim()));
  const fix = `soloagile card set ${id}`;

  if (!card.milestone) refuse(`#${id} has no milestone; give it the closest one in pm/plan.md: ${fix} --milestone M3`);
  if (stage && column !== 'Doing') refuse(`only a Doing card has a stage; "${stage}" can't go on a card in ${column}`);
  if (from && column !== 'Needs your look') refuse('--from is for a look that can\'t happen before a day: soloagile card move 12 look --from 2026-10-20');
  if (design && column !== 'Needs your decision') refuse('--design is for a design waiting in decision: soloagile card move 12 decision --design');
  if (nothingToSee !== undefined) {
    if (column !== 'Done') refuse(`--nothing-to-see is for a card going to Done: soloagile card move ${id} done --nothing-to-see "<the check that passed>"`);
    if (!onCheck) refuse(`only the user's yes moves a card to Done here; --nothing-to-see works only with the nothing-to-see habit on (soloagile set nothing-to-see on)`);
    if (!nothingToSee.trim()) refuse(`name the check that passed: soloagile card move ${id} done --nothing-to-see "node --test"`);
    // It fails closed (#373 review): built, tested, marked nothing to see, and nothing anywhere
    // on it saying it needs the user's eyes.
    if (!['Doing', 'Needs your look'].includes(found.lane)) refuse(`#${id} is in ${found.lane}; --nothing-to-see is only a card built in Doing or waiting for a look`);
    if (!has((d) => d.startsWith('tested:'))) refuse(`#${id} has no "tested:" line; say what was checked first: soloagile card note ${id} "tested: …"`);
    if (has((d) => /needs your eyes/i.test(d))) refuse(`#${id} says it needs the user's eyes, so it waits for their look: soloagile card move ${id} look`);
    if (found.lane === 'Needs your look' && found.details.some((d) => /^held:/i.test(d.trim()))) refuse(`#${id} is held, so it isn't ready to be done; when what it waits for is ready: soloagile card move ${id} look`);
    const toLook = details.map((d) => d.trim()).filter((d) => /^to look:/i.test(d));
    const seen = toLook.find((d) => !UNSEEN.test(d));
    if (seen) refuse(`#${id} gives something to look at ("${seen}"); a card with nothing to see says only "to look: nothing to see: <why>". When unsure, it needs the user's eyes: soloagile card move ${id} look`);
    if (!toLook.length) refuse(`#${id} has no "to look: nothing to see" line; when unsure, it needs the user's eyes: soloagile card move ${id} look`);
  }
  const yes = found.lane === 'Doing' && details.map((d) => d.trim().match(APPROVED)?.[1]).find(Boolean);
  if (approved) {
    if (column !== 'Doing') refuse(`--approved is for a card the user said yes to that still has to be merged: soloagile card move ${id} doing --approved`);
    if (found.lane !== 'Needs your look') refuse(`#${id} is in ${found.lane}; only a card in Needs your look can be approved`);
    if (stage && stage !== 'release') refuse('an approved card waits at release, so leave the stage out');
  }
  if (merged !== undefined) {
    if (column !== 'Done') refuse(`--merged is for an approved card going to Done: soloagile card move ${id} done --merged "<the check that passed>"`);
    if (!yes) refuse(`#${id} has no yes waiting for its merge; it goes to a look first: soloagile card move ${id} look`);
    if (!merged.trim()) refuse(`name the check that passed: soloagile card move ${id} done --merged "node --test"`);
  } else if (column === 'Done' && yes) refuse(`#${id} is approved and waits for its merge; once it is merged and checked: soloagile card move ${id} done --merged "<the check that passed>"`);
  // The yes stands only while the card waits in Doing for its merge: anywhere else, or once
  // it is being built again, it is asked again.
  const rebuilt = Boolean(yes) && ['design', 'develop'].includes(stage);
  const lost = Boolean(yes) && (rebuilt || !['Doing', 'Done'].includes(column));
  if (column !== 'Doing' || approved || rebuilt) details = details.filter((d) => !APPROVED.test(d.trim()));
  if (approved) details = [...details, `  approved ${today}: waits for its merge and checks`];
  if ((place !== undefined || tool !== undefined) && column !== HANDS) refuse(`--place and --tool are for a job for the user's hands: soloagile card move ${id} hands --place Bench --tool calipers`);
  if (column === HANDS) {
    // Where and with what, so the lane can group its jobs (#383). A new place replaces the old line.
    if (place !== undefined) {
      if (!singleLine(place).trim()) refuse(`say where the job is done: soloagile card move ${id} hands --place Bench --tool calipers`);
      const named = [place, singleLine(tool)].map((w) => w?.trim()).filter(Boolean).join(' · ');
      details = [...details.filter((d) => !/^place:/i.test(d.trim())), `  place: ${named}`];
    } else if (tool !== undefined) refuse('--tool goes with --place: --place Bench --tool calipers');
    else if (!has((d) => /^place:\s*\S/i.test(d))) refuse(`say where the job is done, and with what: soloagile card move ${id} hands --place Bench --tool calipers`);
  }
  const sized = () => card.points !== null || refuse(`#${id} has no story points; size it first: ${fix} --points 3`);

  card.stage = null;
  card.date = null;
  if (column === 'Up next') sized();
  if (column === 'Doing') {
    sized();
    if (stage && !DOING_STAGES.includes(stage)) refuse(`"${stage}" is not a stage; use ${DOING_STAGES.slice(0, -1).join(', ')} or ${DOING_STAGES.at(-1)}`);
    card.stage = stage ?? (approved || yes ? 'release' : 'develop');
  }
  if (column === 'Needs your look') {
    sized();
    if (!letGo && !has((d) => d.startsWith('tested:'))) refuse(`#${id} has no "tested:" line; say what was checked first: soloagile card note ${id} "tested: …"`);
    if (!letGo && !has((d) => /^to look:\s*\S/i.test(d))) refuse(`#${id} has no "to look:" line; say what the user should look at: soloagile card note ${id} "to look: needs your eyes: …", or "to look: nothing to see: …" when there is nothing to see or hear`);
    if (from && !isDate(from)) refuse(`--from takes a day as YYYY-MM-DD, not "${from}"`);
    card.date = from ? { label: 'from', value: from } : { label: 'live', value: today };
  }
  if (column === 'Needs your decision') {
    if (design) sized();
    if (details.filter((d) => OPTION.test(d.trim())).length < 2) {
      refuse(`#${id} needs at least two options, the recommended one first and an open one last: soloagile card move ${id} decision --option "…" --option "…"`);
    }
    card.stage = design ? 'design' : null;
    card.date = { label: 'asked', value: today };
  }
  if (column === HANDS) card.date = { label: 'asked', value: today };
  if (column === 'Done') {
    card.date = { label: nothingToSee !== undefined ? 'checked' : null, value: today };
    if (nothingToSee !== undefined) details = [...details, `  nothing to see: done when ${nothingToSee.trim()} passed, without a look`];
    if (merged !== undefined) details = [...details, `  approved ${yes}, merged ${today}: ${merged.trim().replace(/\s+/g, ' ')} passed`];
    // It has been looked at, so what to look at goes (#371).
    details = details.filter((d) => !/^to look:/i.test(d.trim()));
  }

  lines.splice(found.at, found.end - found.at);
  const block = [cardLine(card), ...details];
  const at = placed ? placeAt(lines, id, { top, before, after }) : null;
  if (at === null) put(lines, column, block);
  else lines.splice(at, 0, ...block);
  if (placed) return { board: lines.join('\n'), column, said: `#${id} is ${top ? 'first' : before !== undefined ? `just before #${numberOf(String(before))}` : `just after #${numberOf(String(after))}`} in Up next` };
  const where = column === 'Doing' ? `Doing, at ${card.stage}` : card.date?.label ? `${column}, ${card.date.label} ${card.date.value}` : column;
  // A look nobody needs (#381): said, not refused, and only when the command it names would work.
  const unseen = onCheck && column === 'Needs your look' && has((d) => UNSEEN.test(d)) && !has((d) => /^to look:/i.test(d) && !UNSEEN.test(d)) && !has((d) => /needs your eyes/i.test(d));
  const hint = unseen ? `#${id} says there is nothing to see, so it needs no look: soloagile card move ${id} done --nothing-to-see "<the check that passed>"` : null;
  return { board: lines.join('\n'), column, from: found.lane, checked: nothingToSee !== undefined, waited: approved || (Boolean(yes) && !rebuilt), hint, said: `#${id} is in ${where}${lost ? '; its yes no longer stands, so it needs a new look' : ''}` };
}

// Holds a look until what it waits for is ready (#385): it isn't asked again before that.
function hold(lines, id, waitsFor) {
  const found = find(lines, id);
  const kept = found.details.filter((d) => !HOLD.test(d.trim()));
  lines.splice(found.at + 1, found.end - found.at - 1, ...kept, `  held: ${waitsFor.trim().replace(/\s+/g, ' ')}`);
}

// soloagile card skip-look <number> ["<what it waits for>"]: the user answered "Not looked yet".
// The first time is only counted; the second holds the card.
export function skipLook(boardMd, archiveMd, { id, waitsFor, today }) {
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  if (found.lane !== 'Needs your look') refuse(`#${id} is in ${found.lane}; only a look can be skipped`);
  const details = found.details.map((d) => d.trim());
  const held = details.find((d) => /^held:/i.test(d));
  if (held) refuse(`#${id} is held already (${held}); when it is ready: soloagile card move ${id} look`);
  if (isLater({ ...found.card, details }, found.lane, today)) refuse(`#${id} can't be looked at before ${found.card.date.value}, so it wasn't skipped`);
  const reason = waitsFor?.trim().replace(/\s+/g, ' ');
  if (!details.some((d) => /^not looked yet:/i.test(d))) {
    lines.splice(found.end, 0, `  not looked yet: once, ${today}${reason ? ` (waits for ${reason})` : ''}`);
    return { board: lines.join('\n'), column: found.lane, said: `#${id}: not looked yet, once; the second time it is held` };
  }
  if (!reason) refuse(`#${id} was skipped once already, so now it is held; say what it waits for: soloagile card skip-look ${id} "…"`);
  hold(lines, id, reason);
  return { board: lines.join('\n'), column: found.lane, said: `#${id} is held until this is ready: ${reason}; then: soloagile card move ${id} look` };
}

// soloagile card note <number> "<line>" [--first]
export function noteCard(boardMd, archiveMd, { id, line, first = false }) {
  if (!line?.trim()) refuse('say what to note: soloagile card note 12 "tested: 40 tests pass"');
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  // A note's blank lines are dropped (#343): one would end the card's lines for anything
  // that reads them more strictly than the board does.
  lines.splice(first ? found.at + 1 : found.end, 0, ...line.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `  ${l}`));
  return { board: lines.join('\n'), column: found.lane, said: `noted on #${id}` };
}

// soloagile card choose <number> <letter>: the user's pick on a question or design card.
// Its a/b/c lines become one "chosen <today>: b) …" line, where the first option was.
// It doesn't move the card; `card move` still does that.
export function chooseCard(boardMd, archiveMd, { id, letter, today }) {
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  const options = found.details.map((d, i) => ({ at: found.at + 1 + i, text: d.trim() })).filter((o) => OPTION.test(o.text));
  if (!options.length) refuse(`#${id} has no options to choose from`);
  const letters = options.map((o) => o.text[0]);
  const listed = letters.length > 1 ? `${letters.slice(0, -1).join(', ')} or ${letters.at(-1)}` : letters[0];
  const pick = options.find((o) => o.text[0] === String(letter ?? '').toLowerCase().replace(/\)$/, ''));
  if (!pick) refuse(`${letter ? `"${letter}" is not one of #${id}'s options` : 'say which option'}; it has ${listed}: soloagile card choose ${id} ${letters[0]}`);
  for (const o of options.toReversed()) lines.splice(o.at, 1);
  lines.splice(options[0].at, 0, `  chosen ${today}: ${pick.text}`);
  return { board: lines.join('\n'), column: found.lane, said: `#${id}: chosen ${pick.text}` };
}

// soloagile card reword <number> "<start>" "<new line>", and unnote <number> "<start>": change
// or remove the one detail line that starts with those words (any case).
function oneLine(lines, archiveMd, id, start) {
  if (!start?.trim()) refuse(`say how the line starts: soloagile card unnote ${id} "done when"`);
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  const want = start.trim().toLowerCase();
  const hits = found.details.map((d, i) => ({ at: found.at + 1 + i, text: d.trim() })).filter((d) => d.text.toLowerCase().startsWith(want));
  if (!hits.length) refuse(`#${id} has no detail line starting "${start.trim()}"; its lines start: ${found.details.map((d) => d.trim().slice(0, 30)).join(' | ') || 'none'}`);
  if (hits.length > 1) refuse(`${hits.length} of #${id}'s lines start "${start.trim()}"; say more of it`);
  return { found, hit: hits[0] };
}

export function rewordCard(boardMd, archiveMd, { id, start, line }) {
  const lines = boardMd.split('\n');
  if (!line?.trim()) refuse(`say the start and the new line: soloagile card reword ${id} "done when" "done when: …"; a new title: soloagile card set ${id} --title "…"`);
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  // Words that start the card's own title, and no detail line, reword the title.
  const want = start?.trim().toLowerCase();
  const inDetails = found.details.some((d) => d.trim().toLowerCase().startsWith(want));
  if (want && !inDetails && found.card.title.toLowerCase().startsWith(want)) {
    lines[found.at] = cardLine({ ...found.card, title: singleLine(line).trim() });
    return { board: lines.join('\n'), column: found.lane, said: `#${id} is now: ${lines[found.at].slice(2)}` };
  }
  const { hit } = oneLine(lines, archiveMd, id, start);
  lines[hit.at] = `  ${line.trim()}`;
  return { board: lines.join('\n'), column: found.lane, said: `#${id}: reworded "${line.trim()}"` };
}

export function unnoteCard(boardMd, archiveMd, { id, start }) {
  const lines = boardMd.split('\n');
  const { found, hit } = oneLine(lines, archiveMd, id, start);
  lines.splice(hit.at, 1);
  return { board: lines.join('\n'), column: found.lane, said: `#${id}: removed "${hit.text}"` };
}

// soloagile card drop <number> "<why>": the card leaves the board without being done, and
// the reason is kept as a decision, with the card's text, for bin/soloagile to write.
export function dropCard(boardMd, archiveMd, { id, why, today }) {
  if (!why?.trim()) refuse(`say why: soloagile card drop ${id} "…"`);
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  const [head, ...details] = lines.slice(found.at, found.end);
  lines.splice(found.at, found.end - found.at);
  const decision = `## ${today} · #${id} dropped: ${found.card.title}\n**Why:** ${why.trim()}\n**The card:** ${head.replace(/^- #\d+ /, '')}\n${details.filter((d) => d.trim()).map((d) => `${d}\n`).join('')}`;
  return { board: lines.join('\n'), column: found.lane, said: `#${id} is off the board: ${why.trim()}`, decision };
}

// ---- Old looks, by milestone (#382) -------------------------------------------------------
// Looks that have waited over this many days are asked a milestone at a time.
export const OLD_LOOK_DAYS = 14;

// The old looks as groups, [{ milestone, cards: [{ …card, age }] }]: the group with the
// longest-waiting card first, and inside it the longest-waiting first. Left out: a look held or
// dated later, and one with no milestone or no date, whose age or group can't be told.
export function oldLooks(boardMd, today) {
  const groups = new Map();
  const cards = parseBoard(boardMd).columns.filter((c) => c.name === 'Needs your look').flatMap((c) => c.cards)
    .filter((c) => c.id !== null && c.milestone && c.date && !isLater(c, 'Needs your look', today))
    .map((c) => ({ ...c, age: Math.round((Date.parse(today) - Date.parse(c.date.value)) / 86400000) }))
    .filter((c) => c.age > OLD_LOOK_DAYS)
    .sort((a, b) => b.age - a.age || a.id - b.id);
  for (const c of cards) groups.set(c.milestone, [...(groups.get(c.milestone) ?? []), c]);
  return [...groups].map(([milestone, list]) => ({ milestone, cards: list }));
}

// soloagile card old-looks: the list the needs skill asks from.
function oldLooksText(boardMd, planMd, today) {
  const groups = oldLooks(boardMd, today);
  if (!groups.length) return `No look has waited over ${OLD_LOOK_DAYS} days.\n`;
  const titles = new Map(parsePlan(planMd).milestones.map((m) => [m.id, m.title]));
  const line = (c) => `- #${c.id} ${c.title} · ${c.age} days · ${c.details.find((d) => /^to look:/i.test(d)) ?? 'no "to look:" line'}`;
  const count = groups.reduce((n, g) => n + g.cards.length, 0);
  return `Looks waiting over ${OLD_LOOK_DAYS} days: ${count}, by milestone, the longest-waiting first.\n${groups.map((g) => `\n${[g.milestone, titles.get(g.milestone)].filter(Boolean).join(' ')} (${g.cards.length})\n${g.cards.map(line).join('\n')}\n`).join('')}`;
}

// soloagile card old-looks M3 approve|drop|park <numbers>… [--why "…"] [--waits-for "…"]: one
// answer for the milestone's old looks named. Every card is checked before the
// first is changed, and one wrong number refuses them all.
export function clearOldLooks(boardMd, archiveMd, { milestone, answer, ids, why, waitsFor, today }) {
  if (!['approve', 'drop', 'park'].includes(answer)) refuse(`say the user's answer for ${milestone}: approve, drop or park`);
  if (answer === 'drop' && !why?.trim()) refuse(`say why: soloagile card old-looks ${milestone} drop --why "…"`);
  if (answer === 'park' && !waitsFor?.trim()) refuse(`say what they wait for: soloagile card old-looks ${milestone} park --waits-for "…"`);
  const old = oldLooks(boardMd, today).find((g) => g.milestone === milestone)?.cards.map((c) => c.id);
  if (!old) refuse(`${milestone} has no look waiting over ${OLD_LOOK_DAYS} days`);
  // Never "all of them" by leaving the numbers out: a card the user wasn't asked about could go too.
  if (!ids.length) refuse(`name the cards the user answered for: soloagile card old-looks ${milestone} ${answer} ${old.join(' ')}`);
  const chosen = [...new Set(ids.map(numberOf))];
  const before = boardMd.split('\n');
  for (const id of chosen) {
    if (!old.includes(id)) refuse(`#${id} is not an old look of ${milestone} (they are ${old.map((n) => `#${n}`).join(', ')}); nothing was changed`);
    // A number used twice by a hand edit could name a card in another lane.
    if (find(before, id).lane !== 'Needs your look') refuse(`#${id} is on the board twice; give one of them a new number first`);
  }
  let board = boardMd;
  const decisions = [];
  for (const id of chosen) {
    if (answer === 'approve') board = moveCard(board, archiveMd, { id, lane: 'done', today }).board;
    if (answer === 'drop') {
      const r = dropCard(board, archiveMd, { id, why, today });
      board = r.board;
      decisions.push(r.decision);
    }
    if (answer === 'park') {
      const lines = board.split('\n');
      hold(lines, id, waitsFor);
      board = lines.join('\n');
    }
  }
  const became = { approve: 'in Done', drop: `off the board: ${why?.trim()}`, park: `held until this is ready: ${waitsFor?.trim()}` }[answer];
  return {
    board,
    column: answer === 'approve' ? 'Done' : 'Needs your look',
    said: `${chosen.map((id) => `#${id}`).join(', ')} of ${milestone} ${chosen.length === 1 ? 'is' : 'are'} ${became}`,
    decision: decisions.join('\n') || undefined,
  };
}

// decisions.md with an entry put at the top, below its heading and intro: newest first.
export function addDecision(decisionsMd, entry) {
  if (!decisionsMd.trim()) return `# Decisions\n\n${entry}`;
  const at = decisionsMd.search(/^## /m);
  if (at < 0) return `${decisionsMd.replace(/\n*$/, '')}\n\n${entry}`;
  return `${decisionsMd.slice(0, at)}${entry}\n${decisionsMd.slice(at)}`;
}

// soloagile card set <number> [--milestone M3] [--points 5] [--guess 40] [--title "…"]
export function setCard(boardMd, planMd, archiveMd, { id, milestone, points, guess, title, doneWhen, mark }) {
  if ([milestone, points, guess, title, doneWhen, mark].every((v) => v === undefined)) refuse('say what to set: --milestone M3, --points 5, --guess 40, --title "…", --done-when "…" or --mark fleet|look|none');
  const lines = boardMd.split('\n');
  const found = find(lines, id) ?? refuse(gone(archiveMd, id));
  const { card } = found;
  if (milestone !== undefined) {
    checkMilestone(planMd, milestone);
    card.milestone = milestone;
  }
  if (points !== undefined) {
    checkPoints(points);
    card.points = points;
  }
  if (guess !== undefined) {
    card.guess = guess;
    card.range = null; // a guess set by hand has no range from the past
  }
  if (title !== undefined) card.title = singleLine(title).trim() || refuse('a card needs a title');
  if (mark !== undefined) {
    // fleet: the crew builds it; look: the short path for visual work; none takes the mark off.
    if (![...MARKS, 'none'].includes(mark)) refuse(`--mark takes fleet, look or none, not "${mark}"`);
    card.mark = mark === 'none' ? null : mark;
  }
  lines[found.at] = cardLine(card);
  if (doneWhen !== undefined) {
    // Replaces the card's "done when:" line, or adds one under it.
    const text = `  done when: ${doneWhen.trim().replace(/^done when:\s*/i, '') || refuse('say what done means: --done-when "…"')}`;
    const at = found.details.findIndex((d) => /^done when:/i.test(d.trim()));
    if (at >= 0) lines[found.at + 1 + at] = text;
    else lines.splice(found.end, 0, text);
  }
  return { board: lines.join('\n'), column: found.lane, said: `#${id} is now: ${lines[found.at].slice(2)}` };
}

// soloagile card show <number>: the card in full, from the board or from the finished cards.
export function showCard(boardMd, archiveMd, { id }) {
  const lines = boardMd.split('\n');
  const found = find(lines, id);
  if (found && (found.lane !== 'Done' || found.details.length)) return `${found.lane}\n${lines.slice(found.at, found.end).join('\n')}\n`;
  const kept = finishedCards(archiveMd, [String(id)]);
  if (kept) return `Done\n${kept}`;
  return found ? `${found.lane}\n${lines[found.at]}\n` : refuse(`there is no card #${id}`);
}

// The command line after "soloagile card": a verb, then words and --flags in any order.
// Returns { verb, args } with every flag by name; --note and --option may repeat.
const FLAGS = { '--milestone': 'milestone', '-m': 'milestone', '--points': 'points', '-p': 'points', '--lane': 'lane', '--done-when': 'doneWhen', '--note': 'notes', '--option': 'options', '--from': 'from', '--title': 'title', '--guess': 'guess', '--before': 'before', '--after': 'after', '--mark': 'mark', '--still-works': 'stillWorks', '--nothing-to-see': 'nothingToSee', '--place': 'place', '--tool': 'tool', '--why': 'why', '--waits-for': 'waitsFor', '--merged': 'merged' };
const SWITCHES = { '--design': 'design', '--first': 'first', '--top': 'top', '--waits-on-run': 'waitsOnRun', '--approved': 'approved' };
export function parseCardArgs(argv) {
  const [verb, ...rest] = argv;
  const spec = {};
  for (const [flag, name] of Object.entries(FLAGS)) if (flag.startsWith('--')) spec[flag.slice(2)] = ['notes', 'options', 'stillWorks'].includes(name) ? 'strings' : 'string';
  for (const flag of Object.keys(SWITCHES)) spec[flag.slice(2)] = 'boolean';
  spec.milestone = 'string:m';
  spec.points = 'string:p';
  const f = readFlags(rest, spec);
  if (f.unknown.length) refuse(`there is no ${f.unknown[0]} here; see \`soloagile help\``);
  if (f.missing.length) refuse(`${f.missing[0]} needs something after it`);
  const args = { words: f.positionals, notes: [], options: [], stillWorks: [] };
  for (const [flag, name] of Object.entries({ ...FLAGS, ...SWITCHES })) {
    const v = f.values[flag.replace(/^--?/, '')];
    if (flag.startsWith('--') && v !== undefined) args[name] = v;
  }
  if (args.points !== undefined) args.points = /^\d+$/.test(args.points) ? Number(args.points) : refuse(`--points takes a number: ${SCALE.join(', ')}`);
  if (args.guess !== undefined) args.guess = minutesOf(args.guess) ?? refuse('--guess takes a time: 40, "40 min" or "1.5h"');
  return { verb, args };
}

// "40", "40m", "40 min", "1.5h", "2 h" -> minutes; anything else -> null.
function minutesOf(text) {
  const m = String(text).trim().match(/^(\d+(?:\.\d+)?)\s*(m|min|mins|minutes|h|hr|hrs|hours)?$/);
  return m && Number(m[1]) > 0 ? Number(m[1]) * (/^h/.test(m[2] ?? '') ? 60 : 1) : null;
}

export const CARD_USAGE = `soloagile card, run in the project's folder:
  soloagile card add "<title>" --milestone M3 --points 3 --done-when "…"   a new card, in Up next
      --lane ideas|next|doing|decision   another lane; an idea needs no --done-when
      --guess 40                         a guessed build time in minutes, or "1.5h"
      --note "…"                         a detail line; any number
      --still-works "…"                  behaviour the change must not break; the build tests each; any number
      --waits-on-run                     it waits on a real run (an away day, a parallel run): guessed from past ones
      --option "…" --option "…"          for --lane decision: its options, lettered for you
      --design                           for --lane decision: a design waiting for a yes
  soloagile card move <number> ideas|next|doing|look|decision|hands|done
      hands --place Bench --tool calipers  a job only the user can do by hand; the tool can be left out
      doing design|develop|test|release  a Doing card's stage; also changes it
      doing --approved                   the user said yes to a look that isn't merged yet: it waits in Doing
      done --merged "<check>"            that card, once it is merged and the check passed: no second look
      look                               needs its "tested:" and "to look:" lines
      look --from 2026-10-20             a look that can't happen before that day
      decision --design                  a design waiting for a yes
      done --nothing-to-see "<check>"    nothing-to-see habit on: Done without a look, once that check passed
      decision --option "…" --option "…" its options, lettered for you, in the same step
  soloagile card move <number> --top | --before <n> | --after <n>   its place in Up next; the next move starts the first card there
  soloagile card skip-look <number> ["<what it waits for>"]   the user hasn't looked yet: counted once, held the second time;
                                                    when it is ready, move it to look again
  soloagile card old-looks                          the looks waiting over 14 days, by milestone
  soloagile card old-looks M3 approve|drop|park <numbers>…   the user's one answer for those cards of M3's
      drop --why "…"  ·  park --waits-for "…"
  soloagile card note <number> "<line>" [--first]   add a detail line, such as "tested: …"
  soloagile card choose <number> <letter>           the user's pick: its options become one "chosen" line
  soloagile card reword <number> "<start>" "<new line>"   change the detail line (or the title) that starts so
  soloagile card unnote <number> "<start>"          remove the detail line that starts so
  soloagile card drop <number> "<why>"              take it off the board; the reason goes in decisions.md
  soloagile card set <number> [--milestone M3] [--points 5] [--guess 40] [--title "…"] [--done-when "…"] [--mark fleet|look|none]
  soloagile card show <number>                      the card in full, finished or not
  soloagile card <number>                           the card in full, and the commits its work made`;

// Runs one command against the files' text. Returns { board, said, column } for a change,
// or { print } for `show`.
// How many cards a milestone holds, on the board and finished, each counted once.
export function milestoneCount(boardMd, archiveMd, milestone) {
  const ids = new Set();
  for (const md of [boardMd, archiveMd ?? '']) {
    for (const line of md.split('\n')) {
      if (!/^- #\d+ /.test(line)) continue;
      const c = parseCardLine(line.slice(2));
      if (c.milestone === milestone) ids.add(c.id);
    }
  }
  return ids.size;
}

// A milestone holds about this many cards at most (the milestone-size habit).
export const MILESTONE_CARDS = 15;

// The commits a card's work made: lines of `git log --format='%ad %h %s'` that name it as
// #<id>, not as the start of a longer number. One commit can name several cards.
export function cardCommits(log, id) {
  const named = new RegExp(`#${id}(?!\\d)`);
  const lines = log.split('\n').filter((l) => named.test(l));
  return lines.length ? `Commits:\n${lines.map((l) => `- ${l}`).join('\n')}\n` : 'Commits: none name this card\n';
}

export function runCard(argv, { board, plan, archive, today, past = null, onCheck = false }) {
  const { verb, args } = parseCardArgs(argv);
  const [first, second, third] = args.words;
  if (verb === 'add') return addCard(board, plan, { ...args, title: first, today, past });
  if (verb === 'move') return moveCard(board, archive, { ...args, id: numberOf(first), lane: second, stage: third, onCheck, today });
  if (verb === 'skip-look') return skipLook(board, archive, { id: numberOf(first), waitsFor: second, today });
  if (verb === 'old-looks') {
    if (!first) return { print: oldLooksText(board, plan, today) };
    return clearOldLooks(board, archive, { milestone: first, answer: second, ids: args.words.slice(2), why: args.why, waitsFor: args.waitsFor, today });
  }
  if (verb === 'note') return noteCard(board, archive, { id: numberOf(first), line: second, first: args.first });
  if (verb === 'drop') return dropCard(board, archive, { id: numberOf(first), why: second, today });
  if (verb === 'reword') return rewordCard(board, archive, { id: numberOf(first), start: second, line: third });
  if (verb === 'unnote') return unnoteCard(board, archive, { id: numberOf(first), start: second });
  if (verb === 'choose') return chooseCard(board, archive, { id: numberOf(first), letter: second, today });
  if (verb === 'set') return setCard(board, plan, archive, { ...args, id: numberOf(first) });
  if (verb === 'show') return { print: showCard(board, archive, { id: numberOf(first) }) };
  return refuse(verb ? `there is no "card ${verb}"` : 'say what to do with a card');
}

// ---- The order of milestones (#205) -------------------------------------------------------
// Milestones are built in the order pm/plan.md lists them, and Up next follows: its cards
// are grouped by milestone in that order, each keeping its place inside its group.

// The plan's milestones in order, as a map from id to rank.
const ranks = (planMd) => new Map(parsePlan(planMd).milestones.map((m, i) => [m.id, i]));

// Where a new Up next card of `milestone` goes: after the last card of its milestone, or
// before the first card of a milestone that comes later. null means the foot of the lane.
function groupSpot(lines, planMd, milestone) {
  const rank = ranks(planMd);
  const head = lines.findIndex((l) => l.trim() === '## Up next');
  let spot = null;
  for (let i = head + 1; i < lines.length && !lines[i].startsWith('## '); i++) {
    if (!/^- #\d/.test(lines[i])) continue;
    const found = find(lines, parseCardLine(lines[i].slice(2)).id);
    const other = found.card.milestone;
    if (other === milestone) spot = found.end;
    else if (spot === null && (rank.get(other) ?? Infinity) > (rank.get(milestone) ?? Infinity)) return found.at;
  }
  return spot;
}

// Up next, grouped by milestone in the plan's order; inside a group, cards keep their order.
export function orderUpNext(boardMd, planMd) {
  const lines = boardMd.split('\n');
  const head = lines.findIndex((l) => l.trim() === '## Up next');
  if (head < 0) return boardMd;
  let end = lines.findIndex((l, i) => i > head && l.startsWith('## '));
  if (end < 0) end = lines.length;
  const blocks = [];
  let i = head + 1;
  while (i < end && !/^- #\d/.test(lines[i])) i++;
  const start = i;
  let last = start;
  while (i < end) {
    if (!/^- #\d/.test(lines[i])) {
      i++;
      continue;
    }
    const found = find(lines, parseCardLine(lines[i].slice(2)).id);
    blocks.push({ milestone: found.card.milestone, lines: lines.slice(found.at, found.end) });
    i = last = found.end;
  }
  const rank = ranks(planMd);
  const sorted = blocks.map((b, n) => ({ ...b, n })).sort((a, b) => (rank.get(a.milestone) ?? Infinity) - (rank.get(b.milestone) ?? Infinity) || a.n - b.n);
  lines.splice(start, last - start, ...sorted.flatMap((b) => b.lines));
  return lines.join('\n');
}

// soloagile milestone move M<n> --top | --before M<m> | --after M<m>: moves the milestone's
// whole section in pm/plan.md, then groups Up next in the new order.
export function moveMilestone(planMd, boardMd, { id, top = false, before, after }) {
  if (!/^M\d+$/.test(id ?? '')) refuse('say which milestone: soloagile milestone move M24 --top');
  if ([top, before, after].filter(Boolean).length !== 1) refuse('give one place: --top, --before M<n> or --after M<n>');
  const other = before ?? after;
  if (other === id) refuse(`${id} can't go next to itself`);
  const lines = planMd.split('\n');
  const isHead = (l) => /^### M\d+\b/.test(l);
  const idOf = (l) => l.match(/^### (M\d+)\b/)[1];
  const first = lines.findIndex(isHead);
  if (first < 0) refuse('pm/plan.md has no milestones');
  let end = lines.findIndex((l, i) => i > first && /^## /.test(l));
  if (end < 0) end = lines.length;
  // Each milestone's section, without the blank lines after it; they are put back as one.
  const sections = [];
  for (let i = first; i < end; i++) {
    if (isHead(lines[i])) sections.push({ id: idOf(lines[i]), lines: [] });
    sections.at(-1).lines.push(lines[i]);
  }
  for (const s of sections) while (s.lines.length && !s.lines.at(-1).trim()) s.lines.pop();
  const known = sections.map((s) => s.id);
  const from = known.indexOf(id);
  if (from < 0) refuse(`pm/plan.md has no ${id} (it has ${known.join(', ')})`);
  if (other && !known.includes(other)) refuse(`pm/plan.md has no ${other} (it has ${known.join(', ')})`);
  const [moving] = sections.splice(from, 1);
  const to = top ? 0 : sections.findIndex((s) => s.id === other) + (after ? 1 : 0);
  sections.splice(to, 0, moving);
  // The blank lines that ended the milestones stay as they were.
  let blanks = 0;
  while (end - 1 - blanks > first && !lines[end - 1 - blanks].trim()) blanks++;
  const tail = Array(blanks).fill('');
  lines.splice(first, end - first, ...sections.flatMap((s, n) => (n ? ['', ...s.lines] : s.lines)), ...tail);
  const plan = lines.join('\n');
  const where = top ? 'first' : `just ${before ? 'before' : 'after'} ${other}`;
  return { plan, board: orderUpNext(boardMd, plan), said: `${id} is ${where} in pm/plan.md; Up next follows the new order` };
}

export const MILESTONE_USAGE = `soloagile milestone, run in the project's folder:
  soloagile milestone move M<n> --top | --before M<m> | --after M<m>
      moves the milestone in pm/plan.md; Up next is grouped by milestone in that order`;

// A milestone moves to in progress when its first card starts (#288): the plan's heading
// "### M3 — Name · not started" becomes "· in progress". Returns the new plan, or null
// when the milestone isn't there or has already started.
// The milestones in progress, as M-numbers: a game project keeps one open at a time (#373).
export const openMilestones = (planMd) => [...planMd.matchAll(/^### (M\d+)\s+[—–-]\s+.+?\s+·\s+in progress\s*$/gm)].map((m) => m[1]);

export function startMilestone(planMd, milestone) {
  const heading = new RegExp(`^(### ${milestone}\\s+[—–-]\\s+.+?\\s+·\\s+)not started\\s*$`, 'm');
  return heading.test(planMd) ? planMd.replace(heading, '$1in progress') : null;
}
