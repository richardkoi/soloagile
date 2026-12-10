# Deploying soloagile

soloagile is a Claude Code plugin, so there is no server to deploy: it is installed into
Claude Code from GitHub, and each project's page is a file Claude writes.

## Install

In Claude Code:

```
/plugin marketplace add richardkoi/soloagile
/plugin install soloagile@soloagile
```

It needs Node 22 or newer and git. Then, in a project's folder, `/soloagile:init`.

## Update

In a terminal:

```bash
claude plugin marketplace update soloagile
claude plugin update soloagile@soloagile
```

Start a new session afterwards (or `/clear`): hooks and skills load when a session starts.
The first session after an update rebuilds every project's page in the new look.

## Run from a local copy

To try changes before a release, point Claude Code at the folder:

```
claude --plugin-dir /path/to/soloagile
```

Run the tests with `node --test` (about 540 tests, 45 seconds; some open a headless Chrome)
and the plugin check with `tools/validate.sh`.

## Release

Write the version's note in `pm/releases.md` first (`## <date> · soloagile <version>: …`).
Then release only with `tools/release.sh <version> "<what it brings>"`. It refuses an old version, then
runs the tests, the plugin check (`tools/validate.sh`: only the known `bin/` warning may
pass) and the trigger tests (`claude plugin eval`, about $1), and only then bumps the
version, tags, pushes and writes the GitHub release from `pm/releases.md`. It needs `gh`
signed in, and ends by updating the installed plugin.

## Optional page server

To read the pages from a phone, `extras/page-server` is a small server for the folder
that holds your projects; see its README.
