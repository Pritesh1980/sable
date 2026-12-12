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
