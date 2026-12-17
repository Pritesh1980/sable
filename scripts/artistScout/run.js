// CLI entrypoint for Sable Artist Scout prototype.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildTasteProfile,
  loadHistory,
  loadInput,
  recordDismissals,
  recordSent,
} from './profile.js'
import {
  DEFAULT_GEMINI_MODEL,
  fetchGeminiGroundedCandidates,
  fetchRosterCandidates,
  mergeAndRankCandidates,
} from './sources.js'
import { normalizeAppUrl, renderHtmlDigest, renderMarkdownDigest } from './render.js'
import { sendViaResend } from './send.js'
import { loadThumbnails } from './thumbnails.js'
import { DEFAULT_BACKUP_DIRS, DEFAULT_ENV_FILE, STALE_BACKUP_DAYS, findLatestBackup, loadScoutEnv } from './config.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT_DIR = path.join(HERE, 'out')
const DEFAULT_HISTORY_PATH = path.join(HERE, 'history.json')
const DEFAULT_PREVIEW_APP_URL = 'https://pritesh1980.github.io/sable'

const HELP_TEXT = `
Sable Artist Scout (prototype)

Usage:
  node scripts/artistScout/run.js [options]

Options:
  --backup <path>     Sable v1/v2 backup JSON (defaults to DEFAULT_ARTISTS);
                      "latest" picks the newest tattoo-backup-*.json in
                      SCOUT_BACKUP_DIR (default ~/Downloads and iCloud
                      Drive's Downloads)
  --count <n>         Number of picks to include (default: 5)
  --out <dir>         Directory for .md and .html previews
  --history <path>    Path to sent/dismissed JSON history
  --thumbnails <path> Include approved images from a private JSON manifest
  --app-url <url>     Sable app URL for Quick Add links (required with --send)
  --model <id>        Gemini model ID (default: ${DEFAULT_GEMINI_MODEL})
  --offline           Discover from local seeds only (explicit --send still delivers)
  --no-web            Skip live studio/convention HTML fetches
  --no-gemini         Skip Gemini Search grounding even if GEMINI_API_KEY is set
  --ignore-history    Ignore previously sent handles when building previews
  --record            Save selected handles to history even without --send
  --dismiss <handles> Comma-separated handles to exclude in future runs, then exit
  --send              Send the digest via Resend (requires RESEND_API_KEY and --app-url)
  --deliver           Send if Resend, recipient and app URL are all set; otherwise
                      write the preview and say what is missing (weekly job)
  --to <email>        Recipient email (or SCOUT_EMAIL_TO)
  --from <email>      Sender email (or SCOUT_EMAIL_FROM)
  --help              Show this help text
`.trim()

export function parseArgs(argv = [], env = process.env) {
  const opts = {
    backup: '',
    count: 5,
    out: DEFAULT_OUT_DIR,
    history: DEFAULT_HISTORY_PATH,
    thumbnails: '',
    appUrl: env.SCOUT_APP_URL || '',
    model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    offline: false,
    noWeb: false,
    noGemini: false,
    ignoreHistory: false,
    record: false,
    send: false,
    deliver: false,
    to: env.SCOUT_EMAIL_TO || '',
    from: env.SCOUT_EMAIL_FROM || 'Sable Scout <onboarding@resend.dev>',
    dismiss: '',
    help: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => argv[++i] || ''
    if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--backup') opts.backup = next()
    else if (arg === '--count') opts.count = Math.max(1, Math.min(20, Number(next()) || 5))
    else if (arg === '--out') opts.out = next() || DEFAULT_OUT_DIR
    else if (arg === '--history') opts.history = next() || DEFAULT_HISTORY_PATH
    else if (arg === '--thumbnails') {
      const value = argv[i + 1]
      if (!value?.trim() || value.trimStart().startsWith('-')) {
        throw new Error('--thumbnails requires a manifest path')
      }
      opts.thumbnails = next()
    }
    else if (arg === '--app-url') opts.appUrl = next() || opts.appUrl
    else if (arg === '--model') opts.model = next() || opts.model
    else if (arg === '--offline') opts.offline = true
    else if (arg === '--no-web') opts.noWeb = true
    else if (arg === '--no-gemini') opts.noGemini = true
    else if (arg === '--ignore-history') opts.ignoreHistory = true
    else if (arg === '--record') opts.record = true
    else if (arg === '--send') opts.send = true
    else if (arg === '--deliver') opts.deliver = true
    else if (arg === '--to') opts.to = next()
    else if (arg === '--from') opts.from = next()
    else if (arg === '--dismiss') opts.dismiss = next()
  }
  return opts
}

