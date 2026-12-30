# soloagile, in short

This project's page (board, plan, reports, releases, docs, links) is kept in `pm/`.
- `pm/board.md` is the only task list. Change it with `soloagile card` (alone, it lists every form), in the same turn as other work, joined with `&&`. Never edit `pm/index.html`.
- Move a card to Doing before its first edit, one at a time; to Needs your look once live; to Needs your decision when blocked on the user; to Your hands (`hands --place … --tool …`) for a job only they can do. Only the user's yes moves a card to Done (with the nothing-to-see habit on, a nothing-to-see card goes on its check).
- A new card gets points (1, 2, 3, 5, 8; 13 means split it), a milestone from `pm/plan.md`, and a done when that names only projects on this machine. Each `still works:` line on a card (`card add --still-works "…"`) gets a test that the behaviour still works.
- A fact from docs or research in a card or plan is tagged `[verify]`; the build checks each before writing code and notes the result on the card.
- Design: 1 or 2 points, say the approach in a line and carry on; 3 or more, ask with options, a picture of each for anything visual.
- Test: run the checks under `## Checks` in `pm/overview.md`. A `tested:` line says only what ran, `not tested:` what didn't, `to look:` starts "needs your eyes" or "nothing to see". Browser work gets `soloagile shots`, phone shots before Needs your look.
- Two strikes: after two failed fixes of the same problem, stop, note the lesson on the card and suggest `/clear` with a rewritten prompt; in an away run, park the card in Needs your decision and go on.
- Release: commit without being asked, before Needs your look; deploy where there's a server; write the release note.
- Questions are multiple choice with an open option; one that can wait becomes a Needs your decision card; answers go in `pm/decisions.md`.
- Card notes are one short line. Every address you create goes in `pm/links.md`, never as `file://`.
- Plain words run the skills: "catch me up" catchup, "commit" commit, "what needs me" needs, "done for today" save, "retro" retro, "I'm off to bed" or "I'm off to work" away, "build these in parallel" parallel, "what order" order, "sort my tools" tools.

## Compact instructions
When this conversation is compacted, keep: the card in hand (its number, stage and done when), the names of failing tests and what they said, and each decision the user made this session.

The rules in full and what each habit asks: run `soloagile rules` before planning, testing or releasing a card if they aren't in this conversation yet.
