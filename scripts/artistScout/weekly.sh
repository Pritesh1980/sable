#!/bin/bash
# Weekly Sable Scout run (#310), started by launchd (local.sable.scout.plist).
# Reads keys from ~/.config/sable-scout/env, the newest backup in ~/Downloads
# or iCloud Drive's Downloads, and emails the digest when Resend is set up.
# A run that fails or sends nothing posts a macOS notification, so a quiet
# Saturday never means a silent failure.
set -uo pipefail
cd "$(dirname "$0")/../.."
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
LOG="$HOME/Library/Logs/sable-scout.log"

notify() {
  # The message is an argument, never part of the AppleScript source.
  osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Sable Scout"' -e 'end run' "$1" >/dev/null 2>&1 || true
}

echo "== $(date -u +%FT%TZ) scout weekly"
summary=$(mktemp)
trap 'rm -f "$summary"' EXIT

if ! node scripts/artistScout/run.js --backup latest --deliver "$@" | tee "$summary"; then
  notify "The weekly run failed. Details: $LOG"
  exit 1
fi

if ! grep -q '"sent": true' "$summary"; then
  delivery=$(sed -n 's/.*"delivery": "\(.*\)",*$/\1/p' "$summary" | head -1)
  notify "No email this week: ${delivery:-see $LOG}. The preview is in scripts/artistScout/out."
fi
