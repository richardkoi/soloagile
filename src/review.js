// The checks the parallel skill runs on a helper's branch before it merges (#349, from the
// retired fleet): the security scan (scanCard), Milo's review pack and his blind review
// (reviewPack, runMilo), and the clash check of the files cards name (clash). A run's
// files live in pm/runs/<card>/, and the page shows each run's notes (writeRunPages).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard } from './board.js';

export const runDir = (repo, id) => join(resolve(repo), 'pm', 'runs', String(id));

const RISKY = [
  ['a key or token', /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(ghp|gho|github_pat|sk|xox[abp])[-_][A-Za-z0-9_]{10,}|\bnpm_[A-Za-z0-9]{36}\b/i, true],
  ['a key or token', /(?<![A-Za-z0-9])(api[_-]?key|_?auth[_-]?token|secret|token|bearer|private[_-]?key|client[_-]?secret|access[_-]?key)(?![A-Za-z0-9])/i],
  ['a .env file', /(^|[^\w.])\.env\b|\bprocess\.env\b|\bos\.environ\b|\bdotenv\b/],
  // Not session (#269): the word is all over this plugin's prose and tests ("Session flow").
  ['a login or password', /(?<![A-Za-z0-9])(password|passwd|login|auth|cookie|credential|oauth|jwt)(?![A-Za-z0-9])/i],
  ['a permission', /\b(chmod\w*|chown\w*|sudo|setuid|permissions?|allow(ed)?[-_ ]?tools|cors|access[-_ ]control)\b|\b(0o?)?777\b/i],
];

// Only code is scanned for the words (#269): comments and Markdown prose talk about tokens
// and logins without holding any. Comment syntax goes by file type: // and /* */ in the
// SLASH files, # (not #!) in the HASH files, <!-- --> in the HTML files, only /* */ in .css
// (CSS has no // comments, and url(//cdn...) is code; .scss has them and is a SLASH file). Any other file
// (.json, .txt, dotfiles like .npmrc, where // starts a real line) has no comments: every
// line is scanned. Only a line that is wholly a comment is skipped, or one inside a comment
// opened above; code after a closing */ or --> is scanned. A trailing # or // comment is cut
// only outside quotes (#275), so a # or // inside a string keeps the rest of the line, and
// // after a : (a URL) is code. In Markdown only fenced code is
// scanned. State is followed through added and context lines; the CLI scan reads the whole
// file as context, so a fence or comment opened far above is known. An extensionless file
// (bin/soloagile, a Dockerfile) is a HASH file unless its shebang, on line 1, runs node,
// deno or bun, which makes it a SLASH file.
const SLASH = /\.(js|mjs|cjs|ts|tsx|jsx|scss|c|h|cpp|go|rs|java|kt|swift)$/;
const HASH = /\.(sh|bash|zsh|py|rb|ya?ml|toml)$/;
const HTML = /\.(html?|xml|svg|vue)$/;
const CSS = /\.css$/;
const JS_SHEBANG = /^#!.*\b(node|deno|bun)\b/;
const MARKDOWN = /\.(md|markdown)$/i;
const BLOCK = { slash: ['/*', '*/'], css: ['/*', '*/'], html: ['<!--', '-->'] };

// slash, hash, html, css, or null for a file with no comment syntax known.
function syntax(file, st) {
  const name = file.slice(file.lastIndexOf('/') + 1);
  if (SLASH.test(name)) return 'slash';
  if (HASH.test(name) || /^(Dockerfile|Makefile)$/.test(name)) return 'hash';
  if (HTML.test(name)) return 'html';
  if (CSS.test(name)) return 'css';
  if (!name.includes('.')) return JS_SHEBANG.test(st.shebang ?? '') ? 'slash' : 'hash';
  return null;
}

