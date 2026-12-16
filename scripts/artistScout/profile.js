// Loads the user's Sable taste profile (from a v1/v2 JSON backup or
// DEFAULT_ARTISTS) and persists sent/dismissed scout history locally.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_ARTISTS,
  DEFAULT_STUDIOS,
  STYLE_TAGS,
  parseInstagramHandle,
} from '../../src/data/artists.js'

const VALID_TAGS = new Set(STYLE_TAGS)

export function compareStrings(a, b) {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export function normalizeHandle(raw = '') {
  const parsed = parseInstagramHandle(String(raw || ''))
  if (parsed) return parsed.toLowerCase()
  const cleaned = String(raw || '').trim().replace(/^@/, '').toLowerCase()
  if (/^[a-z\d._]{1,30}$/.test(cleaned) && /[a-z\d]/.test(cleaned)) return cleaned
  return ''
}

function summarizeArtist(artist) {
  return {
    id: String(artist?.id || artist?.handle || ''),
    handle: String(artist?.handle || artist?.id || ''),
    name: String(artist?.name || ''),
    rank: Number.isFinite(Number(artist?.rank)) ? Number(artist.rank) : 999,
    tags: Array.isArray(artist?.tags) ? artist.tags.filter((t) => VALID_TAGS.has(t)) : [],
    styleNote: String(artist?.styleNote || ''),
    styleDescriptor: String(artist?.styleDescriptor || ''),
    studio: artist?.studio || null,
  }
}

function summarizeIdea(idea) {
  return {
    id: String(idea?.id || ''),
    title: String(idea?.title || '').trim(),
    status: String(idea?.status || 'idea'),
    placement: String(idea?.placement || '').trim(),
    description: String(idea?.description || '').trim().slice(0, 240),
    tags: Array.isArray(idea?.tags) ? idea.tags.filter((t) => VALID_TAGS.has(t)) : [],
    linkedArtists: Array.isArray(idea?.linkedArtists) ? idea.linkedArtists.map(String) : [],
  }
}

export function loadInput({ backupPath } = {}) {
  if (!backupPath) {
    return {
      artists: DEFAULT_ARTISTS.map(summarizeArtist),
      ideas: [],
      dismissed: [],
      sourceLabel: 'Default Sable library',
      exportedAt: null,
    }
  }

  const resolved = path.resolve(backupPath)
  const raw = readFileSync(resolved, 'utf8')
  const parsed = JSON.parse(raw)
  const payload = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed
  if (!payload || !Array.isArray(payload.artists)) {
    throw new Error(`Invalid Sable backup JSON (${resolved}): missing artists array.`)
  }

  return {
    artists: payload.artists.map(summarizeArtist),
    ideas: Array.isArray(payload.ideas) ? payload.ideas.map(summarizeIdea) : [],
    dismissed: Array.isArray(payload.dismissedSuggestions)
      ? payload.dismissedSuggestions
      : Array.isArray(payload.dismissed) ? payload.dismissed : [],
    sourceLabel: `Backup (${path.basename(resolved)})`,
    exportedAt: parsed?.exportedAt || null,
  }
}

export function loadHistory(historyPath) {
  if (!historyPath || !existsSync(historyPath)) {
    return { sent: [], dismissed: [] }
  }
  const raw = readFileSync(historyPath, 'utf8')
  const parsed = JSON.parse(raw)
  return {
    sent: Array.isArray(parsed?.sent) ? parsed.sent : [],
    dismissed: Array.isArray(parsed?.dismissed) ? parsed.dismissed : [],
  }
}

export function saveHistory(historyPath, history) {
  mkdirSync(path.dirname(historyPath), { recursive: true })
  const payload = {
    sent: Array.isArray(history?.sent) ? history.sent : [],
    dismissed: Array.isArray(history?.dismissed) ? history.dismissed : [],
  }
  writeFileSync(historyPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

export function recordDismissals(historyPath, rawHandles = []) {
  const history = loadHistory(historyPath)
  const existing = new Set(history.dismissed.map(normalizeHandle).filter(Boolean))
  const added = []
  for (const raw of rawHandles) {
    const h = normalizeHandle(raw)
    if (!h || existing.has(h)) continue
    existing.add(h)
    added.push(h)
  }
  const next = {
    sent: history.sent,
    dismissed: [...existing].sort(compareStrings),
  }
  saveHistory(historyPath, next)
  return { history: next, added: added.sort(compareStrings) }
}

export function recordSent(historyPath, picks = [], sentAt = new Date().toISOString()) {
  const history = loadHistory(historyPath)
  const sentMap = new Map()
  for (const entry of history.sent) {
    const h = normalizeHandle(entry?.handle)
    if (h) sentMap.set(h, { handle: h, sentAt: entry.sentAt || sentAt })
  }
  for (const pick of picks) {
    const h = normalizeHandle(pick?.handle)
    if (h) sentMap.set(h, { handle: h, sentAt })
  }
  const next = {
    sent: [...sentMap.values()].sort((a, b) => compareStrings(a.handle, b.handle)),
    dismissed: history.dismissed,
  }
  saveHistory(historyPath, next)
  return next
}

function rankWeightForIndex(index) {
  if (index < 5) return 3
  if (index < 12) return 2
  return 1
}

export function buildTasteProfile({
  artists = [],
  ideas = [],
  dismissed = [],
  sentHandles = [],
  studios = DEFAULT_STUDIOS,
} = {}) {
  const rankedArtists = artists.slice().sort((a, b) => (a?.rank ?? 999) - (b?.rank ?? 999))
  const tagMap = new Map()
  const descriptors = []
  const seenDescriptors = new Set()
  const studioCounts = new Map()
  const excludedHandles = new Set()

  rankedArtists.forEach((artist, index) => {
    const weight = rankWeightForIndex(index)
    for (const tag of artist.tags || []) {
      if (VALID_TAGS.has(tag)) tagMap.set(tag, (tagMap.get(tag) || 0) + weight)
    }
    const desc = (artist.styleDescriptor || '').trim()
    if (desc && !seenDescriptors.has(desc) && descriptors.length < 8) {
      seenDescriptors.add(desc)
      descriptors.push(desc)
    }
    if (artist.studio) {
      studioCounts.set(artist.studio, (studioCounts.get(artist.studio) || 0) + 1)
    }
    const handleNorm = normalizeHandle(artist.handle)
    if (handleNorm) excludedHandles.add(handleNorm)
    const idNorm = normalizeHandle(artist.id)
    if (idNorm) excludedHandles.add(idNorm)
  })

  for (const raw of [...dismissed, ...sentHandles]) {
    const h = normalizeHandle(raw)
    if (h) excludedHandles.add(h)
  }

  const tagWeights = [...tagMap.entries()]
    .map(([tag, weight]) => ({ tag, weight }))
    .sort((a, b) => b.weight - a.weight || compareStrings(a.tag, b.tag))

  const topArtists = rankedArtists.slice(0, 10).map((a) => ({
    id: a.id,
    handle: a.handle,
    name: a.name || a.handle,
    rank: a.rank,
    tags: a.tags || [],
    studio: a.studio || null,
  }))

  const matchedStudios = studios
    .filter((s) => studioCounts.has(s.id))
    .map((s) => ({
      ...s,
      artistCount: studioCounts.get(s.id) || 0,
    }))
    .sort((a, b) => b.artistCount - a.artistCount || (a.distanceMiles ?? 999) - (b.distanceMiles ?? 999) || compareStrings(a.id, b.id))

  const activeIdeas = ideas
    .filter((idea) => idea && idea.status !== 'done' && idea.status !== 'booked' && (idea.title || idea.tags?.length > 0))
    .map((idea) => ({
      id: idea.id,
      title: idea.title || 'Untitled idea',
      placement: idea.placement || '',
      description: idea.description || '',
      tags: (idea.tags || []).filter((t) => VALID_TAGS.has(t)),
    }))

  return {
    artistCount: rankedArtists.length,
    tagWeights,
    tagWeightMap: tagMap,
    topArtists,
    descriptors,
    matchedStudios,
    activeIdeas,
    excludedHandles,
  }
}
