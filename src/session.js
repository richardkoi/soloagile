// The two session hooks behind `soloagile session-start` and `soloagile session-end`.
// Start: in a project with a board, show the user what waits on them and give Claude the
// board, so "catch me up" has it already. End: commit and push the handoff files
// (pm/*.md, NEXT_SESSION.md, QUESTIONS.md) that a forgotten /soloagile:save left dirty.
import { spawn } from 'node:child_process';
import { git } from './git.js';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HANDS, isLater, parseBoard, parsePlan } from './board.js';
import { buildProject } from './build.js';
import { buildAll, buildHome } from './home.js';
import { isPmProject } from './hook.js';
import { localDate } from './init.js';
import { onHome, pageUrl, projectsFolderOf } from './settings.js';
import { handsCount, handsLine, laterWhy } from './next.js';
import { batchGuess, batchText, readGuess } from './guess.js';
import { habitOn, habitStates, habitsText } from './habits.js';
import { weeklyCleanup } from './cleanup.js';
import { doneCutoff } from './archive.js';
import { refreshHerdr } from './herdr.js';
import { offerNewTools } from './toollist.js';
import { momentsText } from './switch.js';
import { VERSION, builtBy, compareVersions, staleWindow } from './version.js';

// The short rules, which the start hook gives Claude in a project with a board. A plugin's
// own CLAUDE.md is never loaded, so this is how they arrive. They end with where the full
// format is: SPEC.md, in the plugin's folder.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const rules = () => readFileSync(join(ROOT, 'rules.md'), 'utf8').replace('{{spec}}', join(ROOT, 'SPEC.md')).trim();
// The session start gives only a digest of them (#318); `soloagile rules` prints them whole,
// with each habit's rule, when Claude needs them.
export const digest = () => readFileSync(join(ROOT, 'digest.md'), 'utf8').trim();
export const rulesText = (repo) => [rules(), habitsText(habitStates(repo)), moments(repo)].filter(Boolean).join('\n\n');
// A tool list or a settings file with a mistake in it never stops a session start.
function moments(repo) {
  try {
    return momentsText(repo);
  } catch {
    return null;
  }
}
// The start shows the top of Up next; soloagile board prints the rest.
export const UP_NEXT_SHOWN = 5;

// Under Claude Code's 10,000-character limit for a hook's text, with room to spare.
export const START_BUDGET = 9500;

// A plugin's commits since its version was last bumped, counting only those that change
// what ships (not tests, evals, README or the project's own CLAUDE.md), so a fix doesn't
// sit unreleased (#180). Null when the repo isn't a plugin or nothing waits.
export function unreleased(repo) {
  const manifest = join(repo, '.claude-plugin', 'plugin.json');
  if (!existsSync(manifest)) return null;
  const run = (...args) => git(repo, ...args);
  const bump = run('log', '-1', '--format=%H', '-G', '"version"', '--', '.claude-plugin/plugin.json').stdout.trim();
  if (!bump) return null;
  const count = Number(run('rev-list', '--count', `${bump}..HEAD`, '--', '.', ':!test', ':!evals', ':!README.md', ':!.claude', ':!pm').stdout.trim());
  if (!count) return null;
  const version = JSON.parse(readFileSync(manifest, 'utf8')).version;
  return `${plural(count, 'commit')} since ${version} not released`;
}

const cardsIn = (board, column) => board.columns.find((c) => c.name === column)?.cards ?? [];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const line = (c) => `#${c.id} ${c.title}`;

