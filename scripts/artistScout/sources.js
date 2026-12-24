// Discovery sources for Sable Artist Scout:
// 1) Open studio & UK convention rosters (local seeds + live studio/convention HTML)
// 2) Gemini 3.5 Flash with Google Search grounding (`tools: [{ google_search: {} }]`)
// All outbound page fetches & citation checks enforce public HTTPS + manual redirect checks.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { STYLE_TAGS, parseInstagramHandle } from '../../src/data/artists.js'
import { CONVENTIONS } from '../../src/data/conventions.js'
import { SUGGESTED_ARTISTS } from '../../src/data/suggestions.js'
import { BIG_LONDON_2026 } from '../../src/data/lineups/bigLondon2026.js'
import { BIG_LONDON_2026_PICKS } from '../../src/data/lineups/bigLondon2026Picks.js'
import { compareStrings, normalizeHandle } from './profile.js'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash'

const VALID_TAGS = new Set(STYLE_TAGS)
const REQUEST_USER_AGENT = 'SableArtistScout/0.1 (+https://github.com/Pritesh1980/sable)'
const MAX_HTML_BYTES = 512 * 1024

export const BRAND_HANDLE_BLOCKLIST = new Set([
  'noregretsuk',
  'no.regrets.studios',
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

function isPublicIpv4(ip) {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b, c] = parts
  if (a === 0) return false
  if (a === 10) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
  if (a === 192 && b === 168) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  if (a >= 224) return false
  return true
}

function decodeMappedIpv4(rest) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(rest)) return rest
  const hexParts = rest.split(':')
  if (hexParts.length !== 2) return ''
  const hi = Number.parseInt(hexParts[0], 16)
  const lo = Number.parseInt(hexParts[1], 16)
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return ''
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
}

function isPublicIpv6(rawIp) {
  const lower = rawIp.split('%')[0].toLowerCase()
  if (lower === '::' || lower === '::1') return false
  if (/^(0+:){7}0*[01]$/.test(lower)) return false
  if (lower.startsWith('::ffff:')) {
    const mapped = decodeMappedIpv4(lower.slice(7))
    return mapped ? isPublicIpv4(mapped) : false
  }
  const firstHex = lower.split(':')[0] || '0'
  const first = Number.parseInt(firstHex, 16)
  if (Number.isFinite(first)) {
    if (first >= 0xfc00 && first <= 0xfdff) return false // ULA fc00::/7
    if (first >= 0xfe80 && first <= 0xfebf) return false // link-local fe80::/10
    if (first >= 0xff00) return false // multicast ff00::/8
    if (first === 0x0100 && lower.startsWith('100:')) return false // discard 100::/64
  }
  if (lower.startsWith('2001:db8:') || lower.startsWith('2001:0db8:')) return false
  return true
}

export function isPublicIp(rawIp = '') {
  const ip = String(rawIp || '').replace(/^\[|\]$/g, '').split('%')[0].trim()
  const ver = isIP(ip)
  if (ver === 4) return isPublicIpv4(ip)
  if (ver === 6) return isPublicIpv6(ip)
  return false
}

export async function assertPublicHttpsUrl(rawUrl, { lookupImpl = lookup } = {}) {
  let parsed
  try {
    parsed = new URL(String(rawUrl || '').trim())
  } catch {
    throw new Error('Invalid URL')
  }

  if (parsed.protocol !== 'https:') throw new Error('Only HTTPS URLs are permitted')
  if (parsed.username || parsed.password) throw new Error('URL credentials are not permitted')
  if (parsed.port && parsed.port !== '443') throw new Error('Non-standard ports are not permitted')

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!hostname) throw new Error('Missing hostname')
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error(`Blocked internal host: ${hostname}`)
  }
  if (hostname === 'instagram.com' || hostname.endsWith('.instagram.com')) {
    throw new Error('Instagram domains are not fetched directly')
  }

  if (isIP(hostname) !== 0) {
    if (!isPublicIp(hostname)) throw new Error(`Blocked non-public IP: ${hostname}`)
    return { url: parsed.href, hostname, ips: [hostname] }
  }

  const records = await lookupImpl(hostname, { all: true })
  const list = Array.isArray(records) ? records : [records]
  const ips = list.map((r) => r?.address).filter(Boolean)
  if (ips.length === 0) throw new Error(`DNS lookup returned no addresses for ${hostname}`)
  for (const ip of ips) {
    if (!isPublicIp(ip)) throw new Error(`Blocked non-public resolved IP (${ip}) for ${hostname}`)
  }
  return { url: parsed.href, hostname, ips }
}

