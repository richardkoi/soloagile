# The interview for a new project

Two rounds of multiple-choice questions, up to four to an AskUserQuestion call, then the plan.
Read what the user has already said first (this conversation, the arguments, a brief, the
README), and leave out every question it answers; with a brief that covers both rounds, ask
only the type, if even that isn't plain. Write the options for this idea, not general ones,
the likeliest first. Each question stands on its own: the user may see only the dialog.

When nothing says what the project is, ask that first, as one plain line, and wait.

After each round, say back in two or three lines what you heard. When an answer makes the
first version bigger than a week of evenings, say so once and offer the smaller one.

## Round 1: the type and the idea

1. **What type of project is this?** The types in the user's tool list when they have one
   (`soloagile tools list`), otherwise hardware, game, web app and other. Put the one that
   fits first; with more than four, offer the likeliest and leave the rest to Other.
2. **Who is it for, and where will they use it?**
3. **What must the first version do?** (multiSelect) The two to four jobs that make it worth having.
4. **What should it not be?** (multiSelect) What people usually add to such a thing that
   this one can do without. The picks become the plan's "Out of scope".

Then give the project its type: `soloagile tools type "<type>"`, when there is a tool list.
When `soloagile tools for interview` names a tool, use that for the rest of the interview in
place of round 2, and take its outputs as the answers below.

## Round 2: its own limits, by type

**Hardware**
1. How is it powered? (a USB lead, a battery for how long, the mains through an adapter)
2. Where does it live? (a desk, outdoors in the wet, carried in a hand; a case or none)
3. Which board and parts? (ones the user has, ones to buy, undecided)
4. What is the riskiest part to prove first on the bench?

**Web app**
1. Who can reach it? (only this computer, the home network, the open web, with or without a login)
2. Is it for a phone or a desktop first?
3. Where does its data come from, and does that need a key or cost money?
4. What is the smallest version worth opening twice?

**Game**
1. How should it feel in one sentence, and which game or place comes closest?
2. What do the player's hands do over and over?
3. Where does it run, and with which controls?
4. What is the smallest toy that would prove the feel?

**Any other type**
1. How is it started? (a command, by itself on a timer, from another program, a tap on a phone)
2. What does it work on, and what must it never change or delete?
3. Where does it have to run?
4. What is the smallest version that saves the user time?

## Round 3, only when an answer was thin

At most three questions, on what would change the first milestone. Skip it when none would.

## What the answers become

- Who and what: the goal in `pm/plan.md`, one paragraph.
- What it should not be: "Out of scope".
- The limits: `pm/overview.md`, what it is and how it's built; nothing guessed.
- The riskiest part, or the smallest version: the first milestone, riskiest first, with a
  "Done when" the user can check.
- Every answer that still shapes the work later: `pm/decisions.md`, one entry for the interview.
