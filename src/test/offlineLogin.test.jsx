import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react'

// Opening Sable with a login whose one-hour token has expired (#321), using the
// real Supabase SDK against a fake network. The SDK reports "no session" both
// when a login is rejected and when it merely couldn't be refreshed; only the
// first may sign the owner out and clear the device. Running the real SDK means
// an upgrade that changes when it gives up on a login shows up here.

const OWNER = '00000000-0000-4000-8000-00000000000a'
const LOGIN_KEY = 'sb-fictional-auth-token'
const base64 = (value) => btoa(JSON.stringify(value)).replace(/=+$/, '')

function login({ id = OWNER, expiresIn }) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn
  return {
    access_token: `${base64({ alg: 'HS256' })}.${base64({ sub: id, exp: expiresAt })}.signature`,
    refresh_token: 'fictional-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: expiresAt,
    user: { id, email: 'owner@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// What the token endpoint does; everything else Sable asks for answers empty.
let refresh
let requests

// The SDK retries a failed refresh for about 25 seconds before giving up.
const letTheSdkGiveUp = () => act(() => vi.advanceTimersByTimeAsync(60_000))

async function open() {
  vi.resetModules()
  const [{ AuthProvider }, { useAuth }, { default: ProtectedRoute }] = await Promise.all([
    import('../context/AuthContext'), import('../context/useAuth'), import('../components/ProtectedRoute'),
  ])
  function Library() {
    const { signOut } = useAuth()
    return <button onClick={() => { signOut().catch(() => {}) }}>the library</button>
  }
  render(<AuthProvider><ProtectedRoute><Library /></ProtectedRoute></AuthProvider>)
}

const library = () => screen.queryByRole('button', { name: 'the library' })
const loginPage = () => screen.queryByLabelText(/password/i)
const unsyncedWork = () => ({
  idea: localStorage.getItem('tattoo_ideas'),
  edits: localStorage.getItem('tattoo_dirty_ideas'),
  photosWaiting: localStorage.getItem('tattoo_upload_outbox'),
})
const everything = { idea: '[{"id":"raven"}]', edits: '["raven"]', photosWaiting: '{"user/a/raven.jpg":{}}' }
const nothing = { idea: null, edits: null, photosWaiting: null }

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('tattoo_last_user_id', OWNER)
  localStorage.setItem('tattoo_ideas', everything.idea)
  localStorage.setItem('tattoo_dirty_ideas', everything.edits)
  localStorage.setItem('tattoo_upload_outbox', everything.photosWaiting)
  vi.stubEnv('VITE_BACKEND', 'supabase')
  vi.stubEnv('VITE_AUTH_BACKEND', 'supabase')
  vi.stubEnv('VITE_SUPABASE_URL', 'https://fictional.supabase.co')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'fictional-anon-key')
  vi.stubEnv('VITE_PRIVATE_OWNER_ID', OWNER)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.useFakeTimers({ shouldAdvanceTime: true })
  requests = []
  refresh = () => { throw new TypeError('Failed to fetch') }
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = String(input?.url ?? input)
    requests.push({ url, authorization: new Headers(init.headers).get('Authorization') })
    if (url.includes('grant_type=refresh_token')) return refresh()
    return json(200, [])
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('opening with an expired login', () => {
  beforeEach(() => { localStorage.setItem(LOGIN_KEY, JSON.stringify(login({ expiresIn: -7200 }))) })

  it('opens the library at once, without waiting for the network', async () => {
    refresh = () => new Promise(() => {})
    await open()
    await waitFor(() => expect(library()).toBeInTheDocument())
  })

  it.each([
    ['there is no connection', () => { throw new TypeError('Failed to fetch') }],
    ['Supabase is failing', () => json(503, { message: 'unavailable' })],
    ['the free project is paused', () => json(540, { message: 'Project paused' })],
    ['the project is over its limits', () => json(402, { message: 'Service restricted' })],
    ['there have been too many requests', () => json(429, { code: 'over_request_rate_limit', message: 'slow down' })],
    ['the gateway turns the request away', () => json(401, { message: 'Invalid API key' })],
    ['two refreshes collide', () => json(409, { code: 'conflict', message: 'try again' })],
    ['something in between answers with a web page', () => new Response('<h1>Blocked</h1>', { status: 403, headers: { 'Content-Type': 'text/html' } })],
  ])('stays open and keeps everything when %s', async (_, answer) => {
    refresh = answer
    await open()
    await letTheSdkGiveUp()
    expect(library()).toBeInTheDocument()
    expect(loginPage()).not.toBeInTheDocument()
    expect(unsyncedWork()).toEqual(everything)
    expect(localStorage.getItem(LOGIN_KEY)).not.toBeNull()
  })

  it('picks the login back up when the connection returns', async () => {
    await open()
    await letTheSdkGiveUp()
    refresh = () => json(200, login({ expiresIn: 3600 }))
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(library()).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(LOGIN_KEY)).expires_at).toBeGreaterThan(Date.now() / 1000)
    expect(unsyncedWork()).toEqual(everything)
  })

  // A revoked login (signed out everywhere, account removed) still clears the device.
  it.each(['refresh_token_not_found', 'session_expired', 'user_banned'])(
    'signs out and clears the device when Supabase rejects the login (%s)',
    async (code) => {
      refresh = () => json(code === 'user_banned' ? 403 : 400, { code, message: 'no' })
      await open()
      await letTheSdkGiveUp()
      await waitFor(() => expect(loginPage()).toBeInTheDocument())
      expect(library()).not.toBeInTheDocument()
      expect(unsyncedWork()).toEqual(nothing)
    },
  )
})

