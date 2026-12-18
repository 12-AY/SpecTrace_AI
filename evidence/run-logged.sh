#!/usr/bin/env bash
# usage: evidence/run-logged.sh <output file> <command...>
# Writes date, commit, node version and the exact command, then the raw output. The exit code is the last line; this script always exits 0.
out=$1; shift
mkdir -p "$(dirname "$out")"
{
  echo "date: $(date -u +%FT%TZ)"
  echo "commit: $(git rev-parse --short HEAD)"
  echo "node: $(node -v)"
  echo "command: $*"
  echo "-----"
  "$@" 2>&1
  rc=$?
  echo "-----"
  echo "exit code: $rc"
} > "$out"
tail -3 "$out"
exit 0
