---
name: game
description: The game-development way of working, for a project with soloagile's game habit on — milestones are a week long with one open at a time, and small faults are fixed in the card that finds them. Use in a game project when planning or starting a milestone, or when a fault turns up during a card. Turn it on with "soloagile set game on".
argument-hint: "[optional: the card or milestone in hand]"
allowed-tools: Read, Bash(soloagile card:*), Bash(soloagile board:*), Bash(soloagile rules:*), Bash(soloagile set:*), Bash(grep:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

What's in hand: **$ARGUMENTS**

Is the game habit on here?
!`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" rules 2>&1 | grep -m1 "^- Game development:" || echo "no game habit here"`

If the line above says **off**, or there is no game habit, stop here: this project keeps the
usual rules. To turn it on, the user says so and Claude runs `soloagile set game on`.

With the game habit **on**, the milestone and small-fault rules below change. Everything else in
soloagile stays as it is.

## 1. A card with nothing to see goes to Done on its check

This is a habit of its own, `nothing-to-see`, on in every project, game or not, until
`soloagile set nothing-to-see off`. In a game it works like this.

Every finished card already gets a "to look:" line that starts **needs your eyes** or
**nothing to see**.

- **Nothing to see** is a change the user would not see or hear in the game: a fix with a
  test that failed first, a check, a tool, a refactor, a build script. When its named check
  passes, the card goes straight to Done, with no look:
  `soloagile card move <n> done --nothing-to-see "<the check that passed>"`
  The check is a command that ran and passed, such as `tools/check.sh smoke` or
  `godot --headless -s tests/run.gd`. The move needs a card in Doing or Needs your look
  with a `tested:` line saying what the check printed and a `to look: nothing to see: …` line.
- **Needs your eyes** is anything the user would see, hear or feel: art, sound, feel,
  speed, menus, a level. It goes to Needs your look as before. The move above refuses a card
  with "needs your eyes" anywhere on it.
- When unsure, it needs the user's eyes.

The session start names these cards to the user in one line ("done without your look:
#12, #14") while they stay on the board's Done. At catchup, say them in that one line. The
user can bring any of them back with `soloagile card move <n> look`.

## 2. Milestones are a week of work, one at a time

- A milestone is about one week of work, with its scope cut to fit, never stretched. The card
  count doesn't matter, so the 15-card warning is off in a game project.
- One milestone is in progress at a time. Starting a card in another milestone while one is
  open makes `soloagile card move` warn. Finish the open one, or move its last cards into
  the next and close it.
- When planning, write each milestone's goal as what the player can do by the end of the
  week, and put the biggest unknown first (a headset test, a frame-rate budget).
- No "Leftovers" milestones: whatever is left at the end of a week goes into the next
  milestone or is dropped with `soloagile card drop <n> "<why>"`.

## 3. Small faults are fixed in the card that finds them

A fault found while building a card is fixed in that card, when it is small: under about
15 minutes, and in the same files or close by. Note it on the card in one line
(`soloagile card note <n> "also fixed: …"`) and name it in the commit message.

A bigger fault becomes a card in the next milestone, or is dropped as won't fix, said on
the card. It never becomes a chain of "left by #N" follow-up cards.