// What the start hook says: `message` for the user's screen, ending with the page's link
// so they can open it, and `context` for Claude. `url` and `today` are only overridden by the tests.
// extra: () => one more line for the end, or null; asked only in a project with a page.
export function startSummary(repo, { url = pageUrl(repo), today = localDate(), extra = null } = {}) {
  repo = resolve(repo);
  if (!isPmProject(repo)) {
    return existsSync(join(repo, 'NEXT_SESSION.md'))
      ? { message: `${basename(repo)} has a handoff note · say "catch me up"`, context: null }
      : null;
  }
  const read = (f) => (existsSync(join(repo, 'pm', f)) ? readFileSync(join(repo, 'pm', f), 'utf8') : '');
  const board = parseBoard(read('board.md'));
  const name = parsePlan(read('plan.md')).title ?? basename(repo);
  const decide = cardsIn(board, 'Needs your decision');
  const looks = cardsIn(board, 'Needs your look');
  const later = looks.filter((c) => isLater(c, 'Needs your look', today));
  const look = looks.filter((c) => !later.includes(c));
  const waiting = [decide.length && plural(decide.length, 'decision'), look.length && plural(look.length, 'look')].filter(Boolean);
  // Jobs only the user can do (#383) are said apart from what waits on an answer or a look.
  const hands = cardsIn(board, HANDS);
  const stands = [
    waiting.length ? `${waiting.join(' and ')} waiting on you` : hands.length ? '' : 'nothing waiting on you',
    hands.length ? handsCount(hands.length) : '',
  ].filter(Boolean).join(' · ');
  // A game's cards that went to Done on their check, without a look (#373): the user hears of
  // them in one line while they stay on the board's Done, its last 48 hours.
  const checked = cardsIn(board, 'Done').filter((c) => c.date?.label === 'checked' && c.date.value >= doneCutoff(today));
  const told = checked.length ? ` · done without your look: ${checked.map((c) => `#${c.id}`).join(', ')}` : '';
  let behind = null;
  try {
    behind = unreleased(repo);
  } catch {}
  const message = `${name} · ${stands}${behind ? ` · ${behind}` : ''}${told} · say "catch me up"${url ? ` · ${url}` : ''}`;

  const section = (title, cards) => (cards.length ? [`${title}:`, ...cards.map((c) => `- ${line(c)}`)] : []);
  const head = [
    digest(),
    '',
    `Board for ${name} (pm/board.md), read when this session started:`,
    ...section('Needs your decision', decide),
    ...section('Needs your look', look),
    ...(later.length ? ["Looks that can't happen yet (not waiting on the user):", ...later.map((c) => `- ${line(c)}, ${laterWhy(c)}`)] : []),
    ...(hands.length ? [`Your hands (jobs only the user can do, not a decision or look): ${handsLine(hands)}`] : []),
    ...section('Doing', cardsIn(board, 'Doing')),
    ...section('Done on its check, without a look (tell the user in one line at catchup)', checked),
    ...(behind ? [`Release: ${behind}; release them as a new version unless a card is still being built.`] : []),
  ];
  // The whole of Up next as a batch (#209): catchup says it, so the user knows how long it is.
  const events = readGuess(repo);
  const queued = cardsIn(board, 'Up next').length;
  const g = queued ? batchGuess(events, queued) : null;
  const upNextGuess = g ? `Up next, all ${queued} card${queued === 1 ? '' : 's'}: ${batchText(g, { clock: new Date() })} of building, from ${g.days} past days (soloagile guess --batch).` : '';
  const on = habitStates(repo).filter((h) => h.rule && h.on).map((h) => h.key);
  const offers = moments(repo);
  const more = extra?.();
  const tail = () => [
    '',
    ...(upNextGuess ? [upNextGuess] : []),
    ...(on.length ? [`Habits on: ${on.join(', ')}. What each asks: soloagile rules.`] : []),
    ...(on.includes('game') ? ['Game habit on: follow the soloagile:game skill. Nothing-to-see cards go to Done once their check passes, milestones are a week long and one at a time, small faults are fixed in the card that finds them.'] : []),
    ...(offers ? [offers] : []),
    'When the user greets you or asks where things stand ("catch me up", "what\'s next"), run the soloagile:catchup skill.',
    ...(more ? [more] : []),
  ];
  // Claude Code cuts a hook's text over 10,000 characters down to a short preview, rules and
  // all (#177). So the start text keeps under START_BUDGET: Up next is cut from the bottom
  // first, then the build times lose their example cards.
  const next = cardsIn(board, 'Up next').map((c) => `- ${line(c)}`);
  const fits = (lines) => lines.join('\n').length <= START_BUDGET;
  const build = (examples) => {
    for (let n = Math.min(next.length, UP_NEXT_SHOWN); n >= 0; n--) {
      const more = next.length - n;
      const shown = next.length ? ['Up next:', ...next.slice(0, n), ...(more ? [`…and ${more} more in Up next: soloagile board prints them`] : [])] : [];
      const lines = [...head, ...shown, ...tail(examples)];
      if (fits(lines) || (n === 0 && !examples)) return lines;
      if (n === 0) return null;
    }
  };
  const context = (build(true) ?? build(false)).join('\n');
  return { message, context };
}

// A page built by an older soloagile is rebuilt when a session starts in its project, so
// an update shows on the page without waiting for a card to move. An old page here means
// the plugin was updated, so every other project's old page on the home page is rebuilt
// too (#108). Returns whether it built.
const isOld = (repo) => {
  const by = builtBy(join(repo, 'pm', 'index.html'));
  return !by || compareVersions(by, VERSION) < 0;
};
// The other projects are rebuilt in a process of their own (#341, Fable's finding 7): with
// 43 projects the hook took far longer than a session start should, so it builds only its
// own page and leaves the rest to `soloagile build-old`, which runs on after the hook ends.
export function refreshOldPage(repo, { others = 'background' } = {}) {
  repo = resolve(repo);
  if (!isPmProject(repo) || !isOld(repo)) return false;
  buildProject(repo);
  if (onHome(repo)) {
    const root = projectsFolderOf(repo);
    if (others === 'now') refreshOthers(root, repo);
    else spawn(process.execPath, [CLI, 'build-old', root, repo], { detached: true, stdio: 'ignore' }).unref();
  }
  return true;
}

