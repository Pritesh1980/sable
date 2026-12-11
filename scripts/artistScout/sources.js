// Discovery sources for Sable Artist Scout:
// 1) Open studio & UK convention rosters (local seeds + live studio/convention HTML)
// 2) Gemini 3.5 Flash with Google Search grounding (`tools: [{ google_search: {} }]`)
// Never scrapes Instagram directly; renders direct instagram.com profile links.
import { STYLE_TAGS, parseInstagramHandle } from '../../src/data/artists.js'
import { CONVENTIONS } from '../../src/data/conventions.js'
import { SUGGESTED_ARTISTS } from '../../src/data/suggestions.js'
import { BIG_LONDON_2026 } from '../../src/data/lineups/bigLondon2026.js'
import { BIG_LONDON_2026_PICKS } from '../../src/data/lineups/bigLondon2026Picks.js'
import { compareStrings, normalizeHandle } from './profile.js'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash'

const VALID_TAGS = new Set(STYLE_TAGS)
const REQUEST_USER_AGENT = 'SableArtistScout/0.1 (+https://github.com/Pritesh1980/sable)'

export const BRAND_HANDLE_BLOCKLIST = new Set([
  'noregretsuk',
  'noregretsstudios',
  'noregretslondon',
  'noregretsbristol',
  'noregretscardiff',
  'noregretscheltenham',
  'noregretsworcester',
  'biglondontattooshow',
  'uktattoofest',
  'thelondontattooconvention',
  'brightontattoo',
  'brightontattoocon',
  'uktta',
  'londonglitch',
  'instagram',
  'facebook',
  'tiktok',
  'youtube',
  'twitter',
  'pinterest',
  'threads',
])

const GENERIC_LINK_TEXT = new Set([
  'instagram',
  'ig',
  'follow',
  'follow us',
  'view',
  'profile',
  'social',
  'book',
  'book now',
  'website',
])

export function parseBigLondonLineup(raw = BIG_LONDON_2026) {
  const rows = []
  for (const line of String(raw || '').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.includes('@')) continue
    const match = trimmed.match(/^(.*?)\s+@([a-z0-9._]{1,30})(?:\s+[—–-]\s*(.*))?$/i)
    if (!match) continue
    const handle = normalizeHandle(match[2])
    if (!handle) continue
    const name = match[1].trim()
    const rest = (match[3] || '').trim()
    const boothMatch = rest.match(/^(.*?)(?:,\s*Booth\s+(\S+))?$/i)
    const studio = boothMatch ? boothMatch[1].trim() : rest
    const booth = boothMatch && boothMatch[2] ? boothMatch[2].trim() : ''
    rows.push({ handle, name, studio, booth })
  }
  return rows
}

