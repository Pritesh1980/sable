// Plumbing for an unattended weekly Scout run (#310): find the newest Sable
// backup, and read keys from a private env file outside the repo.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_ENV_FILE = path.join(os.homedir(), '.config', 'sable-scout', 'env')
export const DEFAULT_BACKUP_DIR = path.join(os.homedir(), 'Downloads')
export const STALE_BACKUP_DAYS = 30

// Only these keys are read from the file, so it can't change PATH, NODE_OPTIONS
// or anything else the process trusts.
const ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'RESEND_API_KEY',
  'SCOUT_APP_URL',
  'SCOUT_EMAIL_TO',
  'SCOUT_EMAIL_FROM',
  'SCOUT_BACKUP_DIR',
])

const BACKUP_NAME = /^tattoo-backup-(\d{4}-\d{2}-\d{2})(?: ?\(\d+\))?\.json$/

function unquote(value) {
  const v = value.trim()
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) return v.slice(1, -1)
  return v
}

// Values already in the environment win over the file.
export function loadScoutEnv(file = DEFAULT_ENV_FILE, env = process.env) {
  if (!file || !existsSync(file)) return { ...env }
  const fromFile = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const body = trimmed.startsWith('export ') ? trimmed.slice(7) : trimmed
    const eq = body.indexOf('=')
    if (eq < 1) continue
    const key = body.slice(0, eq).trim()
    if (!ENV_KEYS.has(key)) continue
    fromFile[key] = unquote(body.slice(eq + 1))
  }
  const merged = { ...fromFile }
  for (const [key, value] of Object.entries(env)) if (value !== undefined && value !== '') merged[key] = value
  return merged
}

// Newest by the date in the filename (what Sable writes), then by mtime for
// the browser's "(1)" duplicates of the same day.
export function findLatestBackup(dir = DEFAULT_BACKUP_DIR, { now = new Date() } = {}) {
  if (!dir || !existsSync(dir)) return null
  const found = []
  for (const name of readdirSync(dir)) {
    const match = name.match(BACKUP_NAME)
    if (!match) continue
    const full = path.join(dir, name)
    found.push({ path: full, date: match[1], mtime: statSync(full).mtimeMs })
  }
  if (!found.length) return null
  found.sort((a, b) => b.date.localeCompare(a.date) || b.mtime - a.mtime)
  const newest = found[0]
  const ageDays = Math.floor((now.getTime() - Date.parse(`${newest.date}T00:00:00Z`)) / 86_400_000)
  return { path: newest.path, date: newest.date, ageDays: Math.max(0, ageDays) }
}
