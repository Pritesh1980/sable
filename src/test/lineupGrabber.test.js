// @vitest-environment jsdom
import '@testing-library/jest-dom'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { buildGrabber, grabberBody, parseLineupHash, MAX_HANDOFF_CHARS } from '../data/lineupGrabber'
import { parseLineup } from '../data/lineup'

const APP_URL = 'https://pritesh1980.github.io/sable/'

function grabber(conventionId = 'big-london') {
  return buildGrabber({ appUrl: APP_URL, conventionId })
}

// Decode the URL once, as the browser does before running the saved bookmark.
function decode(url) {
  return decodeURIComponent(url.slice('javascript:'.length))
}

function runGrabber(url = grabber()) {
  new Function(decode(url))()
  vi.advanceTimersByTime(60_000)
}

let clipboard

beforeEach(() => {
  vi.useFakeTimers()
  clipboard = vi.fn(() => Promise.resolve())
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: clipboard },
    configurable: true,
  })
  window.scrollTo = vi.fn()
  document.body.innerHTML = ''
})

afterEach(() => {
  document.head.innerHTML = ''
  vi.useRealTimers()
})

function copied() {
  expect(clipboard).toHaveBeenCalled()
  return clipboard.mock.calls.at(-1)[0]
}

describe('buildGrabber', () => {
  it('is a single-line javascript: URL', () => {
    const url = grabber()
    expect(url.startsWith('javascript:')).toBe(true)
    expect(url).not.toMatch(/\r|\n/)
  })

  it('encodes URL delimiters as valid percent escapes', () => {
    const url = grabber()
    expect(url).not.toContain('#')
    expect(url).not.toMatch(/%(?![0-9A-F]{2})/)
  })

  it('runs the grabber directly and preserves the source emitted by the build', () => {
    // Preserve real line breaks emitted as template literals by the minifier.
    const decoded = decode(grabber())
    expect(decoded).toBe(`void (${grabberBody.toString()})("${APP_URL}conventions","big-london")`)
    expect(decoded).not.toMatch(/\beval\s*\(|\batob\s*\(/)
  })

  it.each(['file:///tmp/', 'data:text/plain,x', 'https://user:pass@example.test/', 'https://example.test/?arg=1'])(
    'rejects a base URL that cannot be used for a handoff (%s)',
    (appUrl) => {
      expect(() => buildGrabber({ appUrl, conventionId: 'big-london' })).toThrow(TypeError)
    },
  )

  it('rejects an invalid show ID', () => {
    expect(() => buildGrabber({ appUrl: APP_URL, conventionId: 'not a slug' })).toThrow(TypeError)
  })

  it('keeps the subpath and passes the app URL and show ID as data', () => {
    const appUrl = "https://example.test/sable's%20guide"
    const url = buildGrabber({ appUrl, conventionId: 'brighton' })
    document.body.innerHTML = '<a href="https://instagram.com/atewamz">Ate Wamz</a>'
    runGrabber(url)
    const link = document.querySelector('[data-sable-grabber] a')
    expect(link.href).toBe("https://example.test/sable's%20guide/conventions#lineup=brighton&data=Ate%20Wamz%20%40atewamz")
  })
})

describe('the grabber, run on a line-up page', () => {
  it('harvests instagram links as "Name @handle" lines', () => {
    document.body.innerHTML = `
      <a href="https://www.instagram.com/oscarakermo/">Oscar Akermo</a>
      <a href="https://instagram.com/kubalizmus">Martin Kubala</a>
    `
    runGrabber()
    expect(copied()).toBe('Oscar Akermo @oscarakermo\nMartin Kubala @kubalizmus')
  })

  it('takes the name from a nearby heading when the link is just the handle', () => {
    document.body.innerHTML = `
      <article><h3>Ate Wamz</h3><a href="https://instagram.com/atewamz">@atewamz</a></article>
    `
    runGrabber()
    expect(copied()).toBe('Ate Wamz @atewamz')
  })

  it('dedupes repeated links and ignores post/profile-chrome URLs', () => {
    document.body.innerHTML = `
      <a href="https://instagram.com/kubalizmus">Martin Kubala</a>
      <a href="https://instagram.com/kubalizmus">Martin Kubala</a>
      <a href="https://www.instagram.com/p/Cabc123/">A post</a>
      <a href="https://www.instagram.com/explore/tags/tattoo/">Explore</a>
    `
    runGrabber()
    expect(copied()).toBe('Martin Kubala @kubalizmus')
  })

  it('falls back to the page text when the line-up links nobody', () => {
    document.body.innerHTML = '<div>ignored</div>'
    Object.defineProperty(document.body, 'innerText', {
      value: 'Artist List\nAte Wamz\nMartin Kubala',
      configurable: true,
    })
    runGrabber()
    expect(copied()).toContain('Ate Wamz')
  })

  it('scrolls the page to force the lazy list to load, then returns to the top', () => {
    document.body.innerHTML = '<a href="https://instagram.com/atewamz">Ate Wamz</a>'
    runGrabber()
    expect(window.scrollTo).toHaveBeenCalled()
    expect(window.scrollTo.mock.calls.at(-1)).toEqual([0, 0])
  })

  it('clicks a "load more" control if the page has one', () => {
    document.body.innerHTML = `
      <button id="more">Load more</button>
      <a href="https://instagram.com/atewamz">Ate Wamz</a>
    `
    const click = vi.fn()
    document.getElementById('more').addEventListener('click', click)
    runGrabber()
    expect(click).toHaveBeenCalled()
  })

  it('shows the count and a one-tap hand-off back into Sable', () => {
    document.body.innerHTML = `
      <a href="https://instagram.com/oscarakermo">Oscar Akermo</a>
      <a href="https://instagram.com/kubalizmus">Martin Kubala</a>
    `
    runGrabber()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay).not.toBeNull()
    expect(overlay.textContent).toMatch(/2 artists/)

    const link = overlay.querySelector('a')
    expect(link.getAttribute('href')).toContain(`${APP_URL}conventions#lineup=big-london&data=`)
    const handed = parseLineupHash(new URL(link.getAttribute('href')).hash)
    expect(handed.conventionId).toBe('big-london')
    expect(handed.text).toBe('Oscar Akermo @oscarakermo\nMartin Kubala @kubalizmus')
  })

  it('leaves the harvest in a textarea too, for when the clipboard is refused', () => {
    clipboard.mockImplementation(() => { throw new Error('denied') })
    document.body.innerHTML = '<a href="https://instagram.com/atewamz">Ate Wamz</a>'
    runGrabber()
    expect(document.querySelector('[data-sable-grabber] textarea').value).toBe('Ate Wamz @atewamz')
  })

  // writeText returns a promise: a refused clipboard rejects it rather than
  // throwing, and the surrounding try cannot catch that. Left alone, it lands
  // as an unhandled rejection on the show's page.
  it('handles a clipboard that refuses by rejecting, not throwing', async () => {
    const unhandled = []
    const onUnhandled = (reason) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      // A plain function, not vi.fn: a spy records how its returned promise
      // settles, which attaches a handler and would hide exactly this bug.
      Object.defineProperty(window.navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
      })
      document.body.innerHTML = '<a href="https://instagram.com/atewamz">Ate Wamz</a>'
      runGrabber()
      vi.useRealTimers()
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(unhandled).toEqual([])
      expect(document.querySelector('[data-sable-grabber] textarea').value).toBe('Ate Wamz @atewamz')
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('produces exactly what the importer parses — the whole point of it', () => {
    document.body.innerHTML = `
      <a href="https://instagram.com/oscarakermo/">Oscar Akermo</a>
      <article><h3>Ate Wamz</h3><a href="https://instagram.com/atewamz">@atewamz</a></article>
    `
    runGrabber()
    expect(parseLineup(copied())).toEqual([
      { name: 'Oscar Akermo', handle: 'oscarakermo', note: '' },
      { name: 'Ate Wamz', handle: 'atewamz', note: '' },
    ])
  })

  it('warns and points to the embedded list when a cross-origin Airtable frame hides the roster', () => {
    const embed = 'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx'
    document.body.innerHTML = `
      <iframe src="${embed}"></iframe>
      <footer><a href="https://instagram.com/tattoofreeze">Tattoo Freeze</a></footer>
    `
    runGrabber()
    expect(clipboard).not.toHaveBeenCalled()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay).not.toBeNull()
    expect(overlay.textContent).toMatch(/embedded frame/i)
    const embedLink = overlay.querySelector('[data-sable-embed-link]')
    expect(embedLink).toHaveAttribute('href', embed)
    expect(embedLink).toHaveAttribute('target', '_blank')
    expect(embedLink).toHaveAttribute('rel', 'noopener noreferrer')
    expect(embedLink.textContent).toMatch(/open embedded list/i)
    const fallbackLink = overlay.querySelector('a[href*="#lineup="]')
    expect(fallbackLink).not.toBeNull()
    expect(fallbackLink.textContent).toMatch(/import the 1 link found anyway/i)
  })

  it('omits the fallback import link when a blocked embed page has zero Instagram links', () => {
    const embed = 'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx'
    document.body.innerHTML = `<iframe src="${embed}"></iframe>`
    runGrabber()
    expect(clipboard).not.toHaveBeenCalled()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay.querySelector('[data-sable-embed-link]')).toHaveAttribute('href', embed)
    expect(overlay.querySelector('a[href*="#lineup="]')).toBeNull()
  })

  it('still shows the blocked notice at the 5-link boundary with a secondary fallback', () => {
    const embed = 'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx'
    document.body.innerHTML = `
      <iframe src="${embed}"></iframe>
      ${Array.from({ length: 5 }, (_, i) => `<a href="https://instagram.com/sponsor${i}">Sponsor ${i}</a>`).join('')}
    `
    runGrabber()
    expect(clipboard).not.toHaveBeenCalled()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay.textContent).toMatch(/embedded frame/i)
    expect(overlay.querySelector('[data-sable-embed-link]')).toHaveAttribute('href', embed)
    expect(overlay.querySelector('a[href*="#lineup="]').textContent).toMatch(/import the 5 links found anyway/i)
  })

  it('still harvests at 6 links while keeping a secondary link to the embedded roster', () => {
    const embed = 'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx'
    document.body.innerHTML = `
      <iframe src="${embed}"></iframe>
      ${Array.from({ length: 6 }, (_, i) => `<a href="https://instagram.com/artist${i}">Artist ${i}</a>`).join('')}
    `
    runGrabber()
    expect(clipboard).toHaveBeenCalled()
    expect(copied().split('\n')).toHaveLength(6)
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay.querySelector('a[href*="#lineup="]').textContent).toMatch(/import 6 artists into sable/i)
    const embedLink = overlay.querySelector('[data-sable-embed-link]')
    expect(embedLink).toHaveAttribute('href', embed)
    expect(embedLink).toHaveAttribute('target', '_blank')
    expect(embedLink).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('resolves relative iframe URLs against document.baseURI', () => {
    document.head.innerHTML = '<base href="https://airtable.com/">'
    document.body.innerHTML = '<iframe src="embed/app123/shr456"></iframe>'
    runGrabber()
    const embedLink = document.querySelector('[data-sable-grabber] [data-sable-embed-link]')
    expect(embedLink).toHaveAttribute('href', 'https://airtable.com/embed/app123/shr456')
  })

  it('ignores non-roster iframes and non-http iframe URLs', () => {
    document.body.innerHTML = `
      <iframe src="https://www.youtube.com/embed/abc"></iframe>
      <iframe src="data:text/html,hello"></iframe>
      <a href="https://instagram.com/atewamz">Ate Wamz</a>
    `
    runGrabber()
    expect(copied()).toBe('Ate Wamz @atewamz')
  })
})

