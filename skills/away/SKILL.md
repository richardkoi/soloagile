---
name: away
description: Away mode — ask every waiting question first, then build the board's Up next cards one after another while the user is gone, and save at the end. Use when the user says they are leaving for a while — "I'm off to bed", "I'm off to work", "going to lunch", "I'll be out", "work while I'm away", "keep going while I'm gone".
argument-hint: "[optional: how long, or which cards, e.g. \"back at 9\" or \"only M16\"]"
allowed-tools: Read, Write, Edit, Glob, Grep, AskUserQuestion, Agent, Skill, Bash(soloagile fleet:*), Bash(git worktree:*), Bash(git branch:*), Bash(soloagile board:*), Bash(soloagile card:*), Bash(soloagile usage:*), Bash(soloagile away:*), Bash(soloagile lock:*), Bash(soloagile unlock:*), Bash(soloagile guess:*), Bash(soloagile set:*), Bash(soloagile build:*), Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git add:*), Bash(git commit:*), Bash(git merge:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

The user is going away. What they said about it: **$ARGUMENTS**

Board, without its finished cards: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" board 2>/dev/null || echo "no pm/board.md"`

Habits: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" set 2>/dev/null || echo "-"`

Usage, the week and the 5 hours: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" usage 2>/dev/null || echo "-"`

Page: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" link 2>/dev/null || echo "-"`

Up next's time guess: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" guess --batch 2>/dev/null || echo "-"`

If there is no board, say so in one line and stop. If the habits above list `away-mode`
as `off`, say that away mode is switched off (`soloagile set away-mode on` turns it on) and
stop. The format and rules are in `${CLAUDE_PLUGIN_ROOT}/SPEC.md`.

**1. Ask everything now, while the user is still here.** First weigh the work against the
time away: how long the user will be gone comes from what they said ("back at 9", bed until
about 07:00, a work day about 9 hours), else take 8 hours. Compare it with Up next's time
guess above, the surely figure, leaving out cards that wait on the user. Then one round,
four questions to an AskUserQuestion call, before any building:
- every Needs your decision card, as the needs skill asks them (`/soloagile:needs`);
- every Needs your look card, with "Yes, done", "Needs a change" and "Not looked yet",
  as the needs skill asks them: looks over 14 days old a milestone at a time (`soloagile card
  old-looks`), and a held one not at all;
- the design of every Up next card of 3 points or more that has no chosen approach: write
  its options on the card first (`soloagile card note <n> "a) …"`), with a picture of
  each for anything visual (`soloagile design`), then ask it like a design card;
- when the buildable work is under half the time away, which Ideas cards to move up: offer
  the Ideas cards that have a done when (multiSelect, the ones that fit the time first) and
  move each one picked into Up next (`soloagile card move <n> next`).
Record each answer as the needs skill does. A card whose design is still unanswered when
the user leaves stays in Up next with its options, as a design card, and is skipped.

**2. Say the plan in one line**: the cards you will build, in board order, how long they
should take against the time away (`soloagile guess --batch <n>`, n the number of cards:
"likely 3 h (by 16:30) · surely 5 h (by 18:00), of about 9 h away"), and when you will stop.
Run `soloagile away start`, so the page shows the run as it goes. Then work without asking anything more.

**3. Build Up next in order**, one card at a time, round the whole wheel: move it to
Doing, build it, run the project's checks, write its `tested:` line and a `to look:` line,
commit it, and move it to Needs your look; a nothing-to-see card goes to Done instead, with
`soloagile card move <n> done --nothing-to-see "<check>"`, unless that habit is off. The move prints what's left of the run ("What's
left: 3 in Up next · likely …"): say that line, then go on to the next card. A card
command that says a card has run past its range prints it too: say it then as well.
- A card with a `needs: <name>` line uses something projects share, such as Godot, the
  graphics card or the laptop. Run `soloagile lock <name> --card <n>` before its first edit.
  When it exits 2, another project holds it: leave the card in Up next, build the next card,
  and try the lock again after each card; when only such cards are left, try every 10
  minutes. After 6 tries, about an hour, park the card in Needs your decision with a line
  naming who holds the lock, and go on (#338). Run `soloagile unlock <name>` once the card is
  committed; moving the card to Needs your look, Needs your decision or Done frees it anyway.
- Skip a card that needs the user: an unanswered design, a deploy to a live server, a
  purchase, an account, anything only they can approve. It waits in Needs your decision,
  with the question written on it.
- A card that fails its checks twice, or turns out bigger than its points: leave a line
  on it saying what was found, move it to Needs your decision, and go on to the next.
- A card in Doing with an `approved <date>` line has the user's yes and waits only for its
  merge: merge it, run the checks, and `soloagile card move <n> done --merged "<check>"`.
- While something slow runs, such as a long test or build, start the next card that
  can't disturb it.
- Between cards, run `soloagile usage`. It prints the week's usage, and the 5 hours' too
  when that is set, once a usage address is set. It exits 3 when the week or the 5 hours
  has reached its stop (98% unless set), and 4 when the address gives no reading. Two 4s in
  a row mean stop, as at the usage stop: with no reading there is no 98% stop (#336).
  Every 30 minutes it also prints a short status report: say it in the chat, in your own
  words if a line needs explaining, then go on (#387).

**When Up next runs dry** (#329), with usage left and time before the user is back, get the
next planning session ready instead of stopping. Build nothing more; leave notes for the
user to approve:
- each waiting card of 3 points or more with no chosen approach (in Up next or Needs your
  decision) gets its options as notes (`soloagile card note <n> "a) …"`), the recommended
  one first, with a picture of each for anything visual (`soloagile design`);
- each Ideas card without a done when or points gets drafts:
  `soloagile card note <n> "draft done when: …"` and `"draft points: 2"`.
Run `soloagile usage` between cards as before, and stop at its stop. Say in the last message
which cards got options or drafts.

**4. Stop** when Up next has nothing left you can build and the planning notes are done,
when `soloagile usage` says stop, or at the time the user gave. Finish the card in hand first. Run `soloagile away end`, which
takes the run off the page, then the save skill
(`/soloagile:save`), so the board, the handoff note and the commits are left in order.

Finish with what the user will want first when they are back: how many cards are waiting
for their look, each in one line with its `to look:` line; what was skipped and why; and
the page's link, from the Page line above. End on this line, on its own: "Saved. Type /clear
now; there is no need to save again." The save skill has already left the handoff, and
/clear starts the next session from it on a clean slate.
