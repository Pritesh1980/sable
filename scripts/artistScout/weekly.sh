#!/bin/bash
# Weekly Sable Scout run (#310), started by launchd (local.sable.scout.plist).
# Reads keys from ~/.config/sable-scout/env, the newest backup in ~/Downloads,
# and emails the digest when Resend is set up; otherwise it leaves a preview.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "== $(date -u +%FT%TZ) scout weekly"
node scripts/artistScout/run.js --backup latest --deliver "$@"
