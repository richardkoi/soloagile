#!/usr/bin/env bash
# usage: tools/validate.sh
# Runs `claude plugin validate .` and passes when its only warning is the known bin/ one
# (claude.ai refuses a plugin with files in bin/; Claude Code loads it, and soloagile's
# command lives there, the user's choice on #315). Any other warning or error fails.
# SOLOAGILE_VALIDATE_CMD replaces the validate command, for tests.
set -uo pipefail
cmd=${SOLOAGILE_VALIDATE_CMD:-claude plugin validate .}
out=$($cmd 2>&1); code=$?
if [[ $code -ne 0 ]]; then
  printf '%s\n' "$out" >&2
  echo "validate: failed (exit $code)" >&2
  exit 1
fi
# The warnings are the "❯" lines between "Found N warning" and the next blank line.
others=$(printf '%s\n' "$out" | awk '/Found [0-9]+ warning/{w=1; next} w && /^[[:space:]]*$/{if (seen) exit; next} w{seen=1; print}' \
  | grep '❯' | grep -v '❯ bin: claude.ai refuses a plugin with files in its bin/ folder')
if [[ -n $others ]]; then
  printf '%s\n' "$others" >&2
  echo "validate: a warning besides the known bin/ one" >&2
  exit 1
fi
echo "validate: passed (only the known bin/ warning, if any)"
