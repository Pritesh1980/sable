import http from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import process from 'node:process'

// Serves the built demo from dist/ (the suite's web server builds it) and can be
// told to misbehave, to check what the service worker leaves behind (#320).
// `host.fault` applies to page loads only, except 'down', which drops everything:
//   'down'     connection refused
//   'signIn'   a sign-in page with a 200
//   'redirect' a redirect to a sign-in page on another address
//   'failing'  a 503 page
//   'stalled'  accepts the connection and never answers
// `redirectsIndex` answers /index.html with a 307 to /, as some hosts do.

const TYPES = {
  '.css': 'text/css', '.glb': 'model/gltf-binary', '.html': 'text/html', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp',
}
const SIGN_IN = '<!doctype html><title>Sign in</title><h1>Sign in first</h1>'

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, () => resolve(server))
})

export async function faultyHost({ redirectsIndex = false } = {}) {
  const dist = join(process.cwd(), 'dist')
  const host = { fault: null }
  const elsewhere = await listen((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(SIGN_IN))
  const server = await listen((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    const page = (status, body) => res.writeHead(status, { 'content-type': 'text/html' }).end(body)
    if (host.fault === 'down') return req.socket.destroy()
    if (req.headers['sec-fetch-mode'] === 'navigate') {
      if (host.fault === 'signIn') return page(200, SIGN_IN)
      if (host.fault === 'failing') return page(503, '<h1>Service unavailable</h1>')
      if (host.fault === 'stalled') return undefined
      if (host.fault === 'redirect') {
        return res.writeHead(302, { location: `http://127.0.0.1:${elsewhere.address().port}/` }).end()
      }
    }
    if (redirectsIndex && pathname === '/index.html') return res.writeHead(307, { location: '/' }).end()
    let file = join(dist, pathname)
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html')
    return res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(readFileSync(file))
  })
  host.url = `http://localhost:${server.address().port}`
  host.close = () => Promise.all([server, elsewhere].map((s) => {
    s.closeAllConnections()
    return new Promise((resolve) => { s.close(resolve) })
  }))
  return host
}