// The part of a line to scan, or null for none; st carries the open fence or comment and
// the file's shebang.
function codePart(file, body, st) {
  const t = body.trim();
  if (MARKDOWN.test(file)) {
    const fence = t.match(/^(`{3,}|~{3,})/);
    if (fence && (!st.fence || fence[1][0] === st.fence[0])) {
      st.fence = st.fence ? null : fence[1];
      return null;
    }
    return st.fence ? body : null;
  }
  const lang = syntax(file, st);
  if (!lang) return body;
  // Inside a comment, or one opening the line: skip to its close, then scan what follows.
  const [opener, closer] = BLOCK[lang] ?? [];
  if (st.open || (opener && t.startsWith(opener))) {
    const start = st.open ? 0 : body.indexOf(opener) + opener.length;
    const end = body.indexOf(closer, start);
    st.open = end < 0;
    return end < 0 ? null : codePart(file, body.slice(end + closer.length), st);
  }
  if (lang === 'slash' && t.startsWith('//')) return null;
  if (lang === 'hash' && t.startsWith('#') && !t.startsWith('#!')) return null;
  return lang === 'html' || lang === 'css' ? body : cutTrailing(body, lang);
}

// A line with its trailing comment cut off (#275). The walk follows '…', "…" and `…`
// strings, with backslash escapes, so a # or // inside one is not a comment. In a hash file
// a # is a comment only at the start or after whitespace ($# and a#b are code, and so is a
// #! opening the line); in a slash file // is a comment unless it follows a : (a URL like
// http://x is code).
function cutTrailing(body, lang) {
  let quote = null;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (lang === 'hash' && c === '#' && (i === 0 || /\s/.test(body[i - 1])) && !(body[i + 1] === '!' && !body.slice(0, i).trim())) return body.slice(0, i);
    if (lang === 'slash' && c === '/' && body[i + 1] === '/' && body[i - 1] !== ':') return body.slice(0, i);
  }
  return body;
}

export function scanDiff(diff) {
  const hits = [];
  let file = null;
  let line = 0;
  let st = {};
  for (const text of diff.split('\n')) {
    const to = text.match(/^\+\+\+ (?:b\/)?(.+)$/);
    if (to) {
      file = to[1] === '/dev/null' ? null : to[1];
      // A changed file whose own name is risky is a hit even when its lines aren't.
      if (file && /(^|\/)(\.env[\w.-]*|[\w.-]*\.pem|[\w.-]*\.key|id_(rsa|ed25519)\w*|credentials[\w.]*)$/.test(file)) hits.push({ file, line: 0, text: file, why: 'a secret file' });
      st = {};
      continue;
    }
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) {
      line = Number(hunk[1]);
      st = { shebang: st.shebang };
      continue;
    }
    if (!file || text.startsWith('---')) continue;
    const added = text.startsWith('+');
    if (!added && (text.startsWith('-') || text.startsWith('\\'))) continue;
    const body = text.slice(1);
    if (line === 1 && body.startsWith('#!')) st.shebang = body;
    const code = codePart(file, body, st);
    if (added) {
      const why = RISKY.find(([, re, everywhere]) => (everywhere ? body : code) && re.test(everywhere ? body : code))?.[0];
      if (why) hits.push({ file, line, text: body.trim(), why });
    }
    line++;
  }
  return hits;
}

// The branch card-<n> was built on (#269): branch.card-<n>.fleetBase in git config when
// set and still there, otherwise the branch checked out in the main tree (the first
// worktree listed). A stored base that is gone (merged and deleted) falls back the same way.
export function cardBase(repo, id) {
  const cwd = resolve(repo);
  const set = spawnSync('git', ['config', '--get', `branch.card-${id}.fleetBase`], { cwd, encoding: 'utf8' });
  const stored = set.status === 0 ? set.stdout.trim() : '';
  if (stored && spawnSync('git', ['rev-parse', '--verify', '--quiet', `${stored}^{commit}`], { cwd }).status === 0) return stored;
  const list = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd, encoding: 'utf8' }).stdout ?? '';
  return list.split('\n\n')[0].match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? 'main';
}

// The change on card-<n> against the branch it came from, as a unified diff. context: 'all'
// gives each changed file whole as context (the scan's view, so a fence, comment or shebang
// far from the change is known); otherwise git's usual 3 lines.
// maxBuffer is there for the tests: a small one makes the whole-file diff overflow.
// branch: a parallel helper's branch, which isn't named card-<n> (#310).
export function cardDiff(repo, id, base = cardBase(repo, id), { context, maxBuffer = 64 * 1024 * 1024, branch = `card-${id}` } = {}) {
  const wide = context === 'all' ? ['-U1000000'] : [];
  const r = spawnSync('git', ['diff', ...wide, `${base}...${branch}`], { cwd: resolve(repo), encoding: 'utf8', maxBuffer });
  // An overflow can come back with status 0 and the output cut short, so error is checked too.
  if (r.error || r.status !== 0) throw new Error(`git diff ${base}...${branch}: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout;
}

// Milo's review pack (#268): the card's done when, the diff, and each changed file whole
// when it is short or not code, else each changed top-level block whole with line numbers.
// A three-line diff context hid the guard a line above a hunk, so most of his findings were
// "the code he couldn't see handles it". Still no title, plan, build notes or other files:
// files under the top-level pm/ (the board, run notes) are left out entirely, named only.
const WHOLE_LINES = 300;
const NOT_CODE = /\.(md|markdown|json|ya?ml|txt)$/i;
// A code file over 300 lines or 60 KB gives its changed blocks whole, whatever their size; a
// non-code one gives its changed regions with this many lines either side. Over 120 KB in
// all, the pack drops the code in full for the diff alone; when even the diff is over 120 KB,
// it gives each file's --stat line instead, and says the change is too big for a blind review.
const AROUND = 20;
const REGIONS_ONLY = 60 * 1024;
const PACK_MAX = 120 * 1024;
// A top-level block starts at column 0 on a line that isn't blank, a closing bracket, a
// closing keyword (shell's fi, done and esac, Ruby's and Lua's end), a comment or a decorator.
// Comment and @decorator lines at column 0 directly above a start belong to it, as do a
// /** comment's " * " lines; an indented comment belongs to the body it sits in.
// Language-blind on purpose.
const CLOSER = /^(?:fi|done|esac|end)\b(?!\s*=(?!=))/;
const attaches = (line) => /^(?:\/\/|#|\/\*|--|@| \*)/.test(line);
const starts = (line) => /^[^\s})\]]/.test(line) && !CLOSER.test(line) && !attaches(line);

// The new side's changed line numbers, from a -U0 diff of one file. A pure deletion marks
// the lines either side of where it was.
function changedLines(diff) {
  const lines = new Set();
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const at = Number(m[1]);
    const count = m[2] == null ? 1 : Number(m[2]);
    if (count) for (let i = 0; i < count; i++) lines.add(at + i);
    else lines.add(Math.max(at, 1)).add(at + 1);
  }
  return [...lines].sort((a, b) => a - b);
}