function readHeader(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase())
  return key ? String(headers[key] || '') : ''
}

async function readCappedText(res, maxBytes = MAX_HTML_BYTES) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let total = 0
    let out = ''
    while (total < maxBytes) {
      const { value, done } = await reader.read()
      if (done) break
      if (!value) continue
      const remaining = maxBytes - total
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
      total += slice.byteLength
      out += decoder.decode(slice, { stream: total < maxBytes })
      if (total >= maxBytes) {
        await reader.cancel().catch(() => {})
        break
      }
    }
    out += decoder.decode()
    return out
  }
  const text = await res.text()
  return String(text || '').slice(0, maxBytes)
}

export async function safeFetchText(
  rawUrl,
  {
    fetchImpl = globalThis.fetch,
    lookupImpl = lookup,
    maxRedirects = 3,
    maxBytes = MAX_HTML_BYTES,
    timeoutMs = 7000,
  } = {}
) {
  let currentUrl = String(rawUrl || '').trim()
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertPublicHttpsUrl(currentUrl, { lookupImpl })
    const res = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': REQUEST_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (res.status >= 300 && res.status < 400) {
      const location = readHeader(res.headers, 'location')
      if (!location) throw new Error(`Redirect (${res.status}) missing Location header`)
      if (hop === maxRedirects) throw new Error('Too many redirects')
      currentUrl = new URL(location, currentUrl).href
      continue
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await readCappedText(res, maxBytes)
    return { text, status: res.status, finalUrl: currentUrl }
  }
  throw new Error('Too many redirects')
}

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

const HTML_ENTITIES = { '&amp;': '&', '&quot;': '"', '&#39;': "'" }

