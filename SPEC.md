# soloagile — Spec

How the `pm/` convention works: the files, their format, and when they change.
In each project, the user's decisions are in `pm/decisions.md`, and the goal, milestones
and out-of-scope list are in `pm/plan.md`.

## What this is

A private page for every project a person builds with Claude. It shows six things:
the **board** (kanban), the **plan**, **reports** (charts), the **release notes**,
**brief docs**, and **links** to everything Claude creates.
Claude keeps it current as the work happens; the user reads it on a desktop or a phone.

## How it works

- **Folder `pm/` in each repo.** The page is `pm/index.html`. It is generated and
  git-ignored, because rebuilding a committed HTML file would dirty the tree, and
  a careful deploy refuses a dirty tree.
- **The page is view-only.** To change anything, tell Claude.
- **The page follows one design system, "My Board":**
  - an olive-and-parchment palette, dark by default, with a Dark/Light toggle
    that each browser remembers
  - system fonts, and borders rather than fills
  - uppercase lane headers, pills for states, and a key at the foot
  - text 2px larger than that system, for easy reading
- **Waiting on you comes first**, on the desktop and on a phone. The desktop order is Waiting
  on you, Your hands, Doing, Up next, Done, Ideas; a phone stacks Ideas before Done.
- **The board shows five lanes, and a sixth, Your hands, when it has cards (#383):**
  - **Waiting on you**: decisions and designs first, then looks. This is the one lane
    with a coloured rail.
  - **Your hands**: jobs only the user can do. Its cards are grouped by their `place:` line,
    the same place together, then by tool, under small headings with a count. They are not
    counted as waiting.
  - Doing, Up next, Ideas and Done. A Doing card with an `approved <date>:` line shows a green
    "Approved, to merge" chip and no "by" time.
- **Cards are shaded by lane.** Each gets a light tint and a left rail in its lane's
  colour, from My Board's colour-blind-safe palette:
  - Decide is amber, Look is pink and Your hands is teal.
  - Doing is orange, Up next is blue, Ideas is purple and Done is green.
- **A card shows one short line, and opens in a modal.** Clicking a card with a
  description shows all of it, at a larger size. Esc, the close button or a click
  outside shuts it. It uses the browser's Popover API, so it needs no script. Long
  descriptions on the card itself made the board slow to read.
- **A "?" in the header opens the command guide**, on every project's page and the home
  page. It is one list, in the order of a session: what the user says, what it does, and
  the typed command beside it. It opens as a card does, with no script, and is written
  once, in `template/guide.html`.
- **An Awake button in the header keeps the computer from sleeping** through a long
  session, on every project's page and the home page. While it is on and the page shows,
  the page holds the browser's screen wake lock: the screen stays lit, so the computer
  doesn't go to sleep. It starts off, and each browser remembers it, as it does the theme.
  - The browser lets go of the lock whenever the page is hidden, such as when its window is
    minimised or another tab is in front. The page takes it again when it shows, and after
    every reload.
  - A page over plain http has no wake lock, so there the button is hidden. A page opened
    as a file or over https has one.
  - A browser that refuses the lock says why in the button's tooltip, and the button stays on.
  - On a small phone the ?, Awake and Dark/Light buttons go round, so the title keeps its room.
- **Browser tabs read `<project> - PM`, with their own icon**, so a project's page is
  easy to tell from the app itself. The icon is a small kanban board, inline in the
  page.
- **Cards carry story points**, Claude's quick guess at a card's size, made when the
  card is created. The chip is coloured by size, in six steps from green at 1 to red at
  13; the number is always there too, so the colour is never the only signal.
- **A card can carry a guessed build time** beside its points: how long it is expected
  to spend in Doing. Points are a card's size only; the time is learned apart from them
  (M29). It is written after the points, `· 3 pts · ~40 min`, in minutes under 2 hours and
  in hours to the half above (`~2.5 h`). `soloagile card add` gives every new work card
  one by itself, from the project's own past: the middle of its last 150 finished cards'
  times, with the 20th to 80th percentile as its range, written `~35 min (20-65 min)`.
  Cards in Doing under 3 minutes or over 10 hours are left out (moved through, or left
  there). With fewer than 5 such cards there is no range, and Claude guesses. `--guess 40`
  or `--guess 1.5h` sets one by hand, with no range. A question has none. The card's chip
  shows the middle only; its pop-up says `likely 20–65 min (6 in 10 cards like it land
  here)`. `soloagile guess` prints the range a new card would get, and `--replay` checks it
  on the project's history, each card guessed only from cards finished before it started.
  A batch of cards gets a guess too (#209): `likely 3.5 h (by 16:30) · surely 5 h (by
  18:00)`, the 50th and 85th percentile of 2,000 made-up runs. Card times overlap when
  helpers build side by side, so each built card's share of busy time is used, not its
  time in Doing: each minute in Doing is split between the cards in Doing then. A made-up
  run picks one of the last 20 days with 3 or more built cards and draws the batch's cards
  from that day's shares. Up next's head shows it for all its cards, with the end time
  counted when the page opens; each open milestone on the Plan tab says `3 cards left ·
  likely 13 min · surely 22 min`; the session start and catchup say it for Up next; away
  and parallel say it at a run's start. `soloagile guess --batch next|M3|<n> [--helpers N]`
  prints it (helpers 1 learns only from days built one at a time, 2 or more from the
  rest), and `--replay` checks it on every past day with 4 or more built cards.
  During a run, what's left is worked out again (#210): moving a card to Needs your look
  or Done prints `What's left: 3 in Up next and 1 in Doing · likely … · surely …`, and any
  card command prints it too when a Doing card has run past the top of its range; away
  mode says the line after each card.
  The Reports tab ends with "Are the guesses learning?" (#211): by week, how many built
  cards took a time inside their range (a card from before ranges is judged by the range
  it would have been given), and how often the cards' own guesses and simply guessing the
  median came within half to double; then the last 8 busy days of 4 or more cards, each
  day's likely and surely beside the busy time it took.
  Once a guessed card is built, its face says under the foot how close it came, `guessed
  40 min, took 52 min`, and the time-to-build report says how many guessed cards took
  between half and double their guess, with up to four weeks of it and whether that is
  getting better.
- **Habits are switches for ways of working**, listed in `src/habits.js`. Each is on until
  switched off: for every project under `"habits"` in `~/.soloagile/settings.json`, or for one
  under `"habits"` in its `pm/settings.json`, which wins. The page's Settings tab shows each
  habit, on or off, where that comes from, and the command that flips it. It is read-only:
  the user tells Claude, or runs `soloagile set <habit> on|off [--all]`, which rebuilds the
  page. A habit whose card isn't built yet shows as coming. Built so far: start a card while
  something slow runs, what the user mentions becomes a card, about 15 cards per milestone
  (`card add` warns past it), questions in batches, a page of pictures per card,
  pictures from a kept script, the weekly clean-up with a day-end backup, retro
  lessons as standing rules, nothing-to-see cards done on their check, and the game habit.
- **The nothing-to-see habit (#381)** is on in every project until `soloagile set
  nothing-to-see off`. A card with nothing to see or hear goes to Done once its named check
  passes, with `soloagile card move <n> done --nothing-to-see "<check>"`, which adds a
  `nothing to see: done when <check> passed, without a look` line and dates the card
  `checked <date>`. The move refuses with the habit off, to any lane but Done, from any lane
  but Doing or Needs your look, without a `tested:` line, for a held look, unless every `to look:` line is `to look: nothing to see: …`,
  and for a card with "needs your eyes" anywhere on it. Like a look, it clears the card's
  shots folders, and from Doing it writes the card's cost row. For the
  day they finish and four more on the board's Done, the session start names them in one line ("done without your look: #12, #14").
- **The game habit (#373)** is off unless a project switches it on (`soloagile set game on`),
  and carries the `/soloagile:game` skill. Milestones are a week of work: `card move` warns when
  a card starts a milestone while another is in progress, and the 15-card warning is off.
  A small fault found during a card is fixed in that card.
- **Standing rules**: in a retro, each change the user picks also becomes a numbered rule
  in a `## Standing rules` section of the project's `CLAUDE.md`, said as what to do and
  tagged with its retro and card: `soloagile rule "<the rule>" --from "retro of M3, #12"`.
  The command makes the section when missing, numbers on from the last rule, never adds the
  same rule twice, and writes nothing when the retro-rules habit is off. A card that makes
  a rule out of date takes it out with `soloagile rule --remove <n>`, which renumbers the rest.
- **`soloagile cleanup`** clears what can be made again: helper worktrees under
  `.claude/worktrees` whose branch is merged and clean, `soloagile shots` folders untouched
  for a week, and the picture pages of cards finished over a week ago (their script in
  `pm/takes/` stays). `--dry-run` only says; `--days` changes the week. With the
  weekly-cleanup habit on, a session start runs it once a week per project (stamps in
  `~/.soloagile/cleanups.json`). **`soloagile backup`** runs the command named `"backup"` in
  `pm/settings.json`, such as `"tools/backup.sh"`; the save skill runs it last.
- **A card can have its own page of pictures**, for the user's look. `soloagile pictures
  <card> [files…] [--url <address>]… [--caption "…"]… [--by "<command>"]` copies the files,
  and soloagile shots' four pictures of each address, into `pm/designs/card-<n>/` with an
  `index.html` showing each under its caption. A retake replaces them all. The page's address
  goes on the card as a `pictures:` line, once, and the card's pop-up has an "Open its picture
  page" button; the photo icon counts its pictures. The whole command is kept in
  `pm/takes/card-<n>.sh`, in git, and `soloagile retake <n>` runs it, running `--by` first. A
  page server serves `designs/card-<n>/` too: its index and its pictures and films. The session start tells Claude
  each built habit, on or off, so a change takes effect at the next session.
- **A card's face has a head and a foot.** The head holds the waiting pill (Decide,
  Design, Look), the milestone, the picture count, and the card's number at the right.
  Then the title, its one-line note, and its date. The foot holds the stage on the left
  and one size chip on the right, `5 pts | ~90 min`, so nothing wraps unpredictably.
- **Cards show their stage.** A bar of six blocks sits at the card's foot, filled up to
  the card's stage on the wheel, with the stage's name beside it. Decision cards and Done
  cards have none; a design waiting on the user shows Design.
- **A waiting card says how long it has waited**, after its date: "waiting 6 days", or
  "since today". It counts from the card's own date (`live`, `asked`, or a `from` day
  that has come), on the board and in the home page's waiting list. The build writes it,
  and the open page counts again, so a quiet project's page is still right days later.
  A waiting card with no date shows none.
- **Icons (Lucide, ISC) mark things on every tab:**
  - the tabs, lanes, card types, milestones and dates
  - milestone status, with a progress bar on Plan
  - release and decision headings, which get date and commit chips
  - each link, by kind: repo, artifact, local server, file or website
- **The Reports tab charts the whole project on one line.** Its first chart is the
  burn-up: story points over time, from the first card with points to the last rebuild.
  - Three lines: the total, the points built, and the points the user approved. The gap
    between built and approved is what waits on them.
  - Some boards leave the points off a Done line. A card finished from Doing or the user's
    look keeps the points it had; anywhere else, no points means none.
  - A card counts once it is planned: out of Ideas, with a milestone. Built means it reached
    Needs your look; approved means Done. A finished card still counts after `/soloagile:save`
    clears it from the board.
  - A marker shows where each finished milestone's last card was approved.
  - Its header names the milestones in progress; past three, it gives how many, and the
    names on hover.
  - **Flow**: a band per lane over time, counting cards: Waiting on you at the bottom, then
    Doing and Up next. A band that keeps widening is where work piles up. Done is left out
    of the bands, since it only grows and would dwarf them; the burn-up shows it, and the
    table keeps it.
  - **Time to build, by size**: a column per card size and a dot per card, set by the time
    the card spent in Doing (or as a design waiting on the user) before it first reached
    the user's look. Time parked in Up next or waiting on a question doesn't count.
    - A card that went through Doing in under 3 minutes was moved there after the work, so
      it is left out, and a line under the chart says how many were.
    - The scale spaces 1 min, 10 min, 1 h, 8 h and 1 day evenly, so short and long cards
      both show. A band covers the middle half of each size's times, and a bar marks its
      usual time.
    - A sentence under the title reads the chart: whether bigger cards take longer, with
      each size's usual time. A size needs 3 cards to count.
  - **Finished per week**: a bar for each of the last eight weeks, Monday to
    Sunday, with the points approved in it. The bars add up to the burn-up's approved line.
  - Built is blue and approved is green. That pair stays apart for colour-blind eyes;
    green beside the Look lane's pink does not.
  - The charts are drawn when the page is built, with no chart library and no script.
    The lines are an SVG that stretches to any width; every label is HTML placed by
    percent, so text is the same size on the phone. The numbers are also in a table
    under the chart, one row per day.
- **The header names the milestone in hand**, which is the one whose cards are moving,
  not the first one still open in the plan. Doing decides it; with nothing in Doing, the
  cards waiting on the user do, then Up next. The milestone with the most of those cards wins,
  and a tie goes to the later one. A finished milestone is never in hand. With no such
  card, it is the plan's first open milestone. The home page's rows and bars follow the
  same rule.
- **Each milestone has its own colour**, so they can be told apart at a glance. There are
  eight, taken in turn by the milestone's number, so M9 and M17 share one. A milestone's
  tag is tinted in its colour with a matching outline: on a card, in the header's strip and
  on the Plan tab. Its name takes the colour in "Working on", on the burn-up's markers and
  on the home page. Each colour has a dark and a light value.
- **One self-contained HTML file.** `soloagile build` renders the Markdown to HTML with a
  vendored copy of `marked` (MIT). Its only scripts are the theme and Awake switches, and one that
  counts the days on waiting cards, opens a picture full size and reloads the page when its file changes. It needs no server, and its tabs work
  with plain CSS. A Docs tab over 100 KB, such as a long decisions.md makes, is kept in the
  page gzipped and unpacked when the tab is first opened, so the board opens without it; that
  one tab needs JavaScript and a browser from 2023 or later (1.38.0). A page over 5 MB is slow to open, so `soloagile build` warns with its
  size; this one is about 0.4 MB.
- **An open page refreshes itself, with or without a server.** Opened as a file, it can't
  ask a server whether it changed, so each build leaves a stamp: a one-line script in
  `~/.soloagile/stamps` saying when the page was built. The open page loads it every three
  seconds and reloads when that time is not its own. Served over http, it asks the server
  for the file's ETag instead. Either way it waits while a card is open.
- **Generator is a Node script with zero npm dependencies.** It needs Node 22 or newer.
- **`soloagile help` lists every command, one to a line.** A command that doesn't exist
  gets the same list back, so a wrong guess is put right in one step.
- **The home page lists every project's page**, with its current
  milestone and its waiting count. Each row has a bar for the milestone in hand, in
  the burn-up's colours: points approved over points built, out of the total. A project
  with no card moved for seven days gets a Quiet pill and is dimmed. The flag is worked
  out when the home page is rebuilt, which happens whenever any project's page is.
  Above the rows is one list of every card waiting on the user, from every project,
  decisions first; each row links to its project's page.
  A project's row also counts its Your hands jobs, and names a card in Up next or Ideas whose
  `not before <date>` day has come, with how long since: the oldest two, then "+N more" (#385).
- **Nothing is asked at install: where things are is worked out.**
  - A project's page opens as its own file, `<repo>/pm/index.html`.
  - The projects folder is the folder a project sits in. Its home page lists the projects
    in it, and is written to `~/.soloagile/home.html`.
- **A page server is optional, and set once.** Someone who serves the pages over http says
  so in `~/.soloagile/settings.json`. Every key is optional:
  - `pageUrl`: the server's address for a project's page, with `{project}` for its folder
    name, such as `http://192.168.0.10/{project}/`
  - `pageUrl2`: a second address for the same page, such as one that works away from home
  - `projectsFolder`: the folder the server serves. Only projects directly in it get
    those addresses and a row on the home page; any other project opens as a file
  - `homePage`: where the home page is written
  - `usageUrl`, `usagePath`, `usagePaths`, `usageStop`: where `soloagile usage` reads how
    much Claude usage is spent, for away mode. `usagePaths` names each window and its dotted
    path in that JSON, such as `{"week": "windows.seven_day.used_pct", "5 hours":
    "windows.five_hour.used_pct"}`, and is used instead of the single `usagePath`. Away mode
    stops after the card in hand once any of them reaches `usageStop` (98 unless set).
    `usageResets`, optional, names each window and the dotted path of its minutes until it
    resets, such as `{"week": "windows.seven_day.minutes_to_reset", "5 hours":
    "windows.five_hour.minutes_to_reset"}`, so a card's cost knows when a window reset
    during the run. A login, query string or #fragment in `usageUrl` is masked wherever the address is
    shown or saved
  A server should serve only each project's `pm/index.html` and the home page, and
  nothing else from the project folders. `extras/page-server/` is a sample that does:
  nginx in Docker, with its own short README.
- **A card stays in Doing until its work is live**, so every look is one the user can do
  straight away. Live means deployed, for a project on a server, or installed and
  running where the user uses it, for a local one. Built but not yet deployed is still
  Doing.
- **Done shows the last 48 hours.** A Done card stays for the day it finished and the
  two days after, so one finished on 30 Sep shows through 2 Oct. Then `soloagile archive`
  takes it off the board, and the page stops showing it even if that hasn't run. Writing a
  release note leaves Done alone: clearing Done at every release would empty it nearly
  every session.
- **A finished card is one line on the board.** When the user approves a card, `soloagile
  archive` moves its detail lines to `pm/finished-cards.md`, which holds every finished
  card in full, newest first. The page reads that file, so a Done card still opens in
  full. Sessions read the board many times a day, and on a busy project finished cards
  were most of it.
  - Nothing kept is lost: a card finished a second time keeps its old lines and gains
    the new ones.
  - `soloagile build` reports Done cards that still carry their text.
  - `soloagile board` prints the board with Done as one line, a count by milestone. The
    session skills read that. `soloagile finished M3` prints a milestone's finished cards
    in full, and `soloagile finished 12` one card.
  - `soloagile next` prints the board in a few lines: the count in each lane, the cards
    waiting on the user, Doing, the top 5 of Up next with what holds any back (a `not
    before` line), and the one next move: a decision, then a look, then a Doing card, then
    the first Up next card that can start. The catchup skill loads it instead of the whole
    board, which on 2026-10-22 was 44,549 characters on weatherglider against 907 (#171).
  - `soloagile status` prints four lines (#386): Now, Next, Next build ready and Blocked,
    from the board, `history.md` and the clock. The status skill says them, so "eta" never
    reads the whole board. Its time counts a card's minutes in Doing only.
  - `soloagile board --json` gives the board in one fixed shape for other tools, such as a
    Herdr add-on, so they never parse the Markdown (#193): `format` (1), `project`, `page`,
    `counts` (decisions, looks, waiting, doing, upNext, ideas, done), `next` (the same move
    as `soloagile next`), `lanes` (every lane but Done, each card with id, title,
    milestone, points, guess, stage, date, details, `waits`, `later`, `pictures` (each a
    `file`, its `url`, the design `option` letter or null, and a PNG's `width` and `height`),
    `picturePage` and `links`, the addresses in its notes) and `milestones`
    (each with an open card: id, title, short, status, done, total). New fields may be
    added; `format` goes up only when one is removed or changes meaning.
- **Answered decisions go to `decisions.md`** with the date and the answer,
  rather than being deleted.
- **A project that uses OpenSpec:** one card per OpenSpec change; its `tasks.md`
  stays the detail.
- **`pm/` goes in `.dockerignore`** so a deployed website can never serve it.

## The files in each project

```
<repo>/pm/
  plan.md        goal, out of scope, milestones
  board.md       the kanban board
  releases.md    release notes, newest first
  overview.md    what it is, how to run it, how it's built, its checks (about 60 lines max)
  decisions.md   decisions the user made, newest first
  links.md       every address Claude creates: sites, IPs and ports, artifacts, repos
  history.md     every card move, with its time. Written by `soloagile build`; never edit by hand
  finished-cards.md   every finished card in full, newest first. Written by `soloagile archive`
  designs/       pictures for a waiting card's options, such as 12-a.png. Made by `soloagile design`; kept out of git
  index.html     GENERATED — never edit by hand
```

### board.md

The six columns, always in this order and always present, even when empty:
**Ideas → Up next → Doing → Needs your look → Needs your decision → Done**. A board may have a
  seventh, **Your hands**, just before Done (#383): jobs only the user can do by hand, such as
  measuring or plugging in. Its first card brings the heading: `soloagile card move <n> hands
  --place Bench --tool calipers`, which writes a `place: Bench · calipers` line. The page
  groups the lane by place and tool, and the home page counts it apart from what waits on
  the user's answer or look.

- **One line per card:** `- #id title · milestone · points · stage · date`. Indented lines
  underneath are its optional description. The first is the short line the card
  shows; the rest open when the user clicks the card.
- **Points are a quick estimate, written `3 pts`.** Claude picks one when it makes the
  card, from the title and what it already knows, without researching it first:
  - `1 pt`: a tweak, such as one line or one rule
  - `2 pts`: a small change in one place
  - `3 pts`: an ordinary card, with code, tests and docs
  - `5 pts`: several parts, or something unfamiliar
  - `8 pts`: most of a session
  - `13 pts`: too big, so split it into smaller cards

  They measure size, not hours. A decision card has none, because a question has no
  size. The estimate stays as first written unless the card's scope changes.
- **Only a Doing card has its stage written:** `design`, `develop`, `test` or `release`.
  Claude changes the word as the work moves on; with none, the card counts as `develop`.
  Every other lane implies its stage: Ideas and Up next are Plan, Needs your look is
  Feedback. `soloagile build` reports a stage written anywhere else, except on a design card.
- **A mark from the retired fleet**: an old board may carry `fleet` or `look` before the
  stage (`- #12 Feed parser · M3 · 5 pts · fleet · develop`). It still parses, nothing acts
  on it, and `soloagile card set 12 --mark none` takes it off (#349).
  `soloagile fleet clash 12 13 …` lists the files each card names (on its `helper: owns`
  note, or under an old run's plan.md `## Files` heading) and exits 1 when two share one:
  those run one after the other, not side by side (#278).
- **What each card cost (#280).** `soloagile card move <n> doing` records the usage reading
  (`pm/runs/<n>/usage-start.json`), and `card move <n> look` takes
  the end reading and writes the card's row in `pm/runs/costs.md`: its points, how it was
  built (old fleet runs, with a plan.md in their run, keep their `fleet` rows), and its share
  of the week and the 5 hours, with a table by size. With no
  usage address, or a window that reset, nothing is written.
  The guard (`hooks/fleet-guard.js`, a PreToolUse hook) refuses a helper (an agent whose
  type starts `soloagile:`, such as Milo, or one working in a `.claude/worktrees` copy) a token, the environment, a key, a login or a .env
  file. Every other session, the user's own included, is left alone.
- **IDs are never reused.** `<!-- next-id: N -->` holds the next free ID.
- **Claude changes the board with `soloagile card`**, not by editing the file. The command
  numbers a new card, writes its line, puts it in its lane and rebuilds the page. It is
  strict: a move that would leave the board wrong is refused with the reason and what to
  type instead, and nothing is written.
  - `soloagile card add "<title>" --milestone M3 --points 3 --done-when "…"` adds a card
    to Up next. `--lane ideas`, `doing` or `decision` picks another lane; `--note "…"`
    adds a detail line; a decision takes `--option "…"` for each option, and `--design`
    for a design card. It refuses a card with no milestone, a milestone `plan.md`
    doesn't have, no points (a question has none), a decision with fewer than two
    options, or a card to be built with no "done when".
  - `soloagile card move <number> <lane>`, where the lane is `ideas`, `next`, `doing`,
    `look`, `decision` or `done`. It writes the stage and the date the lane carries:
    `doing test` sets a stage, `look` dates the card `live <today>`, `look --from <date>`
    dates it for later, `decision` dates it `asked <today>`, and `done` dates it and moves
    its text to the archive. It refuses a look with no `tested:` line, a decision with fewer
    than two options, and a card with no milestone or no points. A card coming back from Done
    gets its text back. `decision --option "…" --option "…"` letters the options on as it
    moves, after any the card has.
  - `soloagile card move <number> --top`, `--before <number>` or `--after <number>` sets a
    card's place in Up next, whose order is the build order: the next move starts the first
    card there that nothing holds. The lane may be left out for a card already in Up next;
    `next --top` brings one in at that place. It refuses a place in any other lane, a
    neighbour that isn't in Up next, and more than one place. In plain words, "put #12
    first" or "#12 before #9" (#204).
  - `soloagile milestone move M<n> --top`, `--before M<m>` or `--after M<m>` moves the
    milestone's whole section in `plan.md`, whose order is the order milestones are built
    in, and the page's plan shows it. Up next is then grouped by milestone in that order,
    each card keeping its place inside its group, and `card add` puts a new Up next card at
    the end of its milestone's group. A card placed with `card move --top` across
    milestones stays there until the next `milestone move` (#205).
  - `soloagile card note <number> "<line>"` adds a detail line, first with `--first`.
    `soloagile card set <number>` changes the milestone, points, guess, title or `done when:` line.
    `soloagile card show <number>` prints one card in full, finished or not; `soloagile card
    <number>` prints it too, then every commit whose subject names it, such as `(#12)`.
  - `soloagile card choose <number> <letter>` records the user's pick on a question or
    design card. Its a/b/c lines become one line, where the first option was:
    `chosen <today>: c) words light the matching cards`. It refuses a letter the card
    doesn't have and a card with no options. It doesn't move the card; `card move` does.
    The picked option's picture stays under its `chosen` line, so a design card shows
    what was picked until the user's yes on its look.
  - `soloagile card reword <number> "<start>" "<new line>"` changes the one detail line that
    starts with those words, or the title when those words start it and no detail line does, and `soloagile card unnote <number> "<start>"` removes it. Case
    doesn't matter. Both refuse when no line starts so, or more than one does.
  - `soloagile card drop <number> "<why>"` takes a card off the board without it being done,
    such as one folded into another. The reason goes at the top of `decisions.md` as
    `## <today> · #<n> dropped: <title>`, with `**Why:**` and the card's text. The burn-up
    takes its points out of the total.
  - Card commands go in the same turn as other work, never a turn of their own. Every
    turn re-reads the whole conversation, so a turn that only updates the board costs as
    much as a real one: on 2026-10-22, upkeep took about 21% of usage in projects with a
    board, two-thirds of it in such turns. Several card commands join into one with `&&`,
    sent beside the next test, build or commit.
  - A card note is one short line, under about 100 characters, with the detail in the commit
    message. On 2026-10-22 the median note was 198 characters, and Claude's writing costs
    about five times what its reading does.
  - Editing `board.md` by hand still works, for what the command can't do. `soloagile build`
    checks it afterwards, as before. In twelve days of use Claude changed boards about
    1,770 times with one-off scripts, and the checker sent 89 of them back.
- **Cards are created when their milestone starts.** Later milestones live only
  in `plan.md`, which keeps the board short.
- **Every card has a milestone, an idea too.** A new card joins the closest milestone in
  `plan.md`. When none fits, Claude adds a milestone for it, as `not started`.
  `soloagile build` reports a card with none. A card that comes after a milestone's work
  is done goes in a new milestone, not the open old one, so a milestone can close.
- **One card per result the user would recognise**, such as "Links tab" or "Web
  server", not one per small step. That's roughly 3 to 8 cards per milestone.
  Small fixes fold into the card they belong to.
- **Write for a five-second read.** The user reads the card's face at a glance and
  clicks for the rest:
  - titles are plain English, eight words or fewer, with no file paths unless the path is the point
  - the first indented line is the short line: eight words or fewer, saying what
    matters most. The page cuts it off after two lines of the card
  - the lines after it are the full description, one fact per line. They show only
    in the card's modal, so they can run as long as the card needs: how to look
    at it, what was found, what is left
- **A decision card** puts the question in the title and one option per detail
  line, written `a) `, `b) ` and so on. The recommended option comes first and ends
  with `(recommended)`. The last option is an open one, such as `something else:
  tell Claude`, because the user always gets room for their own answer. The card's face
  shows how many options there are, and the modal lists them. A short line may come
  before the options.
- **A design card** is a work card whose approach waits for the user's yes, before any code.
  It sits in Needs your decision with `design` on its line, and keeps its points:
  `- #12 Stage strip · M1 · 5 pts · design · asked 2026-10-02`. Its detail lines are a
  short line saying what is being chosen, then the options, written as on a decision
  card. The page gives it a Design pill, where a question has Decide, and a bar at
  Design. The user's yes moves it back to Doing as `develop`, with the approach they chose as
  a detail line in place of the options, and the answer goes in `decisions.md`.
- **An option can have a real picture**, so the user chooses from what each would look like
  and not from a drawing made of text characters. Claude writes a small HTML mock-up of
  each option and runs `soloagile design <card number> <option letter> <mock-up.html>` in the
  project. That photographs the whole mock-up into `pm/designs/<card>-<letter>.png`, and
  the card's modal shows it under that option, on the desktop and the phone. The question
  in the terminal gives the page's link, and the user still answers there.
  - A mock-up is drawn 360 wide, a small phone, which fits the modal without shrinking. A
    fourth argument sets another width, up to 1400, for a layout that needs the room.
  - It shows the part being chosen, not a whole page, and is taken in the dark theme.
  - The page links the picture as `designs/<card>-<letter>.png`, beside it, rather than
    holding it, so a page with many pictures stays small. That works for a page opened as
    a file; a page server serves `pm/designs/` too.
  - The card's face shows a photo icon in its top row, with how many pictures are inside,
    so the user knows to open it. A card with none shows nothing.
  - A click on a picture opens it full size in a new tab.
  - It works on any card in Needs your decision, a design or a plain question.
  - The pictures stay out of git and are left in place once the user has chosen. Card
    numbers are never reused, so an old picture is never shown again.
- **The date means something different in each column:**
  - Done: the date it finished
  - Needs your look: `live <date>`, or `from <date>` when the user can't do the look before
    that day (a real event, a delivery). Until the day comes, the card is marked Later,
    sits last in Waiting on you, and isn't counted as waiting anywhere.
  - Needs your decision: `asked <date>`

```markdown
# Board
<!-- next-id: 15 -->

## Ideas
- #14 Dark-mode toggle on the phone view · M2 · 2 pts

## Up next
- #9 Parse board.md into columns · M1 · 3 pts · ~40 min
  six columns, always in order
  done when: node --test passes for all six columns

## Doing
- #8 Write the page template · M1 · 5 pts · ~90 min · test

## Needs your look
- #7 Light/dark page on desktop · M1 · 3 pts · live 2026-10-01

## Needs your decision
- #11 Show dates on cards? · M1 · asked 2026-10-01
  a) Only in Done (recommended)
  b) On every card
  c) Something else: tell Claude

## Done
- #6 Folder convention agreed · M0 · 1 pt · 2026-09-30
```

### plan.md

The `# Heading` is the project's name as the page shows it. A milestone's status
is one of: `not started`, `in progress`, `done YYYY-MM-DD`. The `short:` line under a
milestone's heading is 2 to 4 words saying what it is: its chips on the page show them,
after its number. The Plan tab hides the line, since it shows the full title. A
milestone with cards names each by number on a `Cards:` line under its `short:` line, and
Claude adds a card's number when it joins the milestone.

```markdown
# My Project
## Goal
One paragraph: what this project is for and what "finished" looks like.
## Out of scope
- Things we've agreed not to build.
## Milestones
### M0 — Convention · done 2026-09-30
short: The format
Done when: the user agrees the format reads right.
### M1 — The page · in progress
short: First page
Cards: #6, #7, #8
Done when: tests pass and the user has seen it in light and dark.
```

### releases.md

Each entry has at most three "What's new" bullets, written in plain English for the user.
`**Cards:**` lists only the cards whose work shipped in that release, never older
work that happened to be approved at the same time.


```markdown
## 2026-10-03 · M1 finished · a1b2c3d
**What's new**
- Every project now has a page: board, plan, releases, docs.
**Cards:** #6, #7, #8, #9
```

### links.md

Group the links under any `##` headings that suit the project, such as Live,
Local, Artifacts, Code or References. One link per line: `- [label](url) · note · added <date>`.
A link that stops working gets `· retired <date>` rather than being deleted.
A `file://` address is never listed: a file's path differs on every machine.

```markdown
## Live
- [The site](https://myproject.example.com) · production · added 2026-08-07
## Local
- [Dev server](http://localhost:5173) · `npm run dev` · added 2026-09-30
## Artifacts
- [Releases page](https://claude.ai/code/artifact/…) · added 2026-08-10
```

### decisions.md

```markdown
## 2026-09-30 · Where should the page live?
**Answer:** a file in each repo. **Why:** no server needed on the desktop.
```

### history.md

The record the reports read. The board keeps no history, and Done cards leave it after
48 hours, so `soloagile build` adds a line here each time a card changes lane, stage, points,
milestone or title. Each line is the time, the lane, then the card as `board.md` writes
it. A card that leaves the board gets the lane `gone`. It is a log, and not read from git,
because git is only as exact as the commits.

```markdown
- 2026-10-02 09:14 · Up next · #69 A record of every card move · M8 · 5 pts
- 2026-10-02 13:02 · Doing · #69 A record of every card move · M8 · 5 pts · develop
- 2026-10-02 14:20 · Doing · #69 A record of every card move · M8 · 5 pts · test
- 2026-10-05 09:00 · gone · #30 The board, from the old task list · M4
```

- **The times are to the minute**, because the rebuild hook runs on every edit.
- **The first build fills in earlier days from git**, one step per commit that changed
  `board.md`. Those days are only as exact as the commits: a card built and finished
  between two commits shows no time in Doing.
- **It is committed with the board.** The session-end hook, when on, saves it like any `pm/*.md`.
- **A card moved with two edits shows as one move.** It is off the board for a moment
  between them; a `gone` less than ten minutes old is dropped when the card comes back.

## The wheel: how every card is built

The guiding star for every project: **Plan → Design → Develop →
Test → Release → Feedback**, and round again. Every card goes through all six. The lanes
stay as they are; the stage says how far round a card is.

| Stage | Claude | The user | Lane |
|---|---|---|---|
| **Plan** | Writes the card: a title, points, a milestone (an idea too) and a "done when" line. When a plan leans on a fact from docs, tries it for real first. When a milestone can only be proven in a special set-up, such as a clean machine, makes setting that up its first card. | Says what they want, and picks what's next. | Ideas, Up next |
| **Design** | Settles the approach before any code. 1 or 2 points: says it in one line and carries on. 3 points or more: moves the card to Needs your decision as a design card and asks the user. For anything visual, each option gets a real picture on the card, made with `soloagile design`. | For 3 points or more: says yes, or what to change. | Doing. Needs your decision while a design waits for the user's yes |
| **Develop** | Builds it. If the build departs from the option the user picked, says so at once, not at their look. | Nothing. | Doing |
| **Test** | Runs the project's checks, the commands listed under `## Checks` in `pm/overview.md`. For anything seen in a browser, then runs `soloagile shots <url>` and reads its four screenshots: desktop and phone width (360px), dark and light, taking the phone shots before the card moves to Needs your look. To open a pop-up, fill in a box or press a key first, adds `--click`, `--type` and `--press`; for a page that draws its content late, such as a map, `--wait "<words or selector>"` first. Uses a real browser only for what that can't do, such as dragging. Fixes what turns up, and writes a `tested:` line on the card. | Nothing: a card reaches them already tested. | Doing |
| **Release** | Commits the card's work, without waiting to be asked, before the card moves to Needs your look. Deploys where the project has a server, and writes the release note. | Says "deploy" or "ship it" for a server. "commit" still works at any time. | Doing, until it's live |
| **Feedback** | Asks for the user's look on the card. When the milestone's last card is approved, runs `/soloagile:retro`: open questions, what worked, what to change, what's next. | Looks, and says yes or what to fix. Answers the retro. | Needs your look, then Done |

- **Feedback feeds Plan.** A retro's answers become Ideas cards and the next milestone,
  which is where the wheel starts again.
- **A stage is never skipped, only made small.** A 1-point card's design is one line and
  its test may be one command, but both still happen.
- **"Done when" is written at Plan** and checked at Test, so a card's finish line is set
  before the work starts. A card's or a milestone's "done when" names only projects on
  this machine, since one that isn't here can't be checked.
- **`soloagile shots <url> [dir]` takes the screenshots with nobody watching.** It writes
  `desktop-dark.png`, `desktop-light.png`, `phone-dark.png` and `phone-light.png`, and
  prints their paths for Claude to read. Desktop is 1400 by 900; phone is 360 by 780,
  a small phone. It sets each theme both ways a page might follow it: the system's
  light or dark setting, and the choice a pm page stores. It drives a headless
  browser: the one `SOLOAGILE_BROWSER` names, then the Chromium that Playwright leaves in
  its cache, then a Chrome, Chromium, Edge or Brave already on the machine, on Linux or a
  Mac. Nothing else depends on it: with no browser, only `shots` and `design` are lost.
  The browser starts with its sandbox on. One that can't, such as Playwright's on Ubuntu,
  goes without it only for a page on this machine or its network, never one from the internet.
- **A card's shots folders go when it moves to Needs your look.** Run in a project without a
  folder named, `soloagile shots` writes a `for.json` in its temp folder naming the project
  and the cards in Doing; `soloagile card move <n> look` removes the folders marked for that
  card. Unmarked ones wait for the weekly cleanup.
- **`soloagile shots <url> --wait "<words or selector>"` waits for a slow page.** Everything
  after it, steps and pictures, holds until something shown matches it as a CSS selector or
  the page's text holds those words; after 30 s it stops and says what never showed.
- **`soloagile shots <url> --full` takes the whole page.** Each of the four pictures is the
  page's full height instead of only the top, up to 16000px. A taller page is cut off
  there, and shots says so. Use it to check colours or layout lower down a page.
- **`soloagile shots` can click, type and press a key before the picture.** `--click "<words>"`
  clicks what says that, `--type "<box>=<text>"` fills in a box or picks from a list, and
  `--press <key>` presses a key on whatever has focus: one character, or Enter, Escape,
  Tab, Space, Backspace, Delete, Home, End or an arrow (ArrowUp and so on). Any number of
  each run in the order written, on every one of the four pictures:
  `soloagile shots <url> --click "Filters" --type "Search=kitchen" --press Enter`.
  - A click is named by the words on it, and a box by its label or its greyed-out hint.
    A CSS selector works for either when nothing has the words.
  - The click is a real mouse click and the text is really typed, so a button that is
    covered up fails instead of passing. A name that matches nothing fails too, and lists
    what the page does offer.
  - The page is scrolled to what was clicked, so a chart low on a page can be reached.
  - A real browser is only for what this can't do, such as dragging.
- **New charts and new skills get one more check.** A new chart is checked on a project
  with many milestones on this machine, as well as the project it was built in. A new
  skill's card reaches Needs your look only after the skill has run once for real, with
  its `tested:` line saying what it did.
- **The commit comes before the look.** A card's work is committed before the card moves
  to Needs your look, so the page and the repo never disagree about what is built.
- **A card reaches Needs your look with a `tested:` detail line** saying what was
  checked, such as `tested: 89 checks pass; seen at desktop and 360px, dark and light`.
  It names only what ran. What was left unchecked goes on its own `not tested:` line,
  such as `not tested: on the real phone`, never folded into the `tested:` line.
  `soloagile build` reports a look that has none, and the rebuild hook shows that to Claude, so
  a card can't reach the user untested by mistake. Looks that went live before the check
  began, on 2026-10-03, are left alone.

- **`soloagile build` warns about two more slips**, shown to Claude the same way: an Up next
  or Doing card with points and no `done when:` line (a question, and a card in its design
  stage, are left out), and a `file://` address in `links.md`, which opens only on this
  machine.

- **A milestone closes when its "Done when" is met (#377):** its retro runs, and any
  still-open card moves to another milestone first.
- **A look says what to look at (#381).** A card moves to Needs your look only with a `tested:`
  and a `to look:` line; the second starts "needs your eyes" or "nothing to see".
- **A look skipped twice is held (#385).** `soloagile card skip-look <n>` counts a "Not looked
  yet" (`not looked yet: once, <date>`). The second time it takes what the look waits for and
  writes `held: <that>`: the card shows as Later and isn't asked until `card move <n> look`.
- **Old looks are asked by milestone (#382).** `soloagile card old-looks` lists looks over 14
  days old; `card old-looks M3 approve|drop|park <numbers>` applies one answer to them, all or
  nothing, with `--why` for a drop and `--waits-for` for a park.
- **A yes sticks until the merge (#384).** A card approved before it is merged waits in Doing
  with `approved <date>: waits for its merge and checks` (`card move <n> doing --approved`),
  and goes to Done with `card move <n> done --merged "<check>"`, with no second look. Any
  other lane, or building it again (design or develop), drops the yes and says so.
- **A long run reports by itself (#387).** During an away run, `soloagile usage` prints a short
  status report once 30 minutes have passed since the last one: now, next, ready, what's
  left and what waits on the user.
- **`/soloagile:retro` closes a milestone.** Claude drafts a few points under each part from the
  milestone's cards, decisions and commits, and the user picks, with room for their own. Open
  questions are asked first, one by one. The retro is saved in `decisions.md`; each
  change they pick becomes an Ideas card; their "what's next" picks become the next
  milestone in `plan.md`, as `not started`. Then the milestone is set to done and its
  release note written.
- **Time passing doesn't hold a card open.** A "done when" that needs days to pass, or a
  look that waits on an outside event, is approved on what was built. The rest becomes a
  follow-up card with a `not before <date>` line.

## How it stays up to date

| When | What happens |
|---|---|
| Claude starts a task | Its card moves to **Doing**: `soloagile card move <number> doing` |
| A Doing card reaches its next stage | Claude changes the stage on its line: `design`, `develop`, `test`, `release` |
| A card's work is built | Claude runs the checks and `soloagile shots`, and writes the card's `tested:` line |
| Live, needs the user to see it | Claude commits the work, then the card moves to **Needs your look**. Built but not yet live stays in **Doing** |
| Claude starts a card of 3 points or more | It goes to **Needs your decision** as a design card, with a picture on each option for anything visual. The user's yes moves it to **Doing** as `develop` |
| Claude needs a decision | Card goes in **Needs your decision** (this replaces QUESTIONS.md) |
| Claude needs the user to pick a name | It checks each name is unused where a clash would matter, and offers plain names that say what the thing is |
| The user approves or answers | Card moves to **Done**, without its "to look" line; the answer goes to `decisions.md`. `soloagile archive` then moves the card's text to `finished-cards.md` |
| A deploy | The cards whose work went live move to **Needs your look**, and a release note lists them |
| A milestone's last card is approved | `/soloagile:retro`: the user picks what worked, what to change and what's next. Then the milestone is set to done and its release note is written, listing the cards whose work shipped in it |
| Claude creates anything with an address (site, port, artifact, doc, repo) | It goes in `links.md` straight away |
| Any `pm/*.md` file is edited | A hook rebuilds `pm/index.html`. Open pages refresh themselves within a few seconds, once any open card is closed |
| A session starts after a plugin update | Its project's page, built by the older version, is rebuilt, and so is every other project's old page on the home page, so all of them show the new look without a card moving |
| A session starts in a window that loaded an older soloagile than the one installed | The user and Claude are told both versions, and to type `/reload-plugins`, seen to work in 1.40.0 (#374): commands hand themselves to the newest install, but skills don't (#369) |
| A session starts in a project with `pm/` | Claude gets the 10-line rule digest (`digest.md`), the waiting and Doing cards, the top 5 of Up next and the habits on in one line, about 4 KB; `soloagile rules` prints the full rules (#318) |
| A card changes lane, stage, points, milestone or title | The same rebuild adds a line to `history.md`, with the time |
| `/soloagile:catchup` | Reads the board without its finished cards: the two "Needs your…" columns first, then Up next |
| `/soloagile:save` | Tidies the board against the git log, runs `soloagile archive`, which also takes Done cards past their 48 hours off the board, and keeps NEXT_SESSION.md short |
| Starting a new project | `/soloagile:init` runs automatically and creates `pm/` from starter files |
| An existing project gets its page | `/soloagile:init` builds the board, plan and release notes from its handoff files, then shrinks those files |
| The user says "what needs me" | `/soloagile:needs` asks about every waiting card as multiple choice, moves the cards and logs the answers |
| The user says "status report" or "eta" | `/soloagile:status` says what `soloagile status` prints, in one short answer, and the work goes on |
| A session opens, or after `/clear` or a compaction | A hook shows what waits on the user, and gives Claude the short rules (`rules.md`) and the board |
| The user says "catch me up", "commit", "done for today", or "retro" | Claude runs `/soloagile:catchup`, `/soloagile:commit`, `/soloagile:save`, or `/soloagile:retro` |
| The user says "deploy" or "ship it" | Claude deploys the way the project's own docs say |
| A session ends, or `/clear` | If the user turned that option on at install: a hook commits and pushes any changed `pm/*.md`, NEXT_SESSION.md or QUESTIONS.md, and nothing else |

The whole flow, for the user, is the home page's Session flow tab (`template/flow.md`).

## The user's own tools (1.38.0)

soloagile names no one's tools. It finds what is installed and follows a list the user approved.

- **Found (#355).** `soloagile tools` reads Claude Code's own files, never writing them:
  `plugins/installed_plugins.json`, the plugins a claude.ai account brings
  (`plugins/synced/*/manifest.json`), `skills/*/SKILL.md`, and the names, only the names, of
  the MCP servers in `~/.claude.json` and the project's `.mcp.json`, with the ones switched
  off for the project there read as off. `CLAUDE_CONFIG_DIR` moves them all.
- **The list (#356)** is `~/.soloagile/tools.json`, which may be a link to a copy in git:
  `types`, the project types, and `tools`, one entry a tool, keyed `plugin:<name>@<marketplace>`,
  `skill:<name>`, `mcp:<server>` or `agent:<name>`. Each has `types` (`["all"]`, or `[]` for no
  project) and may have `stages`: `interview`, `plan`, `parts`, `deploy`, `retro`, each with what
  the tool does then. `/soloagile:tools` drafts it, asks once, and saves with `soloagile tools
  save`, which refuses a wrong list whole, and a list that is a link to a missing file. A tool installed later is offered once, at a session start.
- **Switched per project (#357).** `soloagile tools type "<type>"` writes `enabledPlugins`,
  `skillOverrides` and `deniedMcpServers` in the project's `.claude/settings.local.json`, only
  where a tool's state must change. The user's own switch in that file wins; a file in git, or
  not JSON, is refused untouched; where nothing ignores the file, `.git/info/exclude` does.
  soloagile never turns itself off, and an agent has no switch. `~/.soloagile/projects.json`
  holds each project's type, extras, and what each switch was, for `soloagile tools undo`; a read-only
  folder is named with its fix and nothing changes (#370); a
  renamed folder is known by the switches that moved with it. `--also` adds to the extras,
  `--without` takes one off.
- **A new project (#358, #359).** `/soloagile:init` interviews in two rounds
  (`skills/init/interview.md`), gives the project its type, runs the tools listed for `plan`,
  shows one plan and asks once before it fills the board.
- **Later moments (#360).** The session start and `soloagile rules` carry one line naming the
  tools to offer when planning a milestone, before buying or wiring, before the first deploy
  and at the retro, or nothing when there are none. `soloagile tools for <stage>` says what
  each does. The user picks; an away run doesn't offer.

## Away runs, parallel helpers and guard rails (1.35.0)

- **Away weighs its work against the time away (#328).** Its plan line compares
  `soloagile guess --batch` with how long the user will be away; under half, its first
  question round offers Ideas cards that have a done when to move into Up next.
- **A live away run shows on the page (#330).** `soloagile away start` writes `pm/away.json`;
  the page shows a strip under the title, `Away · #318 in hand · 4 done · likely 15:40`,
  updated at each card move, and the save removes it.
- **When Up next runs dry (#329)**, away uses what usage is left to ready the next planning
  session: options (with pictures for visual work) on waiting 3+ point cards with no chosen
  approach, and `draft done when:` lines on Ideas. It builds no unapproved card.
- **Away ends on `Saved. Type /clear now.` (#331)**, not another save.
- **Projects take turns on shared things (#332).** `soloagile lock <name> --card <n>` takes a
  machine-wide lock (a file in `~/.local/state/soloagile/locks`, naming the project, the card
  and the session's process); `soloagile unlock <name>` frees it. A second taker is refused
  (exit 2), and an away run builds another card meanwhile. A card that needs one says so in
  a `needs: godot` line. A lock whose process is gone is stale and cleared by the next taker.
- **Parallel helpers keep the fleet's checks (M46).** Each helper commits its failing tests
  first as `tests: #<n> …`, and `soloagile tests-first <branch>` refuses a branch whose test
  files changed after that commit unless the card has a `tests changed:` line (#309). A project
  with tests kept elsewhere names those folders in `pm/settings.json`, such as
  `{"testFolders": ["tools/checks/"]}`, counted from the repo's root (#380). Each
  branch gets `soloagile fleet scan` before it merges, hits going on the card (#310); a 3+
  point or risky card's branch gets one blind Milo review, each finding checked once (#311).
  A helper adds no new package unless its card names it (#314), and runs on Sonnet for 1-2
  point cards, Opus for 3+ point or risky ones (#316). The guard (`hooks/fleet-guard.js`)
  refuses any helper working in a `.claude/worktrees` copy tokens, keys and .env, as it does
  fleet agents (#312).
- **The fleet is gone (#349).** Parallel helpers build everything since 2026-11-19. What
  they use of it is in `src/review.js`: `soloagile fleet scan`, `review`, `milo` and
  `clash`. Its skill, Tobin, Cora, Rufus and its habit are removed; old run pages under
  `pm/runs/` still show on the page.
- **Checks before Claude finishes (#313).** With the `check-on-stop` habit on (off by
  default), a Stop hook runs the commands under `## Checks` when a turn ends with
  uncommitted changes outside `pm/`. A failure goes back to Claude with its last 40 lines;
  after the third in a row Claude stops and reports. It never runs during an away run, once
  `soloagile usage` says stop, or while background work runs.
- **Long test output is cut to its last 100 lines (#323)**, in every project: a PreToolUse
  hook (`hooks/trim-tests.js`) rewrites a plain test command (`node --test`, `pytest`,
  `npm test`, `make test` and their kin, with no pipe, redirect or `&&`) to keep its last 100
  lines, its exit code kept. A test chained to a commit is never touched.
- **New projects get secret deny rules (#324).** `/soloagile:init` merges into
  `.claude/settings.json` a deny on reading `.env`, `.env.*`, `secrets/**`, `*.pem`, `*.key`
  and SSH keys, leaving existing rules alone.
- **A short session start (#318).** The session-start hook gives a 10-line digest of the
  rules (`digest.md`), the waiting cards, the top 5 of Up next and the habits on in one line:
  about 4 KB. `soloagile rules` prints the full rules when they are needed. The digest's
  compact instructions tell a compaction to keep the card in hand, failing test names and
  decisions made (#319).
- **Cards name what must keep working (#320).** `card add --still-works "…"` adds a line the
  pop-up shows; the build, and each parallel helper, adds a test for it.
- **Facts from docs get `[verify]` (#321)**, checked in the repo before the build, the result
  noted on the card.
- **Two strikes (#322).** After two failed fixes of the same problem Claude stops, notes the
  lesson on the card and suggests `/clear` with a rewritten prompt; an away run parks the
  card in Needs your decision and goes on.
- **A clean-up card every few milestones (#325):** the retro offers a refactor-only card when
  none ran in the last three milestones. **Tidy-up commits apart (#326):** moves, renames and
  reformatting commit apart from behaviour changes.
- **Releases (#315).** `tools/release.sh` runs `tools/validate.sh`, which passes
  `claude plugin validate .` with only the known `bin/` warning (claude.ai refuses files in
  `bin/`; Claude Code loads them, and the `soloagile` command stays there). Any other warning
  or error stops the release.

## What is in this repo

```
soloagile/
  .claude-plugin/         plugin.json and marketplace.json: what makes this repo a plugin and its own store
  bin/soloagile           `soloagile build [repo]`, `init`, `home`, `card`, `archive`, `board`, `finished`, `set`, `pictures`, `retake`, `cleanup`, `backup`, `rule`, `usage`, `sizes`, `link`, `shots <url>`, `design` and the hooks. On Claude's PATH while the plugin is on
  hooks/hooks.json        the hooks: the guard and test trim before a tool, rebuild after an edit, session start and end, the Stop check
  hooks/gate.sh           starts the guard, the test trim and the rebuild in Node only when each has work (#347)
  hooks/fleet-guard.js    the guard: helpers and fleet agents are refused tokens, keys and .env
  hooks/trim-tests.js     cuts a plain test command's output to its last 100 lines
  digest.md               the 10-line rule digest the session start gives
  src/review.js           a helper branch's checks before it merges: scan, review pack, Milo, clash, run pages (tested)
  src/lock.js             soloagile lock and unlock: machine-wide turns on shared things (tested)
  src/away.js             pm/away.json and the page's away strip (tested)
  src/stopcheck.js        the Stop hook's checks, with the check-on-stop habit (tested)
  src/testsfirst.js       soloagile tests-first: a helper's tests came before its code (tested)
  tools/release.sh        the only way to release; tools/validate.sh is its plugin check
  rules.md                the short rules the session-start hook gives Claude in a project with pm/
  skills/                 the nine skills: init, catchup, commit, needs, order, retro, save, away and parallel, typed `/soloagile:<name>`
  src/habits.js           habits: switches for ways of working, the Settings tab, soloagile set (tested)
  src/pictures.js         soloagile pictures and retake: a card's page of pictures, and its kept script (tested)
  src/cleanup.js          soloagile cleanup and backup, and the weekly run at session start (tested)
  src/rules.js            soloagile rule: a numbered standing rule in the project's CLAUDE.md; --remove takes one out (tested)
  src/usage.js            soloagile usage: the week's and the 5 hours' usage from a usage address, for away mode (tested)
  src/sizes.js            soloagile sizes: each size's usual build time from pm/history.md, with examples (tested)
  src/learning.js         the Reports tab's "Are the guesses learning?" (tested)
  src/guess.js            soloagile guess: a new card's time range from its finished cards; card add and the session start use it (tested)
  src/next.js             soloagile next: the board in a few lines and the one next move; the catchup skill loads it (tested)
  src/status.js           soloagile status: now, next, when the next build is ready, what is blocked; the status skill says it (tested)
  src/switch.js           a project's type, its tool switches and their undo, the tools for a moment (tested)
  src/toollist.js         the user's own tool list, checked and saved whole (tested)
  src/tools.js            the plugins, skills and MCP servers installed, on or off in a project (tested)
  src/settings.js         where things are: worked out, or read from ~/.soloagile/settings.json (tested)
  src/session.js          the session hooks: start summary, handoff commit at the end
  src/board.js            reads board.md into columns (tested)
  src/card.js             soloagile card: add, move, note, choose, reword, unnote, drop, set and show, each checked before it is written; soloagile milestone move (tested)
  src/archive.js          finished-cards.md: finished cards' text, kept off the board (tested)
  src/history.js          writes history.md: every card move, with its time (tested)
  src/reports.js          the Reports tab: charts worked out from history.md (tested)
  src/hook.js             the rebuild hook
  src/shots.js            soloagile shots: four screenshots with nobody watching, after any clicks and typing (tested)
  src/design.js           soloagile design: a picture of a mock-up, under an option on a waiting card (tested)
  src/home.js             the home page: the waiting list and the projects
  src/init.js             soloagile init
  template/page.html      the page: six tabs, light/dark, phone-width
  template/home.html      the home page: the waiting list, one row per project, and the Session flow tab
  template/flow.md        the Session flow tab's text
  template/head.html      shared styles, the theme toggle and the Awake switch; refresh.html is the live refresh
  template/guide.html     the "?" button and the command guide it opens, on both pages
  template/awake.html     the Awake button, which keeps the computer from sleeping, on both pages
  vendor/marked.esm.js    Markdown renderer (MIT)
  starter/pm/*.md         starter files for new projects
  extras/page-server/     optional: a sample page server, for reading the pages from another device
  test/                   node --test
```

## Risks

- **Two sources of truth creeping back.** NEXT_SESSION.md could grow a task list
  again. Rule: tasks live only in `board.md`.
- **The board drifting from reality** if a card move is forgotten mid-session.
  `/soloagile:save` checks the board against the git log.
- **A website serving `pm/`.** Some sites deploy straight from the repo root.
  Guard with `.dockerignore`, and check before a first deploy.