// Sorts 1-based ranges [a, b] and merges those that touch or overlap.
const mergeRanges = (ranges) => {
  const merged = [];
  for (const r of ranges.sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
};

// The 1-based ranges [a, b] of the top-level blocks holding the changed lines, merged when
// they touch or overlap.
export function blockRanges(lines, changed) {
  const n = lines.length;
  const blockStart = (i) => {
    // i is 0-based; back over comment and decorator lines directly above the start.
    while (i > 0 && attaches(lines[i - 1])) i--;
    return i;
  };
  const ranges = [];
  for (const line of changed) {
    let at = Math.min(Math.max(line, 1), n) - 1;
    // A changed comment or decorator line directly above a block start belongs to that block.
    let below = at;
    while (below < n && attaches(lines[below])) below++;
    if (below > at && below < n && starts(lines[below])) at = below;
    let s = at;
    while (s > 0 && !starts(lines[s])) s--;
    s = starts(lines[s]) ? blockStart(s) : 0;
    let e = at + 1;
    while (e < n && !starts(lines[e])) e++;
    e = e < n ? blockStart(e) : n; // the line before the next block's start, comments and all
    while (e - 1 > at && !lines[e - 1].trim()) e--;
    ranges.push([s + 1, Math.max(e, at + 1)]);
  }
  return mergeRanges(ranges);
}

// The 1-based ranges [a, b] of each changed line with AROUND lines either side, merged.
const regionRanges = (n, changed) =>
  mergeRanges(changed.map((l) => [Math.max(1, l - AROUND), Math.min(n, l + AROUND)]));

// A fence longer than any run of backticks in the text, so a Markdown file can't close it.
// A loop, not a spread into Math.max: a long file can have more runs than a call takes.
const fenced = (text) => {
  let longest = 2;
  for (const m of text.matchAll(/`+/g)) if (m[0].length > longest) longest = m[0].length;
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}\n${text}${text.endsWith('\n') ? '' : '\n'}${ticks}`;
};

// base: the branch card-<n> was built on, as the scan uses (cardBase, #269), not a fixed 'main'.
// branch: a parallel helper's branch, which isn't named card-<n> (#311).
export function reviewPack(repo, id, base = cardBase(repo, id), { branch = `card-${id}` } = {}) {
  const root = resolve(repo);
  const card = parseBoard(readFileSync(join(root, 'pm', 'board.md'), 'utf8')).columns.flatMap((c) => c.cards).find((c) => c.id === id);
  if (!card) throw new Error(`#${id} isn't on the board`);
  const doneWhen = card.details.filter((d) => /^done when:/i.test(d));
  if (!doneWhen.length) throw new Error(`#${id} has no done when`);
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
    return r.stdout;
  };
  const range = `${base}...${branch}`;
  const notPm = ['--', '.', ':(exclude)pm/']; // only the top-level pm/, from the repo's root
  // --raw gives each entry's modes ("…:100644 100755 <old> <new> M", then its path); -z
  // keeps odd file names unquoted; --no-renames shows a move as a deletion and an addition.
  const raw = git('diff', '--no-renames', '--raw', '-z', range).split('\0').filter(Boolean);
  // numstat -z: "<added>\t<deleted>\t<path>"; "-\t-" for a binary file.
  const counts = new Map(git('diff', '--no-renames', '--numstat', '-z', range).split('\0').filter(Boolean).map((l) => {
    const [added, deleted, ...path] = l.split('\t');
    return [path.join('\t'), `${added}\t${deleted}`];
  }));
  const parts = [];
  let deleted = 0;
  const underPm = [];
  for (let i = 0; i < raw.length; i += 2) {
    const [, newMode, , , kind] = raw[i].split(' ');
    const path = raw[i + 1];
    if (path.startsWith('pm/')) {
      underPm.push(path); // the board and run notes, deleted or not: named, never shown
      continue;
    }
    if (kind === 'D') {
      deleted++; // a deleted file is only in the diff
      continue;
    }
    if (newMode === '160000') {
      parts.push(`### ${path} (submodule, not shown)`);
      continue;
    }
    const count = counts.get(path);
    if (count === '-\t-') {
      parts.push(`### ${path} (binary, not shown)`);
      continue;
    }
    if (kind !== 'A' && count === '0\t0') {
      parts.push(`### ${path} (mode change only)`);
      continue;
    }
    let text;
    try {
      text = git('show', `${branch}:${path}`);
    } catch {
      parts.push(`### ${path} (git show can't print it, not shown)`);
      continue;
    }
    const lines = text.split('\n');
    if (text.endsWith('\n')) lines.pop();
    const big = Buffer.byteLength(text) > REGIONS_ONLY;
    if (!big && lines.length <= WHOLE_LINES) {
      parts.push(`### ${path} (whole file)\n${fenced(text)}`);
      continue;
    }
    const changed = changedLines(git('diff', '-U0', range, '--', path));
    const ranges = NOT_CODE.test(path) ? regionRanges(lines.length, changed) : blockRanges(lines, changed);
    for (const [a, b] of ranges) {
      const width = String(b).length;
      const body = lines.slice(a - 1, b).map((l, k) => `${String(a + k).padStart(width)}  ${l}`).join('\n');
      parts.push(`### ${path} lines ${a}-${b}\n${fenced(`${body}\n`)}`);
    }
  }
  // An empty part says which of the two reasons holds (a binary, submodule or mode change
  // is listed by name, so only deleted files and files under pm/ leave nothing to show).
  const none = deleted && underPm.length
    ? 'None: the change only deletes files, which are in the diff alone, and touches files under pm/, which are left out of the pack.'
    : underPm.length
      ? 'None: the change only touches files under pm/, which are left out of the pack.'
      : deleted
        ? 'None: the change only deletes files, so they are in the diff alone.'
        : 'None: the change has no files.';
  const kb = (bytes) => Math.round(bytes / 1024);
  const doneWhenPart = `## Done when\n\n${doneWhen.join('\n')}`;
  const leftOut = underPm.length ? [`Left out of the pack: ${underPm.join(', ')}`] : [];
  const head = [doneWhenPart, `## The change\n\n${fenced(git('diff', range, ...notPm))}`];
  let pack;
  if (Buffer.byteLength(head.join('\n\n')) > PACK_MAX) {
    // Even the diff is too big: each file's stat line, and a note for Orla's report.
    const stat = git('diff', '--stat=1000', range, ...notPm);
    const note = `Too big for a blind review: the done when and the diff alone would be ${kb(Buffer.byteLength(head.join('\n\n')))} KB, over 120 KB, so here is each changed file's line from git diff --stat.`;
    pack = [doneWhenPart, `## The change\n\n${note}\n\n${fenced(stat)}`, ...leftOut].join('\n\n');
  } else {
    pack = [...head, ...leftOut, `## Changed code in full\n\n${parts.join('\n\n') || none}`].join('\n\n');
    if (Buffer.byteLength(pack) > PACK_MAX) {
      const note = `Left out: with the changed code in full the pack would be ${kb(Buffer.byteLength(pack))} KB, over 120 KB, so Milo has the diff alone.`;
      pack = [...head, ...leftOut, `## Changed code in full\n\n${note}`].join('\n\n');
    }
  }
  const bytes = Buffer.byteLength(pack);
  return `${pack}\n\nSize: ${bytes} bytes (${kb(bytes)} KB) above this line.`;
}

// The CLI scan (#269): the whole-file diff, or, when that fails (too big for maxBuffer),
// git's plain 3-line diff, with narrow: true so the scan's first line says so.
export function scanCard(repo, id, base = cardBase(repo, id), { maxBuffer, branch } = {}) {
  try {
    return { hits: scanDiff(cardDiff(repo, id, base, { context: 'all', maxBuffer, branch })), narrow: false };
  } catch {
    return { hits: scanDiff(cardDiff(repo, id, base, { branch })), narrow: true };
  }
}

// base, when given, is named in the first line: the branch the change was compared against.
// narrow: the scan read the 3-line diff, not whole files, which the first line says too.
export const scanText = (id, hits, base, { narrow } = {}) => {
  const change = `soloagile: #${id}'s change${base ? ` against ${base}` : ''}${narrow ? ' (read as a 3-line diff: the whole-file diff failed, so a comment or fence opened far above may be missed)' : ''}`;
  return hits.length
    ? [`${change} has ${hits.length} line${hits.length === 1 ? '' : 's'} to read for security:`, ...hits.map((h) => `  ${h.file}:${h.line}  ${h.why}: ${h.text.slice(0, 120)}`)].join('\n')
    : `${change} touches no keys, tokens, .env, logins or permissions: no security list needed`;
};

// After the user's look (#240). merge: the user said yes, so card-<n> is merged into the
// branch checked out in the main tree, and its copy and branch go. sendBack: the card
// returns to Build, so the files from Build on are removed and the next run resumes there,
// keeping plan.md. drop: the work goes, copy, branch and run files with it.

const RUN_PARTS = [['Plan', 'plan.md'], ['Design', 'design.md', 'No screen in this card, so no design.'], ['Build', 'build.md'], ['Blind review', 'review.md'], ['Verdicts', 'verdicts.md'], ['Security list', 'security-list.md', 'No hits in the scan, so none was needed.'], ['Picture check', 'picture-check.md', 'No screen in this card, so no pictures to check.'], ['Report', 'report.md']];
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function runPageHtml(id, files, toHtml) {
  const parts = RUN_PARTS.map(([heading, file, quiet]) => {
    const text = files[file];
    const body = text != null ? toHtml(text.replace(/^# .*\n+/, '')) : `<p class="none">${quiet && files['report.md'] != null ? quiet : "Didn't run."}</p>`;
    return `<section><h2>${heading}</h2>${body}</section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>#${id} fleet run</title>
<style>
:root { color-scheme: dark; --bg: #0D100D; --surface: #161A15; --line: #2A2E26; --text: #E8E0CE; --muted: #A8A18E; }
@media (prefers-color-scheme: light) { :root { color-scheme: light; --bg: #F5EDE0; --surface: #FBF6EF; --line: #E4D8C4; --text: #1A1210; --muted: #554C40; } }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 24px; margin: 0 0 16px; }
section { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 4px 16px 12px; margin: 0 0 16px; overflow-wrap: anywhere; }
h2 { font-size: 18px; margin: 12px 0 8px; }
h3 { font-size: 16px; }
pre, code { font-size: 14px; }
pre { overflow-x: auto; background: var(--bg); padding: 8px; border-radius: 8px; }
.none { color: var(--muted); }
</style></head>
<body><main>
<h1>Fleet run · #${id}</h1>
${parts}
</main></body></html>
`;
}

// Writes every run's page; returns the card numbers that have one, for the pop-ups.
export function writeRunPages(pmDir, toHtml) {
  const runs = join(pmDir, 'runs');
  if (!existsSync(runs)) return [];
  const ids = [];
  for (const id of readdirSync(runs).filter((d) => /^\d+$/.test(d))) {
    const files = {};
    for (const [, file] of RUN_PARTS) if (existsSync(join(runs, id, file))) files[file] = readFileSync(join(runs, id, file), 'utf8');
    if (!Object.keys(files).length) continue;
    mkdirSync(join(pmDir, 'docs'), { recursive: true });
    writeFileSync(join(pmDir, 'docs', `run-${id}.html`), runPageHtml(id, files, toHtml));
    ids.push(Number(id));
  }
  return ids;
}

// Which cards may run side by side (#278): on M40 every parallel card clashed at merge.
// A card's files are the paths in backticks under its run's plan.md "## Files…" heading,
// or else the paths on its "helper: owns …" note (the parallel skill's). Cards that share a
// file run one after the other. Returns { files: Map id → [paths], shared: [{ a, b, files }] }.
const FILE_TYPE = /^[\w./-]*\.(md|js|mjs|cjs|ts|tsx|jsx|json|py|gd|tscn|html|css|sh|yml|yaml|toml|txt|go|rs|c|h|cpp|svelte|vue|sql)$/i;

export function cardFiles(repo, id) {
  const root = resolve(repo);
  const plan = join(root, 'pm', 'runs', String(id), 'plan.md');
  if (existsSync(plan)) {
    const section = readFileSync(plan, 'utf8').split(/^## /m).find((part) => /^Files\b/i.test(part));
    if (section) {
      // a path has a slash or ends in a file type; main.title.away or Menu.row_key is code, not a file
      const paths = [...section.matchAll(/`([^`\s]+)`/g)].map((m) => m[1])
        .filter((p) => /^[\w.\/-]+$/.test(p) && (p.includes('/') || FILE_TYPE.test(p)));
      if (paths.length) return [...new Set(paths)];
    }
  }
  const card = parseBoard(readFileSync(join(root, 'pm', 'board.md'), 'utf8')).columns.flatMap((c) => c.cards).find((c) => c.id === id);
  const owns = card?.details.find((d) => /^helper: owns /.test(d));
  if (owns) return [...new Set(owns.replace(/^helper: owns /, '').split(/,\s*|\s+and\s+/).map((p) => p.trim().replace(/[`.]$/, '').replace(/^`/, '')).filter(Boolean))];
  throw new Error(`#${id} names no files: no plan.md files section and no "helper: owns" note`);
}

export function clash(repo, ids) {
  const files = new Map(ids.map((id) => [id, cardFiles(repo, id)]));
  const shared = [];
  ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => {
    const both = files.get(a).filter((f) => files.get(b).includes(f));
    if (both.length) shared.push({ a, b, files: both });
  }));
  return { files, shared };
}

export const clashText = ({ files, shared }) => [
  ...[...files].map(([id, paths]) => `#${id}: ${paths.join(', ')}`),
  ...(shared.length
    ? shared.map(({ a, b, files: both }) => `#${a} and #${b} share ${both.join(', ')}: one after the other, not side by side`)
    : ['no two share a file: they can run side by side']),
].join('\n');

// Milo's blind review run as its own claude process (#277): the pack goes in on his
// input straight from reviewPack, so Orla never retypes or trims it. He gets no tools, no
// MCP servers, no user or project settings (so no hooks, plugins or CLAUDE.md), and an
// empty folder to run in; his system prompt is agents/milo.md's body. Round 1 writes
// review.md, a later round adds its reply under "## Round <r>". Returns his reply.
export function runMilo(repo, id, { round = 1, claude = process.env.SOLOAGILE_CLAUDE || 'claude', branch } = {}) {
  const pack = reviewPack(repo, id, undefined, { branch });
  const agent = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'agents', 'milo.md'), 'utf8');
  const prompt = agent.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  const empty = mkdtempSync(join(tmpdir(), 'soloagile-milo-'));
  let r;
  try {
    r = spawnSync(claude, ['-p', '--model', 'sonnet', '--tools', '', '--strict-mcp-config', '--no-session-persistence',
      '--setting-sources', 'local', '--system-prompt', prompt], { cwd: empty, input: pack, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
  if (r.error) throw new Error(`Milo's run didn't start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`Milo's run failed (exit ${r.status}): ${(r.stderr || r.stdout).trim()}`);
  const reply = r.stdout.trim();
  if (!reply) throw new Error("Milo's run gave no reply");
  const dir = runDir(repo, id);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'review.md');
  if (round > 1 && existsSync(file)) writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}\n\n## Round ${round}\n\n${reply}\n`);
  else writeFileSync(file, `${reply}\n`);
  return reply;
}
