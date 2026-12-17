// Renders Sable Artist Scout digest previews in Markdown and dark editorial HTML.

export function escapeHtml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function stripControlChars(str = '') {
  let out = ''
  for (const ch of String(str ?? '')) {
    const code = ch.codePointAt(0) ?? 0
    out += (code < 0x20 || code === 0x7f) ? ' ' : ch
  }
  return out
}

export function sanitizeMarkdownText(value = '') {
  return stripControlChars(value)
    .replace(/\s+/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\[\]!])/g, '\\$1')
    .trim()
}

export function safeHttpUrl(url = '') {
  const trimmed = String(url || '').trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href
  } catch {
    return ''
  }
  return ''
}

function verificationBadgeText(pick) {
  if (pick.origins?.includes('gemini-grounded')) {
    return pick.verifiedHandle === true
      ? 'Search-grounded · handle confirmed on source'
      : 'AI suggestion — verify IG handle'
  }
  if (pick.origins?.includes('studio-mate')) return 'Studio-mate roster match'
  if (pick.origins?.includes('studio-web')) return 'Studio roster'
  if (pick.origins?.includes('convention-pick') || pick.origins?.includes('convention-web')) return 'Convention roster'
  return 'Sable curated pool'
}

// The Sable base the links open: http(s) only, with any /gallery, query or
// hash someone pasted from the address bar removed. '' when it isn't a URL.
export function normalizeAppUrl(appUrl = '') {
  const raw = String(appUrl || '').trim()
  if (!/^https?:\/\//i.test(raw)) return ''
  try {
    const url = new URL(raw)
    url.search = ''
    url.hash = ''
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/gallery$/, '')
    return url.href.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

// Sable reads handle/name/tags from this link and opens Quick Add prefilled
// (src/data/addLink.js, #310), validating each field itself.
export function sableAddUrl(appUrl = 'https://pritesh1980.github.io/sable', pick = null) {
  const base = normalizeAppUrl(appUrl) || 'https://pritesh1980.github.io/sable'
  const params = new URLSearchParams({ add: '1' })
  if (pick?.handle) params.set('handle', pick.handle)
  if (pick?.name && pick.name !== pick.handle) params.set('name', pick.name)
  if (pick?.tags?.length) params.set('tags', pick.tags.join(','))
  return `${base}/gallery?${params.toString().replace(/%2C/g, ',')}`
}

// A weekly run reads the newest backup it can find. Past a month, the library
// it knows has likely drifted: new saves would be suggested again.
export function staleBackupNote(meta = {}) {
  const days = Number(meta.staleBackupDays)
  if (!Number.isFinite(days) || days <= 0) return ''
  return `Your library backup is ${Math.floor(days)} days old. Export a fresh one (Settings → Export backup) so Scout skips artists you've added since.`
}

export function renderMarkdownDigest({ picks = [], profile = {}, meta = {} } = {}) {
  const generatedDate = sanitizeMarkdownText(String(meta.generatedAt || new Date().toISOString()).slice(0, 10))
  const topStyles = sanitizeMarkdownText(
    (profile.tagWeights || []).slice(0, 3).map((t) => t.tag).join(', ') || 'mixed styles'
  )
  const sourceLabel = sanitizeMarkdownText(meta.sourceLabel || 'Sable library')
  const lines = [
    `# Sable Weekly Scout — ${generatedDate}`,
    ``,
    `Have a look at these artists that fit your library (${topStyles}).`,
    `Profile source: ${sourceLabel} · Excluded handles: ${profile.excludedHandles?.size || 0}`,
    ``,
  ]
  const stale = staleBackupNote(meta)
  if (stale) lines.push(`> ${stale}`, ``)

  if (picks.length === 0) {
    lines.push('No fresh candidates passed exclusions this run. Try running with `--ignore-history` or adding `GEMINI_API_KEY` for web-grounded search.')
    return `${lines.join('\n')}\n`
  }

  picks.forEach((pick, index) => {
    const handleText = sanitizeMarkdownText(pick.handle)
    const displayName = pick.name && pick.name !== pick.handle
      ? `${sanitizeMarkdownText(pick.name)} (@${handleText})`
      : `@${handleText}`
    const badge = sanitizeMarkdownText(verificationBadgeText(pick))
    lines.push(`## ${index + 1}. ${displayName}`)
    if (pick.location) lines.push(`- **Where:** ${sanitizeMarkdownText(pick.location)}`)
    if (pick.tags?.length) lines.push(`- **Styles:** ${sanitizeMarkdownText(pick.tags.join(', '))}`)
    lines.push(`- **Why you might like them:** ${sanitizeMarkdownText(pick.why)}`)
    if (pick.matchedIdeaTitle) lines.push(`- **Matches idea:** ${sanitizeMarkdownText(pick.matchedIdeaTitle)}`)
    lines.push(`- **Source check:** ${badge}`)
    lines.push(`- **Instagram:** ${safeHttpUrl(pick.instagramUrl)}`)
    const srcUrl = safeHttpUrl(pick.sourceUrl)
    if (srcUrl) lines.push(`- **Source page:** ${srcUrl}`)
    lines.push(`- **Open Quick Add in Sable:** ${sableAddUrl(meta.appUrl, pick)}`)
    lines.push('')
  })

  const handlesCsv = picks.map((p) => p.handle).join(',')
  lines.push('---')
  lines.push(`To skip any artist in future runs: \`node scripts/artistScout/run.js --dismiss ${handlesCsv}\``)
  lines.push('')
  return lines.join('\n')
}

function renderIdentityHtml(identity, thumbnail, imageMode) {
  if (!thumbnail) return identity
  const { cid, mimeType, content, credit, sourceUrl, width, height } = thumbnail
  const src = imageMode === 'cid' ? `cid:${cid}` : `data:${mimeType};base64,${content}`
  const scale = 72 / Math.max(width, height)
  const displayWidth = Math.max(1, Math.round(width * scale))
  const displayHeight = Math.max(1, Math.round(height * scale))
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;">
      <tr>
        <td width="84" valign="top">
          <img src="${escapeHtml(src)}" width="${displayWidth}" height="${displayHeight}" alt="Portfolio preview"
            style="display:block;border:0;border-radius:3px;background-color:#25211E;color:#E8E4DF;font:11px/1.2 Arial,sans-serif;" />
        </td>
        <td valign="top" style="overflow-wrap:anywhere;word-wrap:break-word;">${identity}</td>
      </tr>
    </table>
    <p style="margin:0 0 12px 0;font:12px/1.35 Helvetica,Arial,sans-serif;color:#9B958E;overflow-wrap:anywhere;word-wrap:break-word;">
      Image credit: <a href="${escapeHtml(sourceUrl)}" style="color:#C8A97E;">${escapeHtml(credit)}</a>
    </p>`
}

function renderCardHtml(pick, index, appUrl, thumbnail, imageMode) {
  const displayName = pick.name && pick.name !== pick.handle ? pick.name : `@${pick.handle}`
  const badge = verificationBadgeText(pick)
  const igUrl = safeHttpUrl(pick.instagramUrl)
  const srcUrl = safeHttpUrl(pick.sourceUrl)
  const addUrl = safeHttpUrl(sableAddUrl(appUrl, pick))
  const tagsLine = (pick.tags || []).map((t) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 8px;border:1px solid #35302B;border-radius:2px;font-family:monospace;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#C8A97E;">${escapeHtml(t)}</span>`).join('')
  const identity = `
    <p style="margin:0 0 4px 0;font-family:monospace;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#C8A97E;">
      Pick ${index + 1} &middot; ${escapeHtml(badge)}
    </p>
    <h2 style="margin:0 0 4px 0;font-family:Georgia,serif;font-weight:400;font-size:21px;line-height:1.25;color:#E8E4DF;">
      ${escapeHtml(displayName)}
    </h2>
    <p style="margin:0 0 12px 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#9B958E;">
      @${escapeHtml(pick.handle)}${pick.location ? ` &middot; ${escapeHtml(pick.location)}` : ''}
    </p>`
  const actionStyle = 'display:inline-block;margin:0 8px 8px 0;padding:10px 14px;text-decoration:none;font-family:monospace;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;border-radius:2px;'

  return `
  <tr>
    <td style="padding:0 0 16px 0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#141414;border:1px solid #262626;border-radius:3px;">
        <tr>
          <td style="padding:20px;overflow-wrap:anywhere;word-wrap:break-word;">
            ${renderIdentityHtml(identity, thumbnail, imageMode)}
            ${tagsLine ? `<div style="margin:0 0 10px 0;">${tagsLine}</div>` : ''}
            <p style="margin:0 0 12px 0;font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#E8E4DF;">
              ${escapeHtml(pick.why)}
            </p>
            ${pick.matchedIdeaTitle ? `<p style="margin:0 0 14px 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:#C8A97E;">Matches your idea: <strong>${escapeHtml(pick.matchedIdeaTitle)}</strong></p>` : ''}
            <div>
              ${igUrl ? `<a href="${escapeHtml(igUrl)}" style="${actionStyle}background-color:#C8A97E;color:#0A0A0A;font-weight:bold;">View Instagram</a>` : ''}
              ${addUrl ? `<a href="${escapeHtml(addUrl)}" style="${actionStyle}border:1px solid #C8A97E;color:#E8E4DF;">Open Quick Add</a>` : ''}
              ${srcUrl ? `<a href="${escapeHtml(srcUrl)}" style="${actionStyle}border:1px solid #2F2F2F;color:#9B958E;">Source</a>` : ''}
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>`
}

export function renderHtmlDigest({ picks = [], profile = {}, meta = {}, thumbnails = new Map(), imageMode = 'data' } = {}) {
  const generatedDate = String(meta.generatedAt || new Date().toISOString()).slice(0, 10)
  const topStyles = (profile.tagWeights || []).slice(0, 3).map((t) => t.tag).join(', ') || 'mixed styles'
  const cards = picks.length
    ? picks.map((pick, index) => renderCardHtml(pick, index, meta.appUrl, thumbnails.get(pick.handle), imageMode)).join('')
    : `<tr><td style="padding:20px;background-color:#141414;border:1px solid #262626;color:#9B958E;font-family:Helvetica,Arial,sans-serif;font-size:14px;">No fresh artists cleared exclusions this run.</td></tr>`

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sable Weekly Scout — ${escapeHtml(generatedDate)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0A0A0A;color:#E8E4DF;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0A0A0A;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;">
          <tr>
            <td style="padding:0 0 20px 0;border-bottom:1px solid #262626;">
              <p style="margin:0 0 6px 0;font-family:monospace;font-size:11px;letter-spacing:0.3em;text-transform:uppercase;color:#C8A97E;">SABLE SCOUT</p>
              <h1 style="margin:0 0 8px 0;font-family:Georgia,serif;font-weight:400;font-size:26px;line-height:1.2;color:#E8E4DF;">Artists worth a quick look</h1>
              <p style="margin:0;font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#9B958E;">
                Seeded from ${escapeHtml(meta.sourceLabel || 'your Sable library')} (${escapeHtml(topStyles)}) &middot; ${escapeHtml(generatedDate)}
              </p>
              ${staleBackupNote(meta) ? `<p style="margin:10px 0 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:#C8A97E;">${escapeHtml(staleBackupNote(meta))}</p>` : ''}
            </td>
          </tr>
          <tr><td style="height:20px;"></td></tr>
          ${cards}
          <tr>
            <td style="padding:12px 0 0 0;border-top:1px solid #262626;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#9B958E;">
              All profiles link out so you can judge their actual work before adding screenshots into Sable.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`
}