function stripTags(htmlText = '') {
  return String(htmlText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanCandidateName(rawName = '', handle = '') {
  const text = stripTags(rawName).replace(/^@+/, '').trim()
  if (!text || text.length < 2 || text.length > 50) return ''
  if (text.includes('http://') || text.includes('https://')) return ''
  const lower = text.toLowerCase()
  if (GENERIC_LINK_TEXT.has(lower) || lower === handle.toLowerCase()) return ''
  return text
}

export function extractInstagramHandlesFromHtml(
  html = '',
  { sourceUrl = '', sourceLabel = '', origin = 'studio-web', studioName = '', inferredTags = [] } = {}
) {
  const seen = new Map()
  const anchorRe = /<a\b[^>]*href=["'](https?:\/\/(?:www\.|m\.)?instagram\.com\/[^"'?#\s>]+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi
  for (const match of String(html || '').matchAll(anchorRe)) {
    const handle = normalizeHandle(parseInstagramHandle(match[1]))
    if (!handle || BRAND_HANDLE_BLOCKLIST.has(handle)) continue
    const name = cleanCandidateName(match[2], handle)
    const existing = seen.get(handle)
    if (!existing || (!existing.name && name)) {
      seen.set(handle, {
        handle,
        name: name || handle,
        location: studioName,
        tags: inferredTags,
        why: studioName ? `Listed on ${studioName} site` : `Found on ${sourceLabel || sourceUrl}`,
        origin,
        sourceUrl,
        sourceLabel: sourceLabel || sourceUrl,
        grounded: false,
      })
    }
  }

  const bareUrlRe = /https?:\/\/(?:www\.|m\.)?instagram\.com\/[a-z0-9._/?=&%-]+/gi
  for (const match of String(html || '').matchAll(bareUrlRe)) {
    const cleanedUrl = match[0].replace(/[.,;:!?)]+$/, '')
    const handle = normalizeHandle(parseInstagramHandle(cleanedUrl))
    if (!handle || BRAND_HANDLE_BLOCKLIST.has(handle) || seen.has(handle)) continue
    seen.set(handle, {
      handle,
      name: handle,
      location: studioName,
      tags: inferredTags,
      why: studioName ? `Listed on ${studioName} site` : `Found on ${sourceLabel || sourceUrl}`,
      origin,
      sourceUrl,
      sourceLabel: sourceLabel || sourceUrl,
      grounded: false,
    })
  }
  return [...seen.values()]
}

function findArtistSubpageUrls(html = '', baseUrl = '') {
  const urls = []
  let base
  try {
    base = new URL(baseUrl)
  } catch {
    return urls
  }
  const hrefRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>/gi
  for (const match of String(html || '').matchAll(hrefRe)) {
    const rawHref = match[1].trim()
    if (!/(artist|team|resident|lineup|line-up|exhibitor)/i.test(rawHref)) continue
    try {
      const target = new URL(rawHref, base)
      if (target.origin !== base.origin) continue
      if (target.href !== base.href && !urls.includes(target.href)) {
        urls.push(target.href)
      }
    } catch {
      // Ignore malformed relative hrefs in third-party pages.
    }
  }
  return urls.slice(0, 2)
}

function studioGroupKeys(studios = []) {
  const keys = []
  for (const s of studios) {
    const name = String(s.name || '').toLowerCase()
    if (name.includes('no regrets') && !keys.includes('no regrets')) keys.push('no regrets')
    else if (name && !keys.includes(name)) keys.push(name)
  }
  return keys
}

function buildLiveTargets(profile) {
  const targets = []
  const seenUrls = new Set()

  for (const studio of profile.matchedStudios || []) {
    if (!studio.url || seenUrls.has(studio.url)) continue
    seenUrls.add(studio.url)
    const studioArtists = (profile.topArtists || []).filter((a) => a.studio === studio.id)
    const inferredTags = [...new Set(studioArtists.flatMap((a) => a.tags || []))]
    targets.push({
      url: studio.url,
      sourceLabel: `${studio.name} roster`,
      origin: 'studio-web',
      studioName: studio.city ? `${studio.name} (${studio.city})` : studio.name,
      inferredTags,
      followSubpages: true,
    })
  }

  for (const show of CONVENTIONS) {
    if (!show.url || seenUrls.has(show.url)) continue
    seenUrls.add(show.url)
    targets.push({
      url: show.url,
      sourceLabel: show.name,
      origin: 'convention-web',
      studioName: `${show.name} (${show.location})`,
      inferredTags: [],
      followSubpages: true,
    })
  }
  return targets
}

async function fetchHtmlPage(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': REQUEST_USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

export async function fetchRosterCandidates(
  profile,
  { fetchImpl = globalThis.fetch, allowWeb = true, maxWebPages = 6 } = {}
) {
  const candidates = []
  const diagnostics = { checkedUrls: [], errors: [], counts: { curated: 0, bigLondon: 0, web: 0 } }
  const excluded = profile?.excludedHandles || new Set()
  const groupKeys = studioGroupKeys(profile?.matchedStudios || [])

  for (const item of SUGGESTED_ARTISTS) {
    const handle = normalizeHandle(item.handle)
    if (!handle || excluded.has(handle) || BRAND_HANDLE_BLOCKLIST.has(handle)) continue
    candidates.push({
      handle,
      name: item.name || handle,
      location: '',
      tags: (item.tags || []).filter((t) => VALID_TAGS.has(t)),
      why: item.note || 'From Sable curated artist pool',
      origin: 'curated',
      sourceUrl: '',
      sourceLabel: 'Sable curated pool',
      grounded: false,
    })
    diagnostics.counts.curated += 1
  }

  const lineupRows = parseBigLondonLineup(BIG_LONDON_2026)
  for (const row of lineupRows) {
    if (excluded.has(row.handle) || BRAND_HANDLE_BLOCKLIST.has(row.handle)) continue
    const pick = BIG_LONDON_2026_PICKS[row.handle]
    const studioLower = row.studio.toLowerCase()
    const studioMate = groupKeys.some((key) => studioLower.includes(key))
    if (!pick && !studioMate) continue

    const notes = []
    if (studioMate) notes.push(`Works with ${row.studio || 'your saved studio group'}`)
    if (pick?.why) notes.push(pick.why)
    candidates.push({
      handle: row.handle,
      name: row.name || row.handle,
      location: row.studio ? `${row.studio} (London show)` : 'Big London Tattoo Show',
      tags: [],
      why: notes.join(' · '),
      origin: studioMate ? 'studio-mate' : 'convention-pick',
      pickTier: pick?.tier || '',
      studioMate,
      sourceUrl: 'https://www.biglondontattooshow.com/tattoo-artists/artist-list',
      sourceLabel: 'Big London Tattoo Show line-up',
      grounded: false,
    })
    diagnostics.counts.bigLondon += 1
  }

  if (!allowWeb || typeof fetchImpl !== 'function') {
    return { candidates, diagnostics }
  }

  const queue = buildLiveTargets(profile)
  const visited = new Set()
  let fetched = 0

  while (queue.length > 0 && fetched < maxWebPages) {
    const target = queue.shift()
    if (!target?.url || visited.has(target.url)) continue
    visited.add(target.url)
    fetched += 1
    diagnostics.checkedUrls.push(target.url)

    try {
      const html = await fetchHtmlPage(target.url, fetchImpl)
      const found = extractInstagramHandlesFromHtml(html, target)
      for (const c of found) {
        if (!excluded.has(c.handle)) {
          candidates.push(c)
          diagnostics.counts.web += 1
        }
      }
      if (target.followSubpages) {
        for (const subUrl of findArtistSubpageUrls(html, target.url)) {
          if (!visited.has(subUrl)) {
            queue.push({ ...target, url: subUrl, followSubpages: false })
          }
        }
      }
    } catch (error) {
      diagnostics.errors.push(`${target.url}: ${error?.message || 'fetch failed'}`)
    }
  }

  return { candidates, diagnostics }
}

export function buildGroundedPrompt(profile, { count = 8 } = {}) {
  const styles = (profile.tagWeights || [])
    .map(({ tag, weight }) => `${tag} (score ${weight})`)
    .join(', ')
  const descriptors = (profile.descriptors || []).join('; ')
  const studioCities = [...new Set((profile.matchedStudios || []).map((s) => s.city).filter(Boolean))]
  const ideasText = (profile.activeIdeas || [])
    .slice(0, 5)
    .map((idea) => {
      const bits = [idea.title]
      if (idea.placement) bits.push(`for ${idea.placement}`)
      if (idea.tags?.length) bits.push(`[${idea.tags.join(', ')}]`)
      return bits.join(' ')
    })
    .join('; ')
  const excluded = [...(profile.excludedHandles || [])].slice(0, 80).join(', ')

  return [
    `You are scouting active tattoo artists in the UK and nearby Europe (reachable from Milton Keynes / London) for a collector using Sable.`,
    styles ? `Weighted style preferences: ${styles}.` : '',
    descriptors ? `Visual threads in saved artists: ${descriptors}.` : '',
    studioCities.length ? `Saved studios already visited in: ${studioCities.join(', ')}.` : '',
    ideasText ? `Current unbooked tattoo ideas to match: ${ideasText}.` : '',
    excluded ? `Do NOT suggest any of these handles (already saved, dismissed, or sent): ${excluded}.` : '',
    `Use Google Search to find ${count} real, active tattoo artists with a verifiable public studio page, guest-spot announcement, convention roster, or interview.`,
    `Do NOT guess Instagram handles. Reply with ONLY one line per artist in exactly this format:`,
    `handle | name | city_or_studio | styles | why_fit | source_url`,
    `where handle is the bare Instagram username without @, styles is a comma-separated subset of (${STYLE_TAGS.join(', ')}), why_fit is one concise sentence referencing the match, and source_url is the real https page URL from your search results.`,
  ].filter(Boolean).join('\n\n')
}

function parseGroundedLines(text, profile, groundingUrls) {
  const out = []
  const seen = new Set()
  const excluded = profile?.excludedHandles || new Set()

  for (const rawLine of String(text || '').split('\n')) {
    const cleaned = rawLine.replace(/^[-*\d.)\s]+/, '').trim()
    const parts = cleaned.split('|').map((p) => p.trim())
    if (parts.length < 5) continue
    const handle = normalizeHandle(parts[0])
    if (!handle || handle === 'handle' || BRAND_HANDLE_BLOCKLIST.has(handle) || excluded.has(handle) || seen.has(handle)) {
      continue
    }
    const name = parts[1]
    const location = parts[2]
    const tags = parts[3]
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => VALID_TAGS.has(t))
    const why = parts[4]
    let sourceUrl = (parts[5] || '').trim()
    if (!/^https?:\/\//i.test(sourceUrl)) {
      sourceUrl = groundingUrls.find((u) => u.title?.toLowerCase().includes(name.toLowerCase()))?.uri || ''
    }
    if (!name || tags.length === 0) continue
    seen.add(handle)
    out.push({
      handle,
      name,
      location,
      tags,
      why,
      origin: 'gemini-grounded',
      sourceUrl,
      sourceLabel: 'Gemini + Google Search',
      grounded: groundingUrls.length > 0,
    })
  }
  return out
}

export async function fetchGeminiGroundedCandidates(
  profile,
  { apiKey, model = DEFAULT_GEMINI_MODEL, fetchImpl = globalThis.fetch, count = 8 } = {}
) {
  if (!apiKey) {
    return { candidates: [], groundingUrls: [], skipped: true, reason: 'GEMINI_API_KEY not set' }
  }
  const prompt = buildGroundedPrompt(profile, { count })
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
      }),
      signal: AbortSignal.timeout(25000),
    }
  )
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error?.message || `Gemini error ${res.status}`)
  }

  const json = await res.json()
  const candidate = json?.candidates?.[0]
  const text = (candidate?.content?.parts || []).map((p) => p?.text || '').join('\n')
  const groundingChunks = candidate?.groundingMetadata?.groundingChunks || []
  const groundingUrls = groundingChunks
    .map((chunk) => chunk?.web)
    .filter((web) => web && /^https?:\/\//i.test(web.uri || ''))
  const candidates = parseGroundedLines(text, profile, groundingUrls)

  return { candidates, groundingUrls, skipped: false, reason: '' }
}