describe('grabberBody direct execution', () => {
  it('harvests links, ignores non-roster iframes, and closes the overlay', () => {
    document.body.innerHTML = `
      <iframe src=""></iframe>
      <iframe src="data:text/html,hello"></iframe>
      <iframe src="/same-origin-frame"></iframe>
      <iframe src="http://[invalid"></iframe>
      <iframe src="https://www.youtube.com/embed/abc"></iframe>
      <button type="button">Load more</button>
      <article><h3>Ate Wamz</h3><a href="https://instagram.com/atewamz">@atewamz</a></article>
      <a href="https://instagram.com/oscarakermo/">Oscar Akermo</a>
    `
    grabberBody(`${APP_URL}conventions`, 'big-london')
    vi.advanceTimersByTime(60_000)

    expect(copied()).toBe('Ate Wamz @atewamz\nOscar Akermo @oscarakermo')
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay).not.toBeNull()
    overlay.querySelector('button').click()
    expect(document.querySelector('[data-sable-grabber]')).toBeNull()
  })

  it('keeps the embedded-list link alongside 6 harvested links and resolves baseURI directly', () => {
    document.head.innerHTML = '<base href="https://airtable.com/">'
    document.body.innerHTML = `
      <iframe src="embed/app123/shr456"></iframe>
      ${Array.from({ length: 6 }, (_, i) => `<a href="https://instagram.com/artist${i}">Artist ${i}</a>`).join('')}
    `
    grabberBody(`${APP_URL}conventions`, 'tattoo-freeze')
    vi.advanceTimersByTime(60_000)

    expect(clipboard).toHaveBeenCalled()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay.querySelector('[data-sable-embed-link]')).toHaveAttribute(
      'href',
      'https://airtable.com/embed/app123/shr456',
    )
    expect(overlay.querySelector('a[href*="#lineup="]')).not.toBeNull()
  })

  it.each([
    'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx',
    'https://sub.airtable.com/embed/app123/shr456',
    'https://myshow.notion.site/artists',
    'https://docs.google.com/spreadsheets/d/abc123/pubhtml',
  ])('shows embed and fallback links and closes cleanly when blocked by %s', (embedUrl) => {
    document.body.innerHTML = `
      <iframe src="${embedUrl}"></iframe>
      <a href="https://instagram.com/tattoofreeze">Tattoo Freeze</a>
    `
    grabberBody(`${APP_URL}conventions`, 'tattoo-freeze')
    vi.advanceTimersByTime(60_000)

    expect(clipboard).not.toHaveBeenCalled()
    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay).not.toBeNull()
    expect(overlay.querySelector('[data-sable-embed-link]')).toHaveAttribute('href', embedUrl)
    expect(overlay.querySelector('a[href*="#lineup="]').textContent).toMatch(/1 link found anyway/i)
    overlay.querySelector('button').click()
    expect(document.querySelector('[data-sable-grabber]')).toBeNull()
  })

  it('omits fallback import link when blocked with zero outer links directly', () => {
    const embedUrl = 'https://airtable.com/embed/app412SJeE6FnbuEU/shrsaZKFqLLafGvXx'
    document.body.innerHTML = `<iframe src="${embedUrl}"></iframe>`
    grabberBody(`${APP_URL}conventions`, 'tattoo-freeze')
    vi.advanceTimersByTime(60_000)

    const overlay = document.querySelector('[data-sable-grabber]')
    expect(overlay.querySelector('[data-sable-embed-link]')).toHaveAttribute('href', embedUrl)
    expect(overlay.querySelector('a[href*="#lineup="]')).toBeNull()
  })
})

describe('parseLineupHash', () => {
  it('reads a hand-off back out of the URL', () => {
    const hash = `#lineup=big-london&data=${encodeURIComponent('Ate Wamz @atewamz\n@kubalizmus')}`
    expect(parseLineupHash(hash)).toEqual({
      conventionId: 'big-london',
      text: 'Ate Wamz @atewamz\n@kubalizmus',
    })
  })

  it('ignores anything that is not a hand-off', () => {
    expect(parseLineupHash('')).toBeNull()
    expect(parseLineupHash('#tab=boards')).toBeNull()
    expect(parseLineupHash('#lineup=big-london')).toBeNull()
    expect(parseLineupHash('#data=whatever')).toBeNull()
  })

  it('refuses a payload far larger than any real line-up', () => {
    const huge = `#lineup=big-london&data=${'a'.repeat(MAX_HANDOFF_CHARS + 1)}`
    expect(parseLineupHash(huge)).toBeNull()
  })

  it('rejects a convention id that is not a plain slug', () => {
    expect(parseLineupHash('#lineup=../../etc&data=x')).toBeNull()
  })
})
