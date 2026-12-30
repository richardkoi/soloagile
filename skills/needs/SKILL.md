---
name: needs
description: Clear what waits on the user — ask every Needs your decision and Needs your look card as multiple choice, then move the cards and log the answers. Use when the user says "what needs me", "ask me the questions", "clear my waiting" or "clear out Waiting on you".
argument-hint: "[optional: card numbers, e.g. \"#12 #14\"]"
allowed-tools: Read, Edit, AskUserQuestion, Bash(soloagile board:*), Bash(soloagile card:*), Bash(soloagile archive:*), Bash(soloagile build:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

The user wants their waiting list cleared. Cards they named, if any: **$ARGUMENTS**

Board, without its finished cards: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" board 2>/dev/null || echo "no pm/board.md"`

Old looks, by milestone: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" card old-looks 2>/dev/null || echo "-"`

Page: !`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" link 2>/dev/null || echo "-"`

If there is no board, say so in one line and stop. The format and rules are in
`${CLAUDE_PLUGIN_ROOT}/SPEC.md`.

**Ask.** One question per card with AskUserQuestion, four questions to a call:
decisions first, then looks, then the old looks a milestone at a time (below), every waiting
card in this one round before any other work. If the user named cards, ask only those, one
question each. Skip a look dated `from <a later day>`, and
one with a `held:` line: it can't happen yet.
- The question names the card (`#12 …`) and says in a few words what to decide or
  check, with the link or command from the card's "to look" line.
- A decision card offers its own options, the recommended one first. Leave out its
  "something else" line, because the Other box is the open option. If it has more
  than four options, offer the first three and say the rest are under Other.
- A design card, one marked `· design`, is asked like a decision: which approach, with
  its own options.
- A card whose options have pictures (files in `pm/designs/` named `<card>-<letter>.png`)
  shows them in its pop-up on the page. Say in the question that the pictures are on the
  card, and give the page's link, so the user can look before answering.
- A look card offers "Yes, done", "Needs a change" and "Not looked yet".
- A card in Your hands is not a decision, so leave it out. When the user names one, ask "done?
  what did you measure", with "Yes, done" and "Not yet" (the measurement goes under Other).

**Old looks** are the ones listed above, over 14 days old. Ask them one question per
milestone, in the order listed, not one per card:
- The question names the milestone, how many cards and the longest wait, then each card's
  number and a few words of its "to look" line. A long list goes in your message just before.
- Its options are "Approve all <n>", "Pick some", "Drop them" and "Park them" (held until
  something is ready).
- "Pick some": ask which to approve with multiSelect questions of 4 cards each, four
  questions to a call. A question needs two options, so give a last card on its own a "None
  of these" beside it. Then ask what to do with the rest: "Leave them waiting", "Drop them"
  or "Park them".
- "Drop them" needs a reason, and "Park them" what they wait for. When the user hasn't
  said, ask in the next call, with a likely answer or two from the cards.

**Apply** every answer before asking the next four, with `soloagile card`: `soloagile card
move <number> done` finishes a card and moves its text to `pm/finished-cards.md`,
`soloagile card move <number> doing` sends one back, and `soloagile card note <number>
"…" --first` gives it a new first line. Edit `pm/board.md` by hand only for what the
command can't do, such as taking a line out, and run `soloagile archive` after a hand
edit that finished a card.
- A look the user approved moves to Done, dated today; the move drops its "to look" line.
- An approved card that isn't merged yet (its lines name a branch or say so) goes to Doing
  instead: `soloagile card move <number> doing --approved`. The yes sticks: it goes to Done after
  its merge and checks, with no second look. This holds for old looks too: leave such a card
  out of the group's approve command.
- An answer about old looks is one command for the whole group. Name the cards you asked
  about, so none the user didn't see goes with them:
  - `soloagile card old-looks <M> approve <numbers>`
  - `soloagile card old-looks <M> drop <numbers> --why "<their reason>"`
  - `soloagile card old-looks <M> park <numbers> --waits-for "<what they wait for>"`

  Approval comes only from the user's own answer: a card they didn't pick stays where it is.
  If the command refuses, it changed nothing: fix the numbers it names and run it again.
- A job in Your hands they did: `soloagile card note <number> "measured: …"`, then `soloagile
  card move <number> done`.
- A decision they answered moves to Done, dated today. The answer goes at the top of
  `pm/decisions.md`: `## <today> · <the question>`, then `**Answer:**`, and `**Why:**`
  if they gave a reason.
- A design they chose goes back to Doing, marked `· develop` and with no date. The
  approach they chose replaces its options, as one detail line: `soloagile card choose
  <number> <letter>` writes it, then `soloagile card move <number> doing`. The answer goes
  in `pm/decisions.md` like a decision's.
- "Needs a change", or an answer that says what is wrong: ask what, if they haven't
  said. The card goes back to Doing, with a new first line saying what to fix.
- "Not looked yet" is recorded with `soloagile card skip-look <number>`. A card that already
  has a `not looked yet: once` line is held this time: say what it waits for, such as a build
  or a device, asking if neither they nor the card has said (`soloagile card skip-look <number>
  "<what it waits for>"`). It isn't asked again until `soloagile card move <number> look`,
  which you run when that thing is ready.

If that leaves a milestone with every card in Done and its "Done when" in `pm/plan.md`
met, say so and offer `/soloagile:retro`, which closes the milestone and writes its
release note.

Do not start any work here: no fixing what was flagged, no building what an answer
unblocks. This skill only asks and records.

Finish with one line per card: what the user said and where the card went. Then what is
still waiting, or "nothing", what the answers unblock, and the page's link, from the
Page line above.
