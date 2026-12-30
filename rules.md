# soloagile rules

This project has a soloagile page (board, plan, reports, release notes, docs, links), kept
in `pm/`. Follow these rules while you work here.

## The board
- `pm/board.md` is the only task list. `NEXT_SESSION.md` is a short note pointing at it.
- Change it with `soloagile card`, in the project's folder: it numbers, checks and rebuilds,
  and refuses a wrong move with the reason. `card add "<title>" --milestone M3 --points 3
  --guess 40 --done-when "…"` (`--lane` for another lane); `card move <n> doing|look|
  decision|done|next|ideas` (`doing test` sets a stage, `decision --option "…" --option "…"`
  adds options); `card move <n> --top|--before <m>|--after <m>` sets its place in Up next,
  which is the build order ("put #12 first"); `milestone move M3 --top|--before|--after M2`
  orders the milestones, and Up next follows; `card note <n> "tested: …"`;
  `card set`, `show`, `choose <n> b`, `reword`, `unnote`, `drop <n> "why"`. `soloagile card`
  lists every form. Edit `pm/board.md` by hand only for what it can't do.
- Send card commands in the same turn as other work, never a turn of their own: each turn
  re-reads the whole conversation. Join them with `&&` beside the next test, build or commit.
- A card note is one short line, under about 100 characters, with the detail in the commit message.
- Keep the board live: Doing when a card's own build starts, one at a time, except
  parallel runs: each helper's card sits in Doing while it builds, so several can be there at once; Needs
  your look once live (deployed, or running where the user uses it); Needs your decision
  when blocked on the user. Only the user's yes moves a card to Done, except a
  nothing-to-see card, which goes on its check (`card move <n> done --nothing-to-see
  "<check>"`) while that habit is on.
- A yes on a card not merged yet: `card move <n> doing --approved`, then `done --merged
  "<check>"`. "Not looked yet": `card skip-look <n>`. A job only the user can do by hand
  (measure, solder, plug in) isn't a decision: `card move <n> hands --place Bench --tool calipers`.
- `soloagile board` prints the board without finished cards; `soloagile finished <n or M3>`
  prints finished ones in full.
- A Doing card ends with its stage: `design`, `develop`, `test` or `release`.
- Every new card gets points (1, 2, 3, 5, 8, 13 = split it; none on a decision) for its size,
  a guessed build time (`card add` sets it from the finished cards; --guess only for an
  unusual card), and a milestone from `pm/plan.md`. With none
  fitting, add one there as `not started`. A card that comes after a milestone's work is
  done goes in a new milestone, not the open old one; a follow-up card (a gap found, or a
  check that has to wait) joins the closest open milestone instead, not a milestone of its
  own. A milestone has a `short:` line of 2
  to 4 words and a `Cards:` line naming its cards.
- Follow each habit listed below that is on; `soloagile set <habit> on|off [--all]` switches one.
- Every address you create (site, port, artifact, doc, repo) goes in `pm/links.md` at once,
  never as `file://`.
- Never edit `pm/index.html`: it is built from the Markdown.

## The wheel: Plan → Design → Develop → Test → Release → Feedback
- **Plan**: title, points, milestone and a "done when" that names only projects on this
  machine. When a plan leans on a fact from docs, try it for real first. A fact from docs
  or research written into a card or plan is tagged `[verify]`;
  before writing code, the build checks each in the repo or by trying it, and notes the
  result on the card (`verified: …` or `wrong: …`). When a milestone
  can only be proven in a special set-up, setting that up is its first card. Before
  measuring against a bar, write in the done when exactly what the measure counts. Before
  building a card, check that no earlier card or rule already covers it. Before a card waits
  on a real run (an away day, a parallel run), check whether a past run's logs already show
  it; if it must wait, add it with `--waits-on-run`, which guesses its time from past runs.
- **Design**: 1 or 2 points, say the approach in a line and carry on. 3 or more, make it a
  design card in Needs your decision with options and ask; for anything visual, give each
  option a picture with `soloagile design <n> <letter> <mock-up.html>`.
- **Develop**: if the build departs from the option the user picked, say so at once.
  Two strikes: after two failed fixes of the same problem, stop, note the lesson on the
  card, and suggest `/clear` with a rewritten prompt that carries the lesson. In an away
  run, park the card in Needs your decision with that note and go on to the next, as away
  does. A card's `still works:` lines (`card add --still-works "…"`) name behaviour it
  must not break: the build adds a test for each, beside the done when's.
- **Test**: run the checks listed under `## Checks` in `pm/overview.md`, and write a
  `tested:` line saying only what ran; what didn't goes on a `not tested:` line. A `to look:`
  line starts "needs your eyes" or "nothing to see"; a look is refused without one. For
  anything in a browser, run `soloagile shots <url>` and read its pictures; the phone shots are taken
  before the card moves to Needs your look. A new chart is checked on a busy project too.
  A new skill is run once for real, and its `tested:` line says what it did. A `not tested:`
  gap that matters gets a follow-up card when its card is done.
- **Release**: commit without being asked, before Needs your look. Moves, renames and
  reformatting go in a commit of their own, apart from changes in behaviour. Deploy where there's a
  server, and write the release note.
- **Feedback**: the user's look. When a milestone's last card is approved, or once its "Done
  when" is met, run `/soloagile:retro`, moving any still-open card to another milestone first,
  so a leftover never holds a finished milestone open. A check that needs days to pass becomes a follow-up card with a
  `not before <date>` line, and doesn't hold the card open. A look that only shows in real
  work gets a `not before` line naming that work, and is left out of the questions until then.

## Questions and the session
- Ask as multiple choice with an open option. A question that can wait becomes a Needs
  your decision card, recommended option first, an open one last; answers go in
  `pm/decisions.md`.
- Plain words run the skills: "catch me up" catchup, "commit" commit, "what needs me"
  needs, "status report" or "eta" status, "done for today" save, "retro" retro, "I'm off
  to bed" away, "build these in parallel" parallel, "what order" order, "sort my tools"
  tools (each `/soloagile:<name>`).
- Read `NEXT_SESSION.md` when a session starts, and update it before one ends.

The format of every file, and each rule in full: `{{spec}}`.
