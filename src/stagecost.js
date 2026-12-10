// A card's build tokens for its row in pm/runs/costs.md (src/costs.js), counted from Claude
// Code's own logs: buildStart finds when the build began, buildTokens counts the tokens
// from then. The per-stage report of fleet runs went with the fleet (#349); the helper
// names below stay so old fleet runs' helpers are still kept apart from other cards.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { minute, parseHistory } from './history.js';
import { fileUsage, projectSlug } from './tokens.js';

const HELPERS = { 'soloagile:tobin': 'Tobin', 'soloagile:milo': 'Milo', 'soloagile:cora': 'Cora', 'soloagile:rufus': 'Rufus' };

const defaultDir = () => process.env.SOLOAGILE_CLAUDE_PROJECTS || join(homedir(), '.claude', 'projects');
const local = (at) => new Date(at.replace(' ', 'T')).getTime(); // a history.md minute, local time
const LANDED = ['Needs your look', 'Done'];
const readEvents = (root) => { try { return parseHistory(readFileSync(join(root, 'pm', 'history.md'), 'utf8')); } catch { return []; } };
const isFleet = (root, id) => existsSync(join(root, 'pm', 'runs', String(id), 'plan.md'));

// When card id's build began, for a landing at `at` (ms): its usage-start.json time, else its
// own last move before the landing's minute if that was to Doing, else (a card that went to
// Needs your look with no Doing move, as weatherglider's #1738 and #1759 did beside the fleet's
// #1705) the board's last move of any card before that minute. null when there is none.
export function buildStart(root, id, at, events = readEvents(root)) {
  try {
    const from = Date.parse(JSON.parse(readFileSync(join(root, 'pm', 'runs', String(id), 'usage-start.json'), 'utf8')).at);
    if (Number.isFinite(from)) return from;
  } catch {}
  const before = events.filter((e) => local(e.at) < local(minute(new Date(at))));
  const own = before.filter((e) => e.id === id).at(-1);
  if (own?.lane === 'Doing') return local(own.at);
  return before.length ? local(before.at(-1).at) : null;
}

// Did this session file run `soloagile card move <id> …`?
function moved(file, id) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { return false; }
  const re = new RegExp(`card move #?${id}(?!\\d)`);
  return text.split('\n').some((l) => l.includes('"tool_use"') && re.test(l));
}

// Card numbers a helper's description names: "Tobin builds #1733", "card 270".
const namedCards = (text) => [...String(text ?? '').matchAll(/(?:#|\bcard\s+)(\d+)\b/gi)].map((m) => Number(m[1]));

const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const fresh = (path, since) => { try { return statSync(path).mtimeMs >= since; } catch { return false; } };

// The tokens of card id's build, for its row in pm/runs/costs.md (#306): this project's logs
// (its fleet copies and helpers too) between from and to, each message once, leaving out
// another card's fleet run: a fleet copy named card-<other>, a helper naming only other cards,
// and the session that started such a helper, unless that session moved card id itself.
// null when the project has no log folder.
export function buildTokens(root, id, from, to, { projectsDir = defaultDir() } = {}) {
  const slug = projectSlug(root);
  const dirs = list(projectsDir).filter((e) => e.isDirectory() && (e.name === slug || e.name.startsWith(`${slug}--claude-worktrees-`)));
  if (!dirs.some((d) => d.name === slug)) return null;
  const msgs = new Map();
  for (const d of dirs) {
    const copy = d.name.match(/--claude-worktrees-card-(\d+)$/);
    if (copy && Number(copy[1]) !== id) continue;
    const dir = join(projectsDir, d.name);
    const skip = new Set();
    for (const s of list(dir).filter((e) => e.isDirectory())) {
      const sub = join(dir, s.name, 'subagents');
      const driver = join(dir, `${s.name}.jsonl`);
      for (const f of list(sub).filter((e) => e.name.endsWith('.meta.json'))) {
        let meta;
        try { meta = JSON.parse(readFileSync(join(sub, f.name), 'utf8')); } catch { continue; }
        const named = namedCards(meta?.description);
        if (!HELPERS[meta?.agentType] || !named.length || named.includes(id)) continue;
        skip.add(join(sub, f.name.replace(/\.meta\.json$/, '.jsonl')));
        if (!skip.has(join(dir, s.name)) && fresh(driver, from) && !moved(driver, id)) { skip.add(driver); skip.add(join(dir, s.name)); }
      }
    }
    const walk = (p) => {
      if (skip.has(p)) return;
      for (const e of list(p)) {
        const q = join(p, e.name);
        if (e.isDirectory()) walk(q);
        else if (e.name.endsWith('.jsonl') && !skip.has(q) && fresh(q, from)) for (const [k, m] of fileUsage(q, from, to)) msgs.set(k, m.tokens);
      }
    };
    walk(dir);
  }
  let total = 0;
  for (const n of msgs.values()) total += n;
  return total;
}

const HEAD = ['Stage', 'Input', 'Cache writes', 'Cache reads', 'Output', 'Total', 'Minutes'];

// The footnote for the main session's left-out turns: one line per normal build.
function leftOut(others) {
  const spans = new Map();
  for (const got of Object.values(others)) for (const o of got) spans.set(o.id, o);
  if (!spans.size) return [];
  const hm = (ms) => minute(new Date(ms)).slice(11);
  return [
    'The main session leaves out its turns while it built these cards normally (from their move to',
    "Doing, or with none the board's last move before it, to their landing); each has its own row in pm/runs/costs.md:",
    ...[...spans.values()].map((o) => `- #${o.id}, ${hm(o.from)} to ${hm(o.to)}`),
  ];
}
