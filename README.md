# soloagile

Agile for one person and Claude. A [Claude Code](https://claude.com/claude-code) plugin
that gives every project a private page, and keeps it current as the work happens.

![A project's board: Ideas, Up next, Doing, Waiting on you and Done](docs/board.png)

The page shows six things: the **board**, the **plan**, **reports**, the **release notes**,
brief **docs**, and **links** to everything Claude creates. You read it; Claude writes it. Each card in
Doing says when it should be done, "by 19:40", and turns amber once it runs over.
To change anything, you tell Claude.

## Install

In Claude Code:

```
/plugin marketplace add richardkoi/soloagile
/plugin install soloagile@soloagile
```

It needs **Node 22 or newer** and **git**. It is for Claude Code on a computer, in the
terminal, the desktop app or an editor.

So far it has been tried on Linux only, with Chrome, Chromium and Brave. A Mac, Windows,
Firefox and Safari are untried.

It has one option: commit and push the board when a session ends. It is off unless you
turn it on, in `/config`.

## Start

Open Claude in a project's folder and type:

```
/soloagile:init
```

Claude gives the project a `pm/` folder and builds its page. A project that already has
notes or a to-do list gets its board built from those. Claude prints the page's link:
open it in a browser and leave it open. It refreshes itself as cards move.

For a long session, press **Awake** in the page's header: while the page is on screen, the
computer won't go to sleep. The screen stays lit too, and each browser remembers the choice.
The page follows the computer's light or dark setting; the header's theme picker can fix it
to Light or Dark instead.

## What you say

| You say | What happens |
|---|---|
| "catch me up" | Where you left off, what moved, what waits on you and what's next |
| "what needs me" | Every waiting card as a multiple-choice question |
| "commit" | Claude reads the changes, runs the checks, then commits and pushes |
| "done for today" | Claude tidies the board and writes a note for next time |
| "retro" | At a milestone's end: what worked, what to change, what's next |
| "I'm off to bed" | Claude asks every waiting question now, weighs Up next against your time away (offering Ideas to move up when there's little), builds while you're away, and saves. The page shows the run live: `Away · #318 in hand · 4 done · likely 15:40`. When Up next runs dry, it readies your next planning session instead. It ends on "Saved. Type /clear now." |
| "build these in parallel" | Helpers build independent cards at once, each in its own copy of the code, then Claude merges them. Each helper commits failing tests first, adds no new package its card doesn't name, and is refused keys, tokens and .env; each branch gets a security scan, and a big or risky one a blind review, before it merges |
| "what order should we build these in?" | Claude suggests an order for the milestones and Up next with a reason each, asks you questions to tweak it, then applies it. "Put #12 first" just moves that card |

Each habit, away mode among them, can be switched off on the page's Settings tab.

Each one is also a command, such as `/soloagile:catchup`.

## Guard rails

- **Checks before Claude finishes.** With the `check-on-stop` habit on (`soloagile set
  check-on-stop on`), a turn that leaves uncommitted changes runs the project's checks first,
  and a failure goes back to Claude, three tries at most.
- **Short test output.** A plain test command's output is cut to its last 100 lines in every
  project, its exit code kept.
- **Secrets stay unread.** `/soloagile:init` gives a project deny rules for `.env`,
  `secrets/` and key files, merged into any settings it has.
- **Turns on shared things.** `soloagile lock godot --card 12` stops two projects using
  Godot, the graphics card or a laptop at once; `soloagile unlock godot` frees it, and so
  does the card's move to Needs your look.
- **A usage stop that holds.** `soloagile usage` exits 4 when the usage address gives no
  reading, and away stops after two in a row, so a run never goes on without its 98% stop.
- **Light hooks.** In a folder with no `pm/`, a Bash call starts no Node for soloagile's
  hooks: about 28 ms for all three.
- **A small session start.** Each session gets a 10-line digest of the rules, about 4 KB;
  `soloagile rules` prints them in full.
- **Cards say what must keep working**, with `card add --still-works "…"`, and the build
  tests it.

The build fleet (a crew of helpers per card) is retired and its code gone: parallel helpers do the job, with
the checks they kept from it (`soloagile fleet scan`, `review`, `milo` and `clash`).

## How the work goes

Every card goes round six stages, and a bar on the card shows how far round it is:

**Plan → Design → Develop → Test → Release → Feedback**

- A card of 3 points or more waits for your yes on its design before any code.
- A card reaches you already tested, with a line saying what was checked.
- Only your yes moves a card to Done.

The lane called **Waiting on you** holds what needs your answer or your look, so you
can tell at a glance whether Claude is waiting for you.

<img src="docs/phone.png" alt="The board on a phone: Waiting on you comes first" width="300">

The Reports tab charts the project from the board's own history: points built and
approved, cards in each lane over time, and how long cards of each size took.

![The Reports tab: a burn-up chart of story points](docs/reports.png)

## Where things are

- **In each project:** `pm/`, a few small Markdown files and the page built from them,
  `pm/index.html`. The Markdown is committed; the page is not.
- **On your computer:** `~/.soloagile/`, which holds a home page listing every project
  in the same folder, and an optional `settings.json`.
- **No server.** A page opens as a file. To read your pages from a phone, there is a
  small optional server in [`extras/page-server`](extras/page-server).
- **In Herdr:** if you run Claude Code inside [Herdr](https://herdr.dev), the add-ons in
  [`herdr/`](herdr) show the board in a window on F3 and alert you when a card waits on
  you. `soloagile herdr` installs them and keeps them up to date. Other tools can read the board too, with `soloagile board --json`.

The format of every file, and each rule Claude follows, is in [SPEC.md](SPEC.md). Installing,
updating and releasing are in [DEPLOYMENT.md](DEPLOYMENT.md).

## Screenshots

At the Test stage Claude takes four screenshots of anything seen in a browser: desktop
and phone width, dark and light. That needs Chrome, Chromium, Edge or Brave on the
computer. Without one, everything else still works.

`soloagile shots <url>` takes them. It can click, type and press a key first (`--click`,
`--type`, `--press`), take the whole page (`--full`), and wait for a slow page, such as a
map that draws after its data arrives (`--wait "<words or selector>"`). `soloagile shots
--card <n>` shoots a card's page before it is merged: it builds the page from that
card's own copy of the code (`.claude/worktrees/card-<n>`) first.

## Release notes

What each version brings is on [GitHub's Releases page](https://github.com/richardkoi/soloagile/releases).

## Licence

MIT. Icons are from [Lucide](https://lucide.dev) (ISC), and Markdown is rendered by
[marked](https://marked.js.org) (MIT); both licences are in `vendor/`.