describe('other logins', () => {
  it('will not open someone else\'s stored login', async () => {
    localStorage.setItem(LOGIN_KEY, JSON.stringify(login({ id: 'someone-else', expiresIn: -7200 })))
    await open()
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    expect(library()).not.toBeInTheDocument()
  })

  it('shows the login page when nothing is stored', async () => {
    await open()
    await waitFor(() => expect(loginPage()).toBeInTheDocument())
  })

  it('still clears the device on a real sign-out', async () => {
    localStorage.setItem(LOGIN_KEY, JSON.stringify(login({ expiresIn: 3600 })))
    await open()
    await waitFor(() => expect(library()).toBeInTheDocument())
    fireEvent.click(library())
    await waitFor(() => expect(loginPage()).toBeInTheDocument())
    expect(unsyncedWork()).toEqual(nothing)
  })
})

describe('the network layer', () => {
  it('leaves login and password-reset requests alone, behind a proxy path too', async () => {
    const { createOwnerFetch } = await import('../backend/supabase/ownerFetch')
    const send = vi.fn(async () => json(400, { code: 'invalid_credentials' }))
    const ownerFetch = createOwnerFetch('public', send)
    const asNobody = { headers: { Authorization: 'Bearer public' } }
    for (const url of ['https://x.example/auth/v1/token?grant_type=password', 'https://x.example/supabase/auth/v1/recover']) {
      expect((await ownerFetch(url, asNobody)).status).toBe(400)
    }
    await expect(ownerFetch('https://x.example/rest/v1/collections', asNobody)).rejects.toThrow('Not signed in')
    expect(send).toHaveBeenCalledTimes(2)
  })
})

// With no login to send, the SDK falls back to the public key. Row-level
// security answers that with "no rows" and a 200, so a delete would look done.
describe('requests without a login', () => {
  beforeEach(() => { localStorage.setItem(LOGIN_KEY, JSON.stringify(login({ expiresIn: -7200 }))) })

  it('are refused on the device instead of being sent as nobody', async () => {
    vi.resetModules()
    const { backend } = await import('../backend')
    const outcomes = Promise.allSettled([
      backend.store.list('ideas'),
      backend.store.remove('ideas', ['raven']),
      backend.store.upsert('ideas', [{ id: 'raven', updatedAt: '2026-12-01T00:00:00Z' }]),
      backend.blobs.getUrl('user/a/raven.jpg'),
    ])
    await vi.advanceTimersByTimeAsync(120_000)
    expect((await outcomes).map((o) => o.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected'])
    expect(requests.filter((r) => !r.url.includes('/auth/v1/'))).toEqual([])
  })
})
