// The line-up grabber: a bookmarklet that reads a show's artist page *for* you.
//
// Why this exists: the shows publish their line-up as a lazy-loading list, so
// "select all → copy" gets you the first screenful and nothing else, and
// scrolling 500 artists into existence by thumb is not a plan. Sable cannot
// fetch the page itself either — a browser blocks cross-origin reads, and there
// is no backend to proxy it.
//
// So the code goes to the page instead of the page coming to the code. Saved
// once as a bookmark, the grabber scrolls the list to the bottom, harvests
// every Instagram link it finds, and hands the result straight back to Sable
// through a URL (with a clipboard copy and a textarea as fallbacks).
//
// It only ever reads the DOM of the page the user deliberately runs it on, and
// only sends anything to Sable's own origin — which the user's own browser
// then imports through the same strict parser as a hand-paste.

// A generous ceiling on a hand-off payload: 500 artists is ~20k characters
// encoded, so anything past this is not a line-up.
export const MAX_HANDOFF_CHARS = 200_000

// Convention ids are slugs (see src/data/conventions.js). Anything else in the
// hash is not one of ours.
const CONVENTION_ID = /^[a-z0-9-]{1,64}$/

/* eslint-disable no-empty */
// This function is serialized into the bookmarklet. It must be self-contained
// because it runs on the show’s page without Sable’s module scope.
export function grabberBody(handoffUrl, conventionId) {
  var STEP = 250
  var MAX_PASSES = 200
  var QUIET_PASSES = 4
  var doc = document
  var win = window
  var HASH = '#'

  var status = doc.createElement('div')
  status.setAttribute('data-sable-status', '1')
  status.setAttribute(
    'style',
    'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;background:rgba(10,10,10,0.94);color:rgb(240,235,225);font:14px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;padding:12px 14px;border-radius:2px;border:1px solid rgba(180,40,40,0.6)'
  )
  status.textContent = 'Sable: loading the full line-up...'
  if (doc.body) { doc.body.appendChild(status) }

  var text = function (el) {
    return ((el && el.textContent) || '').replace(/\s+/g, ' ').trim()
  }

  var harvestedLinks = 0

  var findEmbeddedRoster = function () {
    var frames = doc.querySelectorAll('iframe[src]')
    for (var i = 0; i < frames.length; i++) {
      var raw = (frames[i].getAttribute('src') || '').trim()
      if (!raw) { continue }
      try {
        var parsed = new URL(raw, doc.baseURI || win.location.href)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') { continue }
        if (parsed.origin === win.location.origin) { continue }
        var host = parsed.hostname.toLowerCase()
        var isAirtable = host === 'airtable.com' || host.slice(-13) === '.airtable.com'
        var isNotion = host === 'notion.site' || host.slice(-12) === '.notion.site'
        var isSheet = host === 'docs.google.com' && parsed.pathname.indexOf('/spreadsheets/') === 0
        if (isAirtable || isNotion || isSheet) { return parsed.href }
      } catch {}
    }
    return ''
  }

  var harvest = function () {
    var seen = {}
    var lines = []
    var anchors = doc.querySelectorAll('a[href*="instagram.com/"]')
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i]
      var match = (a.getAttribute('href') || '').match(/instagram\.com\/([A-Za-z0-9._]{1,30})/)
      if (!match) { continue }
      var handle = match[1].toLowerCase()
      /* Instagram's own routes, not artists. */
      if (handle === 'p' || handle === 'reel' || handle === 'reels' || handle === 'explore' || handle === 'stories' || handle === 'tv') { continue }
      if (seen[handle]) { continue }
      seen[handle] = 1
      var label = text(a)
      var name = ''
      if (label && label.length < 60 && label.replace(/^@/, '').toLowerCase() !== handle && label.toLowerCase().indexOf('instagram') < 0) {
        name = label
      }
      var box = a.parentElement
      for (var depth = 0; !name && box && depth < 4; depth++) {
        var heading = text(box.querySelector('h1,h2,h3,h4,h5,h6'))
        if (heading && heading.length < 60) { name = heading }
        box = box.parentElement
      }
      lines.push(name ? name + ' @' + handle : '@' + handle)
    }
    harvestedLinks = lines.length
    if (lines.length) { return lines.join('\n') }
    /* No links at all: hand back the page text and let Sable's parser sift it. */
    return ((doc.body && doc.body.innerText) || '').trim()
  }

  var makeOverlay = function (headingText, hintText) {
    var panel = doc.createElement('div')
    panel.setAttribute('data-sable-grabber', '1')
    panel.setAttribute(
      'style',
      'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:rgba(8,8,8,0.96);color:rgb(240,235,225);font:15px -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;padding:20px;overflow:auto'
    )

    var title = doc.createElement('p')
    title.textContent = headingText
    title.setAttribute('style', 'margin:0 0 4px;font-size:20px')
    panel.appendChild(title)

    var hint = doc.createElement('p')
    hint.textContent = hintText
    hint.setAttribute('style', 'margin:0 0 14px;opacity:0.7;font-size:13px')
    panel.appendChild(hint)

    return panel
  }

  var finishOverlay = function (panel) {
    var close = doc.createElement('button')
    close.textContent = 'Close'
    close.setAttribute('style', 'margin-top:12px;padding:12px 18px;background:none;color:rgb(240,235,225);border:1px solid rgba(255,255,255,0.3);border-radius:2px;font-size:14px')
    close.onclick = function () { panel.remove() }
    panel.appendChild(close)

    if (status.parentNode) { status.remove() }
    if (doc.body) { doc.body.appendChild(panel) }
  }

  var appendSecondaryLink = function (panel, href, label, newTab) {
    var alt = doc.createElement('a')
    alt.setAttribute('href', href)
    if (newTab) {
      alt.setAttribute('target', '_blank')
      alt.setAttribute('rel', 'noopener noreferrer')
      alt.setAttribute('data-sable-embed-link', '1')
    }
    alt.textContent = label
    alt.setAttribute(
      'style',
      'display:block;padding:12px 14px;margin-bottom:14px;text-align:center;border:1px solid rgba(255,255,255,0.3);color:rgb(240,235,225);text-decoration:none;border-radius:2px;font-size:13px'
    )
    panel.appendChild(alt)
  }

  var presentBlocked = function (embedUrl, harvested, linksCount) {
    var panel = makeOverlay(
      'This line-up is in an embedded frame',
      'Your browser blocks the grabber from reading cross-origin embeds (such as Airtable), so only outer page links were visible. Open the embedded list or copy artists from it and paste them into Sable.'
    )

    var link = doc.createElement('a')
    link.setAttribute('href', embedUrl)
    link.setAttribute('target', '_blank')
    link.setAttribute('rel', 'noopener noreferrer')
    link.setAttribute('data-sable-embed-link', '1')
    link.textContent = 'Open embedded list'
    link.setAttribute(
      'style',
      'display:block;padding:14px;margin-bottom:14px;text-align:center;background:rgb(150,30,30);color:rgb(255,250,245);text-decoration:none;border-radius:2px;font-weight:600'
    )
    panel.appendChild(link)

    if (harvested && linksCount > 0) {
      var fallbackHref = handoffUrl + HASH + 'lineup=' + conventionId + '&data=' + encodeURIComponent(harvested)
      var fallbackLabel = 'Import the ' + linksCount + (linksCount === 1 ? ' link' : ' links') + ' found anyway'
      appendSecondaryLink(panel, fallbackHref, fallbackLabel, false)
    }

    finishOverlay(panel)
  }

  var present = function (harvested, embedUrl) {
    var count = harvested ? harvested.split('\n').length : 0
    /* A refused clipboard rejects (a quirky one may throw); the executor turns either into one caught rejection. The textarea below is the fallback. */
    var clip = win.navigator && win.navigator.clipboard
    if (clip) { new Promise(function (resolve) { resolve(clip.writeText(harvested)) }).catch(function () {}) }

    var panel = makeOverlay(
      'Sable found ' + count + ' artists',
      'Copied to your clipboard. Tap below to import them, or paste them into the artist index yourself.'
    )

    var link = doc.createElement('a')
    link.setAttribute('href', handoffUrl + HASH + 'lineup=' + conventionId + '&data=' + encodeURIComponent(harvested))
    link.textContent = 'Import ' + count + ' artists into Sable'
    link.setAttribute(
      'style',
      'display:block;padding:14px;margin-bottom:14px;text-align:center;background:rgb(150,30,30);color:rgb(255,250,245);text-decoration:none;border-radius:2px;font-weight:600'
    )
    panel.appendChild(link)

    if (embedUrl) {
      appendSecondaryLink(panel, embedUrl, 'Open embedded list', true)
    }

    var area = doc.createElement('textarea')
    area.value = harvested
    area.setAttribute('style', 'display:block;width:auto;min-width:0;height:38vh;background:rgb(16,16,16);color:rgb(230,225,215);border:1px solid rgba(255,255,255,0.2);border-radius:2px;padding:10px;font:12px ui-monospace,Menlo,monospace')
    panel.appendChild(area)

    finishOverlay(panel)
    try { area.focus(); area.select() } catch {}
  }

  var lastHeight = -1
  var quiet = 0
  var passes = 0

  var step = function () {
    var clickables = doc.querySelectorAll('button,a,[role="button"]')
    for (var i = 0; i < clickables.length; i++) {
      var label = text(clickables[i]).toLowerCase()
      if (label === 'load more' || label === 'show more' || label === 'see more' || label === 'view more') {
        try { clickables[i].click() } catch {}
      }
    }

    win.scrollTo(0, (doc.body && doc.body.scrollHeight) || 0)
    var height = (doc.body && doc.body.scrollHeight) || 0
    if (height === lastHeight) { quiet++ } else { quiet = 0; lastHeight = height }
    passes++
    status.textContent = 'Sable: loading the full line-up... (' + passes + ')'

    if (quiet >= QUIET_PASSES || passes >= MAX_PASSES) {
      win.scrollTo(0, 0)
      var harvested = harvest()
      var embedUrl = findEmbeddedRoster()
      if (embedUrl && harvestedLinks <= 5) {
        presentBlocked(embedUrl, harvested, harvestedLinks)
      } else {
        present(harvested, embedUrl)
      }
      return
    }
    win.setTimeout(step, STEP)
  }

  step()
}
/* eslint-enable no-empty */

