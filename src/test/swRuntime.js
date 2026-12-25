import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { runInNewContext } from 'node:vm'

// Runs the shipped public/sw.js itself, in a sandbox with a fake network and
// Cache Storage, so tests can check what the worker does and not just what its
// text says. `host(request)` answers every fetch: return a Response (or a
// stand-in), throw for "can't be reached", or return a promise that never
// settles for a stalled connection.

const ORIGIN = 'https://sable.example'

// Cache keys are absolute URLs, as in a browser; Vary is ignored throughout.
function fakeCaches(fetchFrom) {
  const stores = new Map()
  const keyOf = (request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map())
    const entries = stores.get(name)
    const cache = {
      match: async (request) => entries.get(keyOf(request))?.clone(),
      put: async (request, response) => { entries.set(keyOf(request), response) },
      delete: async (request) => entries.delete(keyOf(request)),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
      add: async (request) => {
        const response = await fetchFrom(request)
        if (!response.ok) throw new TypeError('bad response')
        entries.set(keyOf(request), response)
      },
      // All or nothing, like the real one.
      addAll: async (requests) => {
        const responses = await Promise.all(requests.map((request) => fetchFrom(request)))
        if (responses.some((response) => !response.ok)) throw new TypeError('bad response')
        requests.forEach((request, i) => entries.set(keyOf(request), responses[i]))
      },
    }
    return cache
  }
  return {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (request) => {
      for (const name of stores.keys()) {
        const hit = await (await open(name)).match(request)
        if (hit) return hit
      }
      return undefined
    },
  }
}

export function loadServiceWorker({ base = '/', manifest = [], host }) {
  const source = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8')
    .replace('/* __PRECACHE_MANIFEST__ */ []', JSON.stringify(manifest))
  const handlers = {}
  const requests = []
  const fetchFrom = async (input, init = {}) => {
    const request = typeof input === 'string' ? { url: new URL(input, ORIGIN).href, ...init } : input
    requests.push(request)
    return host({ ...request, path: new URL(request.url).pathname })
  }
  const caches = fakeCaches(fetchFrom)
  runInNewContext(source, {
    URL,
    Response,
    caches,
    fetch: fetchFrom,
    // Late-bound, so vitest's fake timers drive the worker's clock too.
    setTimeout: (...args) => globalThis.setTimeout(...args),
    clearTimeout: (...args) => globalThis.clearTimeout(...args),
    self: {
      location: { pathname: `${base}sw.js`, origin: ORIGIN },
      addEventListener: (name, handler) => { handlers[name] = handler },
      skipWaiting() {},
      clients: { claim: async () => {} },
    },
  })

  const lifecycle = async (name) => {
    const work = []
    handlers[name]({ waitUntil: (promise) => work.push(promise) })
    await Promise.all(work)
  }
  // Resolves to what the page would receive, or undefined if the worker left
  // the request to the browser.
  const request = (path, overrides) => {
    let answer
    handlers.fetch({
      request: { url: ORIGIN + path, method: 'GET', mode: 'cors', destination: '', ...overrides },
      respondWith: (response) => { answer = response },
      waitUntil() {},
    })
    return answer
  }
  return {
    caches,
    requests,
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    openPage: (path) => request(path, { mode: 'navigate', destination: 'document' }),
    getAsset: (path, destination = 'image') => request(path, { mode: 'no-cors', destination }),
    saved: async (path) => (await caches.match(path))?.text(),
  }
}
