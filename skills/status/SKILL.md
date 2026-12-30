---
name: status
description: Where the work stands right now, in one short answer — what is being built, what comes next, when the next build is ready and what is blocked. Use when the user says "status", "status report", "eta", "how long left" or "when is it ready". Not "catch me up", which starts a session.
argument-hint: "[optional: a card, e.g. \"#12\"]"
allowed-tools: Bash(soloagile status:*), Bash(soloagile card show:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

The user wants to know where things stand. What they asked about, if anything: **$ARGUMENTS**

!`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" status 2>/dev/null || echo "no pm/board.md"`

Say those four lines in the chat, in plain words, and nothing more: now, next, when the next
build is ready, and what's blocked. For "eta" or "how long left", start with the time.
- Don't read the board or run other commands: the lines above are the answer. Only for a card
  the user named that isn't in them, run `soloagile card show <number>`.
- If you know something the board doesn't, such as a test run still going or a build that
  failed, add it in one line.
- With no board, say so in one line, and say what you are doing now.

Then go on with the work in hand. This is an answer, not a stop: ask nothing.
