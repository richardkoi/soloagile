---
name: tools
description: Sort the user's own Claude Code tools (plugins, personal skills, MCP servers) by project type and by the moment each one helps, in one table they approve. Use when the user says "sort my tools", "set up my tool list", "which plugins does this project need", or wants a project to load only the tools it needs.
argument-hint: "[optional: what to change, e.g. \"the printer skill is for games too\"]"
allowed-tools: Read, Write, AskUserQuestion, Bash(soloagile tools:*), Bash(echo:*), Bash(${CLAUDE_PLUGIN_ROOT}/bin/soloagile:*)
---

The user wants their tools sorted, so each project gets the ones it needs and no others.
What they said about it, if anything: **$ARGUMENTS**

Installed here, on or off in this project:
!`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" tools 2>&1 || echo "none"`

Their list so far:
!`"${CLAUDE_PLUGIN_ROOT}/bin/soloagile" tools list 2>&1 || echo "none"`

With no tools installed, say so in one line and stop: soloagile works without a list.

**What the list says.** Each tool has:
- `types`: the project types it is for. They start as hardware, game, web app and other; add
  one the user's projects call for, such as an Android app. `["all"]` is for a tool every
  project uses, and `[]` for one no project needs, which is then off in every sorted project.
- `stages`: the moments Claude should offer it, if any, each with what it does then in a
  few words: `interview` (a new project's questions),
  `plan` (planning a project or a milestone), `parts` (before buying or wiring), `deploy`
  (before the first deploy), `retro`. Most tools need none: Claude uses them when asked.

A tool left out of the list is never switched on or off.

**Draft one table** from each tool's own description, reading its SKILL.md or asking the
user only where that isn't enough. Keep what their list already says, and mark what is new.
Leave out soloagile itself, tools you can't place, and a tool that is off in every project
because the user switched it off: name those under the table.

**Ask once**, with the table shown first: "Save this list?" with "Save it (Recommended)",
"Change something first" and "Leave it as it was". Say in the question what it changes: a
tool not listed for a project's type is off there, once that project is sorted, until it is
switched back on. Fold in what they say and show only the rows that changed before asking
again. Save nothing without a yes.

**Save** only the entries that are new or changed, as one JSON file in a temporary folder,
then run `soloagile tools save <file>`. It checks the list and names any mistake. The keys
are `plugin:<name>@<marketplace>`, `skill:<name>`, `mcp:<name>` and `agent:<name>`, spelled
as printed above; `null` in place of an entry takes a tool off the list.

    { "types": ["hardware", "game", "web app", "other"],
      "tools": { "skill:bench-notes": { "types": ["hardware"], "stages": { "parts": "checks what you own" } } } }

**Then this project**, when it has a `pm/` folder or the user asks: suggest its type from what
it is, and a tool or two it needs besides, and ask once. On a yes run `soloagile tools type
"<type>"`, with `--also <key>` for each extra (`--without <key>` takes one off again). It switches off the listed tools the type
doesn't need, in this project alone, and prints what changed. After the list changes,
`soloagile tools apply` works a sorted project out again; `soloagile tools undo` puts it back.

Finish with how many tools are listed, which types there are, and any tool left out.
