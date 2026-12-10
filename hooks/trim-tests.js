#!/usr/bin/env node
// Long test output is cut to its last 100 lines (#323): a PreToolUse hook on Bash. A plain
// test command (node --test, pytest, npm test, make test and their kin, with arguments but no
// pipe, redirect, && or ;) is rewritten to keep only the last 100 lines, its exit code kept by
// pipefail. Anything else is left alone, so a command can still show its whole output, and a
// test chained to a commit (`node --test && git commit`) is never touched. No permission
// decision is given: the rewritten command goes through the usual checks. No imports, so it
// starts fast: it runs before every Bash call.
export const KEEP = 100;
const PLAIN = /^\s*(node\s+--test|npm\s+(run\s+)?test|pnpm\s+(run\s+)?test|yarn\s+test|pytest|python3?\s+-m\s+pytest|make\s+test|cargo\s+test|go\s+test)(\s+[^|;&<>`$()\n]*)?\s*$/;

export const isPlainTest = (command) => PLAIN.test(String(command ?? ''));
export const trimmed = (command) => `set -o pipefail; ${command.trim()} 2>&1 | tail -n ${KEEP}`;

export function rewrite(input) {
  if (input?.tool_name !== 'Bash' || !isPlainTest(input.tool_input?.command)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      updatedInput: { ...input.tool_input, command: trimmed(input.tool_input.command) },
      additionalContext: `soloagile kept the test run's last ${KEEP} lines; its exit code is the test command's. For the whole output, pipe it yourself (… 2>&1 | cat).`,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let text = '';
  process.stdin.on('data', (d) => (text += d));
  process.stdin.on('end', () => {
    try {
      const out = rewrite(JSON.parse(text));
      if (out) process.stdout.write(JSON.stringify(out));
    } catch {} // not hook JSON: nothing to do
    process.exit(0);
  });
}
