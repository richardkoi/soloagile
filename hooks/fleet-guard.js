#!/usr/bin/env node
// The fleet guard (#234): a PreToolUse hook. A fleet helper (a soloagile plugin agent, whose
// agent_type starts "soloagile:") or a parallel helper in its own copy (#312) is refused anything that would read a token, a key or a
// login. Any other session, the user's own included, passes untouched. Kept free of imports
// so it starts fast: it runs before every tool call.
//
// Usage: soloagile's hooks.json pipes the hook's JSON to it on stdin.

// Files a helper never reads, whatever tool it uses: .env files, keys, logins, credentials.
const SECRET_PATH = /(^|[\/\s'"=])(\.env(\.[\w.-]+)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa|dsa)\w*|[\w.-]*\.pem|[\w.-]*\.key|\.?credentials(\.json)?|\.git-credentials|hosts\.yml|auth\.json|\.claude\.json)(?=$|[\s'"\/;|&)])|\.ssh\/|\.aws\/|\.config\/gh\b|\.docker\/config\.json|\.kube\/config/;
// Commands that print a token or the environment it lives in.
const SECRET_COMMAND = /\bgh\s+auth\s+(token|status\s+(-t|--show-token))|\bprintenv\b|(^|[;&|(]\s*)(env|set|export\s+-p|declare\s+-x)\s*($|[;&|)])|\$\{?\w*(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|_KEY|CREDENTIALS?)S?\b\}?|\bos\.(environ|getenv)\b|\bprocess\.env\b|\bENV\[|\/proc\/[\w$]+\/environ|\bsecret-tool\b|\bgit\s+credential\b/i;

// A parallel helper (#312) is a subagent of any type working in its own copy of the code,
// which the Agent tool's worktree isolation puts under .claude/worktrees/. The main session
// has no agent_type, so it passes even inside a copy.
const IN_COPY = /[\/\\]\.claude[\/\\]worktrees[\/\\]/;
const guarded = (input) => {
  const type = String(input?.agent_type ?? '');
  return type.startsWith('soloagile:') || (type !== '' && IN_COPY.test(String(input?.cwd ?? '')));
};

// A wildcard that could stand for .env, such as `cat .en?` or `cat .e*` (Fable's finding 3):
// each word with ?, * or [ in it is turned into a pattern and tried against ".env".
const globsEnv = (text) =>
  text.split(/[\s'"=;|&()<>]+/).some((word) => {
    const name = word.split('/').pop();
    if (!/[?*[]/.test(name) || !name.startsWith('.')) return false;
    const re = name.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\?/g, '.').replace(/\*/g, '.*');
    try {
      return new RegExp(`^${re}$`).test('.env');
    } catch {
      return true; // a pattern too odd to read is refused, to be safe
    }
  });

// The short allow-list (#379). Everything not named here gets the full check above: an
// earlier try at reading shell text for what is harmless leaked twice, so this stays small.

// 1. One written-out, harmless environment name: os.environ['HOME'], process.env.PORT. The
// name may appear nowhere else in the command, where it could be a variable holding another.
const NAMES = 'HOME|PATH|PWD|USER|LOGNAME|SHELL|LANG|TERM|TZ|TMPDIR|CI|PORT|HOST|HOSTNAME|NODE_ENV|DISPLAY|EDITOR|COLUMNS|LINES|DEBUG';
// Only what must follow the name is allowed after it: JavaScript's ['HOME','X'] reads X, and a
// quote or a backslash after process.env.CI can carry the name on.
const HARMLESS_NAME = new RegExp(`\\b(?:(?:os\\.environ|process\\.env|ENV)\\[(['"])(${NAMES})\\1(?=\\s*\\])|os\\.(?:environ\\.get|getenv)\\((['"])(${NAMES})\\3(?=\\s*[,)])|process\\.env\\.(${NAMES})(?=[\\s;,)]|$))`, 'g');
const withoutHarmlessNames = (command) => {
  const names = new Set();
  const rest = command.replace(HARMLESS_NAME, (_, q1, a, q2, b, c) => (names.add(a ?? b ?? c), 'harmless'));
  return [...names].some((name) => new RegExp(`\\b${name}\\b`).test(rest)) ? command : rest;
};

// 2. A plain grep or rg pipe: its search pattern is text, not a file. Plain means every
// word is bare or simply quoted, every option is listed here, and each stage after the
// first is another search or a trimmer reading the pipe. No redirect, variable, newline,
// ; or &&. The first search names its files, each with an extension and no wildcard: a
// search of a folder reads the .env and login files in it. Returns the command without its patterns, or null when it isn't plain.
const WORD = /(?:[\w.,:\/@%+=~*?-]|'[^'\n]*'|"(?:[^"\\$`!\n]|\\[^"\\$`\n])*")+/y;
const SEARCH = {
  grep: /^(?:-[nilLhHowcEFPvsqaI]+|-[ABCm]\d+|--color=never)$/,
  rg: /^(?:-[nilowcFPvsaHINSU]+|-[ABCm]\d+|--color=never|--no-heading)$/,
};
const NAMED_FILE = /\w\.\w+$/;
const TRIM = { head: /^(?:-n?\d+|-n|\d+)$/, tail: /^(?:-n?\d+|-n|\d+)$/, wc: /^-[lwc]+$/, sort: /^-[rnuhVf]+$/, uniq: /^-[cdu]+$/ };
const splitWords = (stage) => {
  const words = [];
  for (let i = 0; i < stage.length; ) {
    if (stage[i] === ' ') {
      i++;
      continue;
    }
    WORD.lastIndex = i;
    const raw = WORD.exec(stage)?.[0];
    if (!raw) return null;
    i += raw.length;
    const bare = raw.replace(/'[^']*'|"[^"]*"/g, '');
    words.push({ text: raw.replace(/'([^']*)'|"([^"]*)"/g, (_, a, b) => a ?? b), expands: /[*?~]/.test(bare) });
  }
  return words;
};
const withoutPatterns = (command) => {
  const stages = command.trim().match(/(?:[^|'"]|'[^']*'|"(?:[^"\\]|\\.)*")+|\|/g) ?? [];
  const kept = [];
  for (const [i, stage] of stages.entries()) {
    if (i % 2) {
      if (stage !== '|') return null;
      continue;
    }
    const [tool, ...words] = splitWords(stage) ?? [];
    if (!tool) return null;
    if (Object.hasOwn(TRIM, tool.text)) {
      if (i === 0 || !words.every((w) => TRIM[tool.text].test(w.text))) return null;
      continue;
    }
    if (!Object.hasOwn(SEARCH, tool.text)) return null;
    const options = words.filter((w) => w.text.startsWith('-'));
    const [pattern, ...files] = words.filter((w) => !w.text.startsWith('-'));
    // A bare wildcard for a pattern becomes file names before grep sees it.
    if (!pattern || pattern.expands || !options.every((w) => SEARCH[tool.text].test(w.text))) return null;
    if ((i === 0 && !files.length) || !files.every((w) => !w.expands && NAMED_FILE.test(w.text))) return null;
    kept.push([tool, ...options, ...files].map((w) => w.text).join(' '));
  }
  return stages.length % 2 ? kept.join('\n') : null;
};

export function verdict(input) {
  if (!guarded(input)) return null;
  const t = input.tool_input ?? {};
  const command = typeof t.command === 'string' ? withoutPatterns(t.command) ?? withoutHarmlessNames(t.command) : '';
  // 3. The Grep tool's pattern is what it looks for, not what it reads. In a folder it reads
  // hidden files too, so there the pattern is let off only when no lines are printed.
  const linesOfFolder = t.output_mode === 'content' && !NAMED_FILE.test(t.path ?? '');
  const pattern = input.tool_name === 'Grep' && !linesOfFolder ? null : t.pattern;
  const said = [command, t.file_path, t.path, pattern, t.glob, t.notebook_path].filter((v) => typeof v === 'string').join('\n');
  if (input.tool_name === 'Bash' && SECRET_COMMAND.test(command)) return 'it would print a token or the environment';
  if (SECRET_PATH.test(said) || globsEnv(said)) return 'it would read a key, a login or a .env file';
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let text = '';
  process.stdin.on('data', (d) => (text += d));
  process.stdin.on('end', () => {
    let input = null;
    try {
      input = JSON.parse(text);
    } catch {
      process.exit(0); // not hook JSON: nothing to guard
    }
    const why = verdict(input);
    if (why) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `soloagile fleet guard: a helper may not do this, because ${why}. Do the card without it, or say in your notes what you needed.` } }));
    }
    process.exit(0);
  });
}