const CLI = fileURLToPath(new URL('../bin/soloagile', import.meta.url));

// Every old page in root but except's, then the home page: `soloagile build-old <root> <except>`.
export function refreshOthers(root, except) {
  buildAll(root, (other) => resolve(other) !== resolve(except) && existsSync(join(other, 'pm', 'index.html')) && isOld(other));
  buildHome({ root });
}

// The JSON a SessionStart hook prints, or null to print nothing.
export function sessionStartOutput(payload) {
  if (typeof payload?.cwd === 'string') {
    try {
      refreshOldPage(payload.cwd);
    } catch {}
  }
  // A tool installed since the user sorted theirs is offered once (#356).
  const fresh = () => {
    try {
      return offerNewTools();
    } catch {
      return null;
    }
  };
  // Commands hand themselves to the newest install, so an old window's skills are all that is
  // old. Not after a compaction: that comes in the middle of work, maybe in an away run.
  const old = payload?.source === 'compact' ? null : staleWindow();
  const stale = old && `This window loaded soloagile ${old.loaded}, and ${old.installed} is installed: commands already run the new one, but the skills are ${old.loaded}'s. Before any other work, tell the user to type /reload-plugins, or to open a new window.`;
  const extra = () => [stale, fresh()].filter(Boolean).join('\n') || null;
  const summary = typeof payload?.cwd === 'string' ? startSummary(payload.cwd, { extra }) : null;
  if (!summary) return null;
  if (old) summary.message += ` · this window has soloagile ${old.loaded}'s skills, not ${old.installed}'s: type /reload-plugins or open a new window`;
  // The weekly-cleanup habit: once a week, clear what can be made again, and say how much.
  try {
    if (isPmProject(payload.cwd) && habitOn(payload.cwd, 'weekly-cleanup')) {
      const said = weeklyCleanup(payload.cwd);
      if (said?.length) summary.message += ` · cleared ${said.length} old item${said.length === 1 ? '' : 's'}`;
    }
  } catch {}
  // After a plugin update, the Herdr add-ons, when installed, are brought level with it.
  try {
    const said = refreshHerdr();
    if (said) summary.message += ` · ${said}`;
  } catch {}
  return {
    systemMessage: summary.message,
    ...(summary.context && { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: summary.context } }),
  };
}

const HANDOFF = /^(NEXT_SESSION\.md|QUESTIONS\.md|pm\/[^/]+\.md)$/;

// Saving at session end is off until the user chooses it: an option asked when the plugin
// is installed, which Claude Code hands to the hook as CLAUDE_PLUGIN_OPTION_SAVE_AT_SESSION_END.
export const savesAtEnd = (env = process.env) => /^(true|1|yes)$/i.test(env.CLAUDE_PLUGIN_OPTION_SAVE_AT_SESSION_END ?? '');

// Commits the handoff files that changed, and nothing else, then pushes in the
// background. `push: false` lets the tests skip the push. Returns what it did.
export function commitHandoff(dir, { push = true } = {}) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  if (top.status !== 0) return { committed: [], reason: 'not a git repo' };
  const repo = top.stdout.trim();
  const gitDir = resolve(repo, git(repo, 'rev-parse', '--git-dir').stdout.trim());
  // Mid-merge or mid-rebase, a commit would land in the middle of it.
  if (['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD'].some((f) => existsSync(join(gitDir, f)))) {
    return { committed: [], reason: 'a merge or rebase is in progress' };
  }
  if (git(repo, 'symbolic-ref', '-q', 'HEAD').status !== 0) return { committed: [], reason: 'detached HEAD' };

  // -z keeps odd file names intact; --untracked-files=all lists a new pm/ file by file.
  const status = git(repo, 'status', '--porcelain', '-z', '--untracked-files=all', '--', 'NEXT_SESSION.md', 'QUESTIONS.md', 'pm');
  const files = status.stdout.split('\0').filter(Boolean).map((e) => e.slice(3)).filter((f) => HANDOFF.test(f));
  if (!files.length) return { committed: [], reason: 'nothing to save' };

  if (git(repo, 'add', '-A', '--', ...files).status !== 0) return { committed: [], reason: 'git add failed' };
  // Naming the files commits only them, even if other work is staged.
  const commit = git(repo, 'commit', '-q', '-m', 'Handoff saved at session end (automatic)', '--', ...files);
  if (commit.status !== 0) return { committed: [], reason: `git commit failed: ${commit.stderr.trim()}` };

  const upstream = git(repo, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}').status === 0;
  if (push && upstream) {
    // Claude Code gives exit hooks about 1.5 seconds, so the push runs on after we return.
    spawn('git', ['-C', repo, 'push', '-q'], { detached: true, stdio: 'ignore' }).unref();
  }
  return { committed: files, pushed: push && upstream };
}