export async function verifySourceUrl(url, { fetchImpl = globalThis.fetch } = {}) {
  if (!url || !/^https?:\/\//i.test(url)) return { ok: false, status: 0, skipped: true }
  try {
    const parsed = new URL(url)
    if (parsed.hostname.endsWith('instagram.com')) return { ok: false, status: 0, skipped: true }
  } catch {
    return { ok: false, status: 0, skipped: true }
  }

  try {
    let res = await fetchImpl(url, {
      method: 'HEAD',
      headers: { 'User-Agent': REQUEST_USER_AGENT },
      signal: AbortSignal.timeout(6000),
    })
    if (res.status === 405 || res.status === 403 || res.status === 501) {
      res = await fetchImpl(url, {
        method: 'GET',
        headers: { 'User-Agent': REQUEST_USER_AGENT },
        signal: AbortSignal.timeout(6000),
      })
    }
    return { ok: res.status >= 200 && res.status < 400, status: res.status, skipped: false }
  } catch {
    return { ok: false, status: 0, skipped: false }
  }
}

function originBonus(origins) {
  let bonus = 0
  if (origins.includes('studio-mate')) bonus += 6
  if (origins.includes('gemini-grounded')) bonus += 5
  if (origins.includes('studio-web') || origins.includes('convention-web')) bonus += 3
  if (origins.includes('convention-pick')) bonus += 4
  if (origins.includes('curated')) bonus += 2
  if (origins.length >= 2) bonus += 8
  return bonus
}

function findBestIdeaMatch(tags, activeIdeas) {
  let best = null
  let bestOverlap = 0
  for (const idea of activeIdeas || []) {
    const overlap = (idea.tags || []).filter((t) => tags.includes(t)).length
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      best = idea
    }
  }
  return { matchedIdea: best, ideaOverlap: bestOverlap }
}