// The browser decodes the bookmarklet once before running it. Preserve the
// minifier’s output, including real newlines inside template strings, and encode
// URL delimiters such as # and % that could otherwise corrupt the bookmark.
export function buildGrabber({ appUrl, conventionId }) {
  const base = new URL(appUrl)
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new TypeError('Expected an HTTP(S) app base URL without credentials, query, or fragment')
  }
  if (typeof conventionId !== 'string' || !CONVENTION_ID.test(conventionId)) {
    throw new TypeError('Expected a convention ID slug')
  }
  if (!base.pathname.endsWith('/')) base.pathname += '/'
  const handoff = new URL('conventions', base).href
  const source = `void (${grabberBody.toString()})(${JSON.stringify(handoff)},${JSON.stringify(conventionId)})`
  // S1523 flags the scheme required for bookmarks. Only the bundled function
  // runs, with the validated destination and convention passed as JSON strings.
  return `javascript:${encodeURIComponent(source)}` // NOSONAR
}

// Where the app itself lives, so the grabber can hand a harvest back to it.
// Base-aware (the demo is served under /sable/), and always ends in a slash.
export function appBaseUrl(loc = globalThis.location, base = import.meta.env?.BASE_URL || '/') {
  const origin = loc?.origin || ''
  const path = base.endsWith('/') ? base : `${base}/`
  return `${origin}${path}`
}

// The other end of the hand-off: `#lineup=<conventionId>&data=<pasted text>`.
// Treated as untrusted input — bounded, slug-checked, and then fed through the
// same strict parser a hand-paste goes through.
export function parseLineupHash(hash = '') {
  const raw = String(hash || '').replace(/^#/, '')
  if (!raw || raw.length > MAX_HANDOFF_CHARS) return null
  const params = new URLSearchParams(raw)
  const conventionId = params.get('lineup')
  const text = params.get('data')
  if (!conventionId || !text) return null
  if (!CONVENTION_ID.test(conventionId)) return null
  return { conventionId, text }
}
