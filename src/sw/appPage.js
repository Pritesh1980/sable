// The page public/sw.js keeps as the offline copy of Sable: what counts as one,
// which files it needs, and how long to wait for the host before opening it
// (#320). Pure and testable here; public/sw.js mirrors it inline, because it
// can't import an ES module. src/test/swOffline.test.js runs that file.

// Long enough for a slow phone connection to fetch a 2 KB page, short enough
// not to feel broken when the signal is there but nothing gets through.
export const PAGE_WAIT_MS = 3000

// A host can answer with a sign-in or error page, sometimes with a 200. Only
// Sable's own page has the element React mounts on (index.html).
export function isAppPage(html) {
  return html.includes('<div id="root">')
}

// The scripts and styles the page loads before it can show anything.
export function pageAssets(html, base = '/') {
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
  return [...new Set(urls)].filter((url) => url.startsWith(`${base}assets/`))
}