function scoreMergedEntry(entry, profile) {
  const tagMap = profile?.tagWeightMap || new Map()
  const tagScore = entry.tags.reduce((sum, tag) => sum + (tagMap.get(tag) || 0), 0)
  const { matchedIdea, ideaOverlap } = findBestIdeaMatch(entry.tags, profile?.activeIdeas)
  const tierBonus = entry.pickTier === 'priority' ? 2 : 0
  const groundedBonus = entry.grounded ? 2 : 0
  const score = tagScore * 2 + ideaOverlap * 3 + originBonus(entry.origins) + tierBonus + groundedBonus

  let verificationBonus = 0
  if (entry.verifiedSource === true) verificationBonus = 2
  else if (entry.verifiedSource === false) verificationBonus = -3

  return {
    ...entry,
    matchedIdeaTitle: matchedIdea?.title || '',
    score: score + verificationBonus,
  }
}

function pickDiverseSelection(scored, count) {
  if (count < 2 || scored.length <= count) return scored.slice(0, count)

  const grounded = scored.filter((item) => item.origins.includes('gemini-grounded'))
  const roster = scored.filter((item) =>
    item.origins.some((o) => o === 'studio-mate' || o === 'convention-pick' || o === 'studio-web' || o === 'convention-web')
  )
  const chosen = []
  const used = new Set()
  const addItem = (item) => {
    if (!item || used.has(item.handle) || chosen.length >= count) return
    used.add(item.handle)
    chosen.push(item)
  }

  addItem(grounded[0])
  addItem(roster[0])
  for (const item of scored) addItem(item)
  return chosen.sort((a, b) => b.score - a.score || compareStrings(a.handle, b.handle))
}

