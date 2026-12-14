#!/bin/sh
# usage: gate.sh guard|trim|rebuild   (from hooks/hooks.json; the hook's JSON on stdin)
# Starts Node only when the hook has work (#347, the user's pick b, Fable's finding 15). Every
# Bash call started Node three times, about 360 ms, in every project:
#   guard    only a subagent's call is guarded, and only a subagent's JSON has agent_type
#   trim     only a test command is trimmed, so the command must name a test runner
#   rebuild  only a pm/*.md edit, or a session folder with pm/board.md or pm/plan.md
# When it can't tell, it starts Node, which decides as before.
here=$(dirname "$0")
input=$(cat)
case "$1" in
  guard)
    case "$input" in *'"agent_type"'*) ;; *) exit 0 ;; esac
    printf '%s' "$input" | exec node "$here/fleet-guard.js" ;;
  trim)
    printf '%s' "$input" | grep -qE '(node[[:space:]]+--test|(npm|pnpm)[[:space:]]+(run[[:space:]]+)?test|yarn[[:space:]]+test|pytest|make[[:space:]]+test|cargo[[:space:]]+test|go[[:space:]]+test)' || exit 0
    printf '%s' "$input" | exec node "$here/trim-tests.js" ;;
  rebuild)
    case "$input" in
      *'/pm/'*'.md"'*) ;;
      *)
        cwd=$(printf '%s' "$input" | sed -n 's/.*"cwd"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
        if [ -n "$cwd" ] && [ ! -f "$cwd/pm/board.md" ] && [ ! -f "$cwd/pm/plan.md" ]; then exit 0; fi ;;
    esac
    printf '%s' "$input" | exec "$here/../bin/soloagile" hook ;;
esac
exit 0
