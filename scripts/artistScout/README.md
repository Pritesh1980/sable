# Sable Artist Scout (Prototype)

Standalone weekly-digest prototype that reads your Sable taste profile and finds candidate artists from:

1. **Open studio & convention rosters** — saved studios (for example `No Regrets` studio pages and `Big London` line-ups) plus Sable's curated pool.
2. **Gemini + Google Search grounding** (optional when `GEMINI_API_KEY` is set) — searches real web pages for active UK/EU tattoo artists matching your style weights and unbooked Ideas, excluding everyone you already saved, dismissed, or received in past digests.

## Quick start (local HTML + Markdown preview)

Run against `DEFAULT_ARTISTS` + open studio/convention pages:

```bash
npm run scout
```

Run its unit tests:

```bash
npm run test:scout
```

Run against your own exported Sable JSON backup (**Settings → Export backup**):

```bash
npm run scout -- --backup ~/Downloads/tattoo-backup-2026-12-11.json
```

Include Google Search–grounded AI discovery:

```bash
GEMINI_API_KEY=... npm run scout -- --backup ~/Downloads/tattoo-backup-2026-12-11.json
```

Previews are written to `scripts/artistScout/out/digest-YYYY-MM-DD.md` and `.html` (gitignored).

## Optional approved portfolio thumbnails

Scout never searches for or downloads thumbnails. To attach a crop you have permission to use in the preview and email, save it under the gitignored `scripts/artistScout/thumbnails/` directory and put a private `manifest.json` beside it. For example:

```json
{
  "fictional.ink": {
    "file": "fictional-crop.jpg",
    "credit": "Fictional Ink",
    "sourceUrl": "https://example.com/portfolio",
    "permission": "Reference to a private record of the artist's approval"
  }
}
```

Use a relative filename, JPEG or PNG, up to 320 px on each side and 64 KiB. A 144 × 144 px crop works well; strip private metadata such as EXIF/GPS before exporting. Use a recipient-safe HTTPS link without credentials. The manifest records the operator's approval; Scout does not verify permission or share the permission reference.

```bash
npm run scout -- --offline --thumbnails scripts/artistScout/thumbnails/manifest.json
```

Thumbnails are matched only after Scout picks and ranks the artists. Missing rows leave a complete text entry, and skipped invalid rows are reported as `thumbnailWarnings` in the CLI summary. Markdown is unchanged. With explicit `--send`, approved thumbnails are inline attachments, not remote image URLs. Some email clients may hide inline images; the credit and artist links remain visible without them.

The local HTML preview embeds a copy of the artwork. Keep it in the gitignored default output directory or another private location, especially when setting `--out`. Do not commit it, the manifest, or the source files.

## Dismissing handles & avoiding repeats

Preview runs do **not** mark handles as sent unless you pass `--record` or `--send`. To exclude specific handles permanently:

```bash
npm run scout -- --dismiss handle1,handle2
```

## Optional email delivery (Resend)

When using `--send`, provide your own Sable app URL via `--app-url` or `SCOUT_APP_URL` so email Quick Add links point to your real account rather than the public local-only demo:

```bash
GEMINI_API_KEY=... RESEND_API_KEY=re_... SCOUT_APP_URL=https://your-sable-app.example \
  npm run scout -- \
  --backup ~/Downloads/tattoo-backup-2026-12-11.json \
  --send \
  --to you@example.com \
  --from "Sable Scout <onboarding@resend.dev>"
```

Each pick's **Open Quick Add** link carries its handle, name and styles (`/gallery?add=1&handle=…&name=…&tags=…`), so Sable opens Quick Add already filled in. Sable checks every field itself (`src/data/addLink.js`).

## Weekly run

`weekly.sh` runs Scout unattended: the newest `tattoo-backup-*.json` in `~/Downloads` or iCloud Drive's Downloads, where an iPhone export saved to iCloud Drive arrives (`--backup latest`); keys from `~/.config/sable-scout/env`; and `--deliver`, which emails the digest when Resend, a recipient and a valid app URL are all set, and otherwise writes the preview and names what's missing. A digest with no picks is never emailed. If the backup is more than 30 days old, the digest asks for a fresh export, because artists saved since would be suggested again.

A run that fails or sends nothing posts a macOS notification. The likeliest first failure is macOS privacy: a launchd job may not be allowed to read `~/Downloads` or iCloud Drive. If the notification says so, either give `/bin/bash` access in System Settings → Privacy & Security → Files and Folders (or Full Disk Access), or point `SCOUT_BACKUP_DIR` at an unprotected folder you save backups to.

1. Keys, outside the repo (only the keys in `env.example` are read):

   ```bash
   mkdir -p ~/.config/sable-scout && cp scripts/artistScout/env.example ~/.config/sable-scout/env && chmod 600 ~/.config/sable-scout/env
   ```

2. Try it once by hand from the main checkout:

   ```bash
   scripts/artistScout/weekly.sh
   ```

3. Schedule it for Saturdays at 08:00 (run from the main checkout):

   ```bash
   sed -e "s#REPO#$PWD#" -e "s#HOME#$HOME#g" scripts/artistScout/local.sable.scout.plist.example > ~/Library/LaunchAgents/local.sable.scout.plist && launchctl load ~/Library/LaunchAgents/local.sable.scout.plist
   ```

   The log is `~/Library/Logs/sable-scout.log`. To stop it: `launchctl unload ~/Library/LaunchAgents/local.sable.scout.plist`.