export async function mergeAndRankCandidates(
  candidates = [],
  profile = {},
  { count = 5, verifyUrls = false, fetchImpl = globalThis.fetch } = {}
) {
  const excluded = profile?.excludedHandles || new Set()
  const merged = new Map()

  for (const raw of candidates) {
    const handle = normalizeHandle(raw?.handle)
    if (!handle || BRAND_HANDLE_BLOCKLIST.has(handle) || excluded.has(handle)) continue
    const prev = merged.get(handle)
    const tags = (raw.tags || []).filter((t) => VALID_TAGS.has(t))
    if (!prev) {
      merged.set(handle, {
        handle,
        name: raw.name && raw.name !== handle ? raw.name : handle,
        location: raw.location || '',
        tags: [...new Set(tags)],
        reasons: raw.why ? [raw.why] : [],
        origins: raw.origin ? [raw.origin] : [],
        sourceUrl: raw.sourceUrl || '',
        sourceLabel: raw.sourceLabel || '',
        pickTier: raw.pickTier || '',
        grounded: Boolean(raw.grounded),
        verifiedSource: null,
      })
      continue
    }

    if (prev.name === handle && raw.name && raw.name !== handle) prev.name = raw.name
    if (!prev.location && raw.location) prev.location = raw.location
    prev.tags = [...new Set([...prev.tags, ...tags])]
    if (raw.why && !prev.reasons.includes(raw.why)) prev.reasons.push(raw.why)
    if (raw.origin && !prev.origins.includes(raw.origin)) prev.origins.push(raw.origin)
    if (!prev.sourceUrl && raw.sourceUrl) {
      prev.sourceUrl = raw.sourceUrl
      prev.sourceLabel = raw.sourceLabel || prev.sourceLabel
    }
    if (raw.pickTier === 'priority') prev.pickTier = 'priority'
    if (raw.grounded) prev.grounded = true
  }

  let ranked = [...merged.values()]
    .map((entry) => scoreMergedEntry(entry, profile))
    .sort((a, b) => b.score - a.score || compareStrings(a.handle, b.handle))

  if (verifyUrls && typeof fetchImpl === 'function') {
    const shortlist = ranked.slice(0, Math.max(count * 2, 10))
    await Promise.all(
      shortlist.map(async (entry) => {
        if (!entry.sourceUrl) return
        const check = await verifySourceUrl(entry.sourceUrl, { fetchImpl })
        if (!check.skipped) entry.verifiedSource = check.ok
      })
    )
    ranked = ranked
      .map((entry) => scoreMergedEntry(entry, profile))
      .sort((a, b) => b.score - a.score || compareStrings(a.handle, b.handle))
  }

  return pickDiverseSelection(ranked, count).map((entry) => ({
    ...entry,
    instagramUrl: `https://www.instagram.com/${entry.handle}/`,
    why: entry.reasons.join(' · ') || 'Fits your Sable taste profile',
  }))
}