export async function runScout(
  argv = process.argv.slice(2),
  env = process.env,
  { fetchImpl = globalThis.fetch, lookupImpl, now = new Date() } = {}
) {
  const opts = parseArgs(argv, env)
  if (opts.help) {
    console.log(HELP_TEXT)
    return { help: true }
  }

  if (opts.dismiss) {
    const handles = opts.dismiss.split(',').map((h) => h.trim()).filter(Boolean)
    const { added } = recordDismissals(opts.history, handles)
    console.log(`Dismissed ${added.length} handle(s): ${added.join(', ') || '(already dismissed)'}`)
    return { dismissed: added }
  }

  let delivery = opts.send ? 'send' : 'preview'
  if (opts.deliver && !opts.send) {
    const missing = [
      !env.RESEND_API_KEY && 'RESEND_API_KEY',
      !opts.to && 'SCOUT_EMAIL_TO',
      !normalizeAppUrl(opts.appUrl) && 'SCOUT_APP_URL',
    ].filter(Boolean)
    if (missing.length) delivery = `preview only (missing ${missing.join(', ')})`
    else { opts.send = true; delivery = 'send' }
  }

  if (opts.send && !normalizeAppUrl(opts.appUrl)) {
    throw new Error('--app-url or SCOUT_APP_URL must be an http(s) URL when --send is passed (refusing to link real emails to the public demo).')
  }

  let backupAgeDays = null
  if (opts.backup === 'latest') {
    const dirs = env.SCOUT_BACKUP_DIR ? [env.SCOUT_BACKUP_DIR] : DEFAULT_BACKUP_DIRS
    const latest = findLatestBackup(dirs, { now })
    if (!latest) throw new Error(`--backup latest: no tattoo-backup-*.json in ${dirs.join(' or ')}. Export one from Sable (Settings → Export backup).`)
    opts.backup = latest.path
    backupAgeDays = latest.ageDays
  }

  const input = loadInput({ backupPath: opts.backup })
  const history = loadHistory(opts.history)
  const sentHandles = opts.ignoreHistory ? [] : history.sent.map((entry) => entry.handle)
  const profile = buildTasteProfile({
    artists: input.artists,
    ideas: input.ideas,
    dismissed: [...input.dismissed, ...history.dismissed],
    sentHandles,
  })

  const allowWeb = !opts.offline && !opts.noWeb
  const allowGemini = !opts.offline && !opts.noGemini
  const roster = await fetchRosterCandidates(profile, { allowWeb, fetchImpl, lookupImpl })
  const gemini = allowGemini
    ? await fetchGeminiGroundedCandidates(profile, {
        apiKey: env.GEMINI_API_KEY || '',
        model: opts.model,
        fetchImpl,
        count: Math.max(opts.count + 3, 8),
      }).catch((err) => ({
        candidates: [],
        groundingUrls: [],
        skipped: true,
        reason: err?.message || 'Gemini search failed',
      }))
    : { candidates: [], groundingUrls: [], skipped: true, reason: opts.offline ? '--offline' : '--no-gemini' }

  const picks = await mergeAndRankCandidates(
    [...gemini.candidates, ...roster.candidates],
    profile,
    { count: opts.count, verifyUrls: allowWeb, fetchImpl, lookupImpl }
  )

  const generatedAt = now.toISOString()
  const { byHandle: thumbnails, warnings: thumbnailWarnings } = loadThumbnails(opts.thumbnails, picks)
  const meta = {
    generatedAt,
    sourceLabel: input.sourceLabel,
    appUrl: opts.appUrl || DEFAULT_PREVIEW_APP_URL,
    staleBackupDays: backupAgeDays !== null && backupAgeDays > STALE_BACKUP_DAYS ? backupAgeDays : null,
  }
  const md = renderMarkdownDigest({ picks, profile, meta })
  const html = renderHtmlDigest({ picks, profile, meta, thumbnails })

  mkdirSync(opts.out, { recursive: true })
  const stamp = generatedAt.slice(0, 10)
  const mdPath = path.join(opts.out, `digest-${stamp}.md`)
  const htmlPath = path.join(opts.out, `digest-${stamp}.html`)
  writeFileSync(mdPath, md, 'utf8')
  writeFileSync(htmlPath, html, 'utf8')

  // An empty digest is a note to the operator, not an email.
  if (opts.send && picks.length === 0) {
    opts.send = false
    delivery = 'not sent (no picks)'
  }

  let sentResult = null
  if (opts.send) {
    const subject = `Sable Scout (${stamp}) — ${picks.length} artists worth a look`
    const attachments = [...thumbnails.values()].map(({ cid, filename, mimeType, content }) => ({
      content_id: cid,
      filename,
      content_type: mimeType,
      content,
    }))
    const deliveryHtml = attachments.length
      ? renderHtmlDigest({ picks, profile, meta, thumbnails, imageMode: 'cid' })
      : html
    sentResult = await sendViaResend({
      apiKey: env.RESEND_API_KEY || '',
      from: opts.from,
      to: opts.to,
      subject,
      html: deliveryHtml,
      text: md,
      attachments,
      fetchImpl,
    })
  }

  if (opts.send || opts.record) {
    recordSent(opts.history, picks, generatedAt)
  }

  const summary = {
    source: input.sourceLabel,
    backupAgeDays,
    picks: picks.length,
    thumbnails: thumbnails.size,
    thumbnailWarnings,
    webPagesChecked: roster.diagnostics.checkedUrls.length,
    webErrors: roster.diagnostics.errors.length,
    geminiStatus: gemini.skipped ? `skipped (${gemini.reason})` : `returned ${gemini.candidates.length} grounded candidates`,
    sent: Boolean(sentResult),
    delivery,
    mdPath,
    htmlPath,
  }
  console.log(JSON.stringify(summary, null, 2))
  return { ...summary, picksList: picks, md, html }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
if (isDirect) {
  // Only a real run reads the private env file; tests pass their own env.
  runScout(process.argv.slice(2), loadScoutEnv(process.env.SCOUT_ENV_FILE || DEFAULT_ENV_FILE)).catch((err) => {
    console.error(`[artist-scout] ${err.message}`)
    process.exit(1)
  })
}