function stripTags(htmlText = '') {
  return String(htmlText || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|quot|#39);/gi, (entity) => HTML_ENTITIES[entity.toLowerCase()] || entity)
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
  { sourceUrl = '', sourceLabel = '', origin = 'studio-web', studioName = '' } = {}
) {
  const seen = new Map()
  const anchorRe = /<a\b[^>]*href=["'](https?:\/\/(?:www\.|m\.)?instagram\.com\/[^"'?#\s>]+(?:[?#][^"']*)?)["'][^>]*>([\s\S]*?)<\/a>/gi
  for (const match of String(html || '').matchAll(anchorRe)) {
    const handle = normalizeHandle(parseInstagramHandle(match[1]))
    if (!handle || BRAND_HANDLE_BLOCKLIST.has(handle)) continue
    const name = cleanCandidateName(match[2], handle)
    const existing = seen.get(handle)
    if (!existing || (existing.name === handle && name)) {
      seen.set(handle, {
        handle,
        name: name || handle,
        location: studioName,
        tags: [],
        why: studioName ? `Listed on ${studioName} site` : `Found on ${sourceLabel || sourceUrl}`,
        origin,
        sourceUrl,
        sourceLabel: sourceLabel || sourceUrl,
        grounded: false,
        verifiedHandle: true,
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
      tags: [],
      why: studioName ? `Listed on ${studioName} site` : `Found on ${sourceLabel || sourceUrl}`,
      origin,
      sourceUrl,
      sourceLabel: sourceLabel || sourceUrl,
      grounded: false,
      verifiedHandle: true,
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
      if (target.origin !== base.origin || target.protocol !== 'https:') continue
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
  // A chain's branches share one site and one artist list, so read it once:
  // a page per branch would use up the whole crawl budget.
  const seenStudioHosts = new Set()

  for (const studio of profile.matchedStudios || []) {
    if (!studio.url || !studio.url.startsWith('https://')) continue
    const host = new URL(studio.url).hostname
    if (seenStudioHosts.has(host)) continue
    seenStudioHosts.add(host)
    seenUrls.add(studio.url)
    targets.push({
      url: studio.url,
      sourceLabel: `${studio.name} roster`,
      origin: 'studio-mate',
      studioName: studio.city ? `${studio.name} (${studio.city})` : studio.name,
      followSubpages: true,
    })
  }

  for (const show of CONVENTIONS) {
    if (!show.url || !show.url.startsWith('https://') || seenUrls.has(show.url)) continue
    seenUrls.add(show.url)
    targets.push({
      url: show.url,
      sourceLabel: show.name,
      origin: 'convention-web',
      studioName: `${show.name} (${show.location})`,
      followSubpages: true,
    })
  }
  return targets
}

export async function fetchRosterCandidates(
  profile,
  { fetchImpl = globalThis.fetch, lookupImpl = lookup, allowWeb = true, maxWebPages = 6 } = {}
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
      verifiedHandle: true,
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
      verifiedHandle: true,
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
      const { text: html, finalUrl } = await safeFetchText(target.url, { fetchImpl, lookupImpl })
      const found = extractInstagramHandlesFromHtml(html, { ...target, sourceUrl: finalUrl })
      for (const c of found) {
        if (!excluded.has(c.handle)) {
          candidates.push(c)
          diagnostics.counts.web += 1
        }
      }
      if (target.followSubpages) {
        const subUrls = findArtistSubpageUrls(html, finalUrl).filter((u) => !visited.has(u))
        for (const subUrl of subUrls.slice(0, 1).reverse()) {
          queue.unshift({ ...target, url: subUrl, followSubpages: false })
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

function matchGroundingChunk(groundingUrls, sourceUrl, name, handle) {
  if (!groundingUrls.length) return null
  if (sourceUrl) {
    const exact = groundingUrls.find((u) => u.uri === sourceUrl)
    if (exact) return exact
  }
  const nameLower = String(name || '').toLowerCase()
  const handleLower = String(handle || '').toLowerCase()
  return groundingUrls.find((u) => {
    const title = String(u.title || '').toLowerCase()
    const uri = String(u.uri || '').toLowerCase()
    if (handleLower && (title.includes(handleLower) || uri.includes(handleLower))) return true
    return nameLower.length >= 4 && title.includes(nameLower)
  }) || null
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
    const matchedChunk = matchGroundingChunk(groundingUrls, sourceUrl, name, handle)
    if (!/^https:\/\//i.test(sourceUrl)) {
      sourceUrl = matchedChunk && /^https:\/\//i.test(matchedChunk.uri) ? matchedChunk.uri : ''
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
      grounded: Boolean(matchedChunk),
      verifiedHandle: false,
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

function escapeRegExp(str = '') {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function htmlMentionsHandle(html = '', handle = '') {
  const clean = normalizeHandle(handle)
  if (!clean || !html) return false
  const escaped = escapeRegExp(clean)
  const igUrlRe = new RegExp(`instagram\\.com/${escaped}(?:[/?#"'\`\\s<&]|$)`, 'i')
  if (igUrlRe.test(html)) return true
  const atMentionRe = new RegExp(`(?:^|[^a-z0-9._])@${escaped}(?![a-z0-9._])`, 'i')
  return atMentionRe.test(html)
}

export async function verifySourcePage(
  url,
  handle,
  { fetchImpl = globalThis.fetch, lookupImpl = lookup } = {}
) {
  if (!url) return { ok: false, handleConfirmed: false, status: 0, finalUrl: '', skipped: true }
  try {
    await assertPublicHttpsUrl(url, { lookupImpl })
  } catch {
    return { ok: false, handleConfirmed: false, status: 0, finalUrl: url, skipped: true }
  }

  try {
    const { text, status, finalUrl } = await safeFetchText(url, { fetchImpl, lookupImpl, timeoutMs: 6000 })
    const handleConfirmed = htmlMentionsHandle(text, handle)
    return { ok: true, handleConfirmed, status, finalUrl, skipped: false }
  } catch {
    return { ok: false, handleConfirmed: false, status: 0, finalUrl: url, skipped: false }
  }
}

function sourceDomainKey(raw) {
  const url = String(raw?.sourceUrl || '').trim()
  if (url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase()
      if (host) return host
    } catch {
      // Fall back to origin key below if sourceUrl isn't a valid URL.
    }
  }
  return raw?.origin || 'unknown'
}

function originBonus(entry) {
  const origins = entry.origins || []
  let bonus = 0
  if (origins.includes('studio-mate')) bonus += 6
  if (origins.includes('gemini-grounded') && entry.verifiedHandle) bonus += 5
  if (origins.includes('studio-web') || origins.includes('convention-web')) bonus += 3
  if (origins.includes('convention-pick')) bonus += 4
  if (origins.includes('curated')) bonus += 2
  if (entry.sourceDomains.size >= 2 && (entry.verifiedHandle || origins.some((o) => o !== 'gemini-grounded'))) {
    bonus += 8
  }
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
  const groundedBonus = entry.grounded && entry.verifiedHandle ? 2 : 0
  const score = tagScore * 2 + ideaOverlap * 3 + originBonus(entry) + tierBonus + groundedBonus

  let verificationBonus = 0
  if (entry.verifiedSource === true) verificationBonus = 2
  else if (entry.verifiedSource === false && entry.origins.includes('gemini-grounded')) verificationBonus = -3

  return {
    ...entry,
    matchedIdeaTitle: matchedIdea?.title || '',
    score: score + verificationBonus,
  }
}

function pickDiverseSelection(scored, count) {
  if (count < 2 || scored.length <= count) return scored.slice(0, count)

  const grounded = scored.filter((item) => item.origins.includes('gemini-grounded') && item.verifiedHandle)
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
  { count = 5, verifyUrls = false, fetchImpl = globalThis.fetch, lookupImpl = lookup } = {}
) {
  const excluded = profile?.excludedHandles || new Set()
  const merged = new Map()

  for (const raw of candidates) {
    const handle = normalizeHandle(raw?.handle)
    if (!handle || BRAND_HANDLE_BLOCKLIST.has(handle) || excluded.has(handle)) continue
    const prev = merged.get(handle)
    const tags = (raw.tags || []).filter((t) => VALID_TAGS.has(t))
    const domain = sourceDomainKey(raw)

    if (!prev) {
      merged.set(handle, {
        handle,
        name: raw.name && raw.name !== handle ? raw.name : handle,
        location: raw.location || '',
        tags: [...new Set(tags)],
        reasons: raw.why ? [raw.why] : [],
        origins: raw.origin ? [raw.origin] : [],
        sourceDomains: new Set(domain ? [domain] : []),
        sourceUrl: raw.sourceUrl || '',
        sourceLabel: raw.sourceLabel || '',
        pickTier: raw.pickTier || '',
        grounded: Boolean(raw.grounded),
        verifiedHandle: Boolean(raw.verifiedHandle),
        verifiedSource: null,
      })
      continue
    }

    if (prev.name === handle && raw.name && raw.name !== handle) prev.name = raw.name
    if (!prev.location && raw.location) prev.location = raw.location
    prev.tags = [...new Set([...prev.tags, ...tags])]
    if (raw.why && !prev.reasons.includes(raw.why)) prev.reasons.push(raw.why)
    if (raw.origin && !prev.origins.includes(raw.origin)) prev.origins.push(raw.origin)
    if (domain) prev.sourceDomains.add(domain)

    // Prefer an authoritative roster/confirmed source URL over an unverified Gemini URL.
    const preferIncomingUrl = Boolean(raw.sourceUrl) && (!prev.sourceUrl || (raw.verifiedHandle && !prev.verifiedHandle))
    if (preferIncomingUrl) {
      prev.sourceUrl = raw.sourceUrl
      prev.sourceLabel = raw.sourceLabel || prev.sourceLabel
    }
    if (raw.verifiedHandle) prev.verifiedHandle = true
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
        if (!entry.sourceUrl || entry.verifiedHandle) return
        const check = await verifySourcePage(entry.sourceUrl, entry.handle, { fetchImpl, lookupImpl })
        if (!check.skipped) {
          entry.verifiedSource = check.ok && check.handleConfirmed
          if (check.handleConfirmed) {
            entry.verifiedHandle = true
            entry.sourceUrl = check.finalUrl || entry.sourceUrl
          }
        }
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
