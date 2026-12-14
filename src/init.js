// `soloagile init`: gives a project its pm/ folder from starter/pm/, keeps the page out of
// git and all of pm/ out of Docker images, then builds the page. Never overwrites.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProject } from './build.js';
import { pageUrl, serverUrls } from './settings.js';

const STARTER = join(dirname(fileURLToPath(import.meta.url)), '..', 'starter', 'pm');

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Adds `line` to a list file such as .gitignore, unless it is already there.
export function ensureLine(file, line) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (text.split('\n').some((l) => l.trim() === line)) return false;
  writeFileSync(file, text + (text && !text.endsWith('\n') ? '\n' : '') + line + '\n');
  return true;
}

// Fills the starter placeholders. "This page" lists a page server's addresses. With no
// server the page is a file, whose path differs on every machine, so those links are
// dropped rather than committed.
function fill(text, name, date, [url, url2]) {
  text = text.replaceAll('{{name}}', name).replaceAll('{{date}}', date);
  const drop = [!url && /\{\{page\}\}|^## This page$/, !url2 && /\{\{page2\}\}/].filter(Boolean);
  text = text.split('\n').filter((l) => !drop.some((d) => d.test(l))).join('\n').trimEnd() + '\n';
  return text.replaceAll('{{page}}', url).replaceAll('{{page2}}', url2);
}

// Reads Claude never needs in a project (#324): .env files, a secrets/ folder and key files.
// Bare names match at any depth. Deny rules hold in every permission mode.
export const SECRET_DENY = ['Read(.env)', 'Read(.env.*)', 'Read(secrets/**)', 'Read(*.pem)', 'Read(*.key)', 'Read(id_rsa*)', 'Read(id_ed25519*)'];

// Adds the missing deny rules to <repo>/.claude/settings.json, keeping everything already
// there. Returns the rules added; a file that isn't JSON is left alone and refused.
export function denySecrets(repo) {
  const file = join(repo, '.claude', 'settings.json');
  let settings = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw new Error('.claude/settings.json is not JSON, so its secret deny rules were not added');
    }
  }
  const deny = settings.permissions?.deny ?? [];
  const add = SECRET_DENY.filter((r) => !deny.includes(r));
  if (!add.length) return [];
  settings.permissions = { ...(settings.permissions ?? {}), deny: [...deny, ...add] };
  mkdirSync(join(repo, '.claude'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  return add;
}

// What a project with history has (the init skill builds its page from these). A brief alone
// is a new project that came with its answers.
const HANDOFF = ['NEXT_SESSION.md', 'QUESTIONS.md', 'ROADMAP.md', 'TODO.md'];
// openspec init makes the folder, so only a change in it is history.
const hasChanges = (repo) => {
  const dir = join(repo, 'openspec', 'changes');
  return existsSync(dir) && readdirSync(dir).some((f) => f !== 'archive' && !f.startsWith('.'));
};
const INTERVIEW = join(dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'init', 'interview.md');

// The interview's text for a new project, or null for one with handoff files.
export const interviewFor = (repo) => (HANDOFF.some((f) => existsSync(join(repo, f))) || hasChanges(repo) ? null : readFileSync(INTERVIEW, 'utf8').trim());

export function initProject(repoPath, today = localDate()) {
  const repo = resolve(repoPath);
  const dir = join(repo, 'pm');
  const created = [];
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(STARTER)) {
    if (existsSync(join(dir, f))) continue;
    writeFileSync(join(dir, f), fill(readFileSync(join(STARTER, f), 'utf8'), basename(repo), today, serverUrls(repo)));
    created.push(`pm/${f}`);
  }
  if (ensureLine(join(repo, '.gitignore'), 'pm/index.html')) created.push('.gitignore: pm/index.html');
  if (ensureLine(join(repo, '.dockerignore'), 'pm/')) created.push('.dockerignore: pm/');
  try {
    if (denySecrets(repo).length) created.push('.claude/settings.json: no reading .env, secrets/ or key files');
  } catch (err) {
    created.push(`.claude/settings.json left alone (${err.message})`);
  }
  const { out, problems } = buildProject(repo);
  return { created, url: pageUrl(repo), out, problems };
}
