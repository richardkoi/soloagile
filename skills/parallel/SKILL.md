---
name: parallel
description: Build several cards at once — pick Up next cards that touch different files, give each its own helper working in its own copy of the code (a git worktree), then merge their work back, run the checks and move the cards. Use when the user says "build these in parallel", "use helpers", "several at once", or asks to speed up a run of independent cards.
argument-hint: "[optional: card numbers, e.g. \"#12 #14 #15\", or how many helpers]"
allowed-tools: Read, Glob, Grep, Agent, AskUserQuestion, Bash(soloagile board:*), Bash(soloagile card:*), Bash(soloagile set:*), Bash(soloagile cleanup:*), Bash(soloagile tests-first:*), Bash(soloagile fleet scan:*), Bash(soloagile fleet review:*), Bash(soloagile fleet milo:*), Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git merge:*), Bash(git worktree:*), Bash(git branch:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

The user wants cards built in parallel. Cards or count they named, if any: **$ARGUMENTS**

Board, without its finished cards: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" board 2>/dev/null || echo "no pm/board.md"`

Habits: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" set 2>/dev/null || echo "-"`

Working tree: !`git status --short --branch 2>/dev/null || echo "not a git repo"`

If there is no board, or this is not a git repo, say so in one line and stop. If the
habits above list `parallel-helpers` as `off`, say so (`soloagile set parallel-helpers on`
turns it on) and stop. If the working tree has uncommitted changes, ask the user whether
to commit them first: a helper starts from the last commit, so it won't see them.

**1. Choose the cards.** The ones the user named, or else Up next cards in board order
that are ready: a "done when", and a chosen approach if they are 3 points or more. Read
each card and the code to work out which files it will change. Two cards that would
change the same file go to the same helper, one after the other, or wait for a later
round. Once step 2's owns notes are written, `soloagile fleet clash <cards>` checks them:
exit 1 names the cards that share a file, and those go one after the other (#278). Four
helpers at most. Each helper's model fits its card (#316): a 1 or 2 point card's helper
runs on Sonnet (`model: "sonnet"`), a 3+ point or risky card's (logins, keys, payments,
deleting data) on Opus (`model: "opus"`); a group takes the model of its biggest card. Say
in one line which cards go together, each helper's model, and how long the run should take:
`soloagile guess --batch <cards> --helpers <helpers>`.

**2. Note who owns what.** On each card: `soloagile card note <n> "helper: owns <files>"`,
and move it to Doing. Only you change the board: helpers never touch `pm/`.

**3. Start one helper per group, all in one message**, with the Agent tool,
`isolation: "worktree"` and the model chosen in step 1, so each works in its own copy of the code on its own branch.
Give each helper everything it needs, since it starts without this conversation: the
card's full text, the files it owns and may change (and that it must not change any
other), the project's checks, and to commit its work on its branch with a message naming
the card. Tests come first (#309): before any code, it writes a test for each "done when"
and each `still works:` line (#320),
runs them to see them fail, and commits only those test files as `tests: #<n> <title>`.
Then it writes the code until they pass, without changing a test; a test that truly has to
change is said in its report, with why. No new package (#314): a dependency the project
doesn't have yet is added only when the card names it and why; otherwise the helper stops
before adding it and reports the package and what it was for. Ask it to report the branch,
what it changed, and its checks' result.

A helper that stopped for a package its card doesn't name: don't merge its branch; move the
card to Needs your decision with the question "add <package> for <what>?" and the options
"yes, add it" and "build it without", and go on with the others.

**4. Merge back, one helper at a time**, in board order. First
`soloagile tests-first <branch> --card <n>`: it checks the tests were committed first and
left alone since. When the helper's report says why a test changed, note that on the card
as `tests changed: <why>` before running it. Exit 1: don't merge that branch; note what it
said on the card, move the card to Needs your decision with the options "merge anyway" and
"send it back", and go on with the next branch. Then the security scan (#310):
`soloagile fleet scan <n> --branch <branch>` lists every changed line that touches keys,
tokens, .env, logins or permissions, and exits 1 when there is one. A hit doesn't stop the
merge: note it on the card (`security: <file:line> …`, one line each) and add it to the
reading list for the user, said in the run's last message. A card of 3 points or more,
or a risky one (logins, keys, payments, deleting data, or a scan hit), then gets one blind
review (#311): `soloagile fleet milo <n> --branch <branch>` gives Milo the card's done when,
the diff and the changed files whole (`soloagile fleet review <n> --branch <branch>` shows
that pack), and writes his findings to `pm/runs/<n>/review.md`. Check each finding once
against the code: fix a real one on the branch in one commit; note a wrong one on the card
(`milo: <finding>: not so, <why>`). No second review round: the checks decide the rest.
Then `git merge --no-ff <branch>`, and run the project's checks. A merge that conflicts, or checks that fail: stop merging
that branch (`git merge --abort`), note what happened on the card, and move it to Needs
your decision. For each card that merged and passed: write its `tested:` and `to look:`
lines and move it to Needs your look. One whose `to look:` line says nothing to see goes to Done
instead, unless the habits above list `nothing-to-see` as `off`: `soloagile card move <n> done
--nothing-to-see "<the check that passed>"`.

**Approved cards** are the ones in Doing with a line `approved <date>: waits for its merge and
checks`: the user has said yes, and only the merge is left. Merge their branches the same way,
one at a time, and don't ask for a second look: once the checks pass, `soloagile card move <n>
done --merged "<the check that passed>"`. Only when the merge changes what the user saw, such as
a conflict settled in favour of the other side, does it go back: say what changed in its `to
look:` line, then `soloagile card move <n> look`. When the merge or its checks fail, note why on
the card and leave it in Doing with its yes until that is fixed.

**5. Clear up**: remove each merged helper's worktree and branch (`git worktree remove`,
`git branch -d`); `soloagile cleanup` also clears merged worktrees later.

Finish with one line per card: merged and waiting for the user's look, or why not; then
the security reading list, file and line for each hit, if the scan found any.
