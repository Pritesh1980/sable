// The network layer under the Supabase SDK. It closes two gaps in what the SDK
// does with a login it can't refresh (#321).

// Supabase turning a login down: a 4xx from its own API, which answers in JSON.
// Not 402 (project over its limits) or 429 (too many requests), which say
// nothing about the login, nor a web page from something in between.
function rejectsTheLogin(res) {
  return res.status >= 400 && res.status < 500 && res.status !== 402 && res.status !== 429
    && (res.headers.get('content-type') || '').includes('json')
}

export function createOwnerFetch(publicKey, send = (...args) => fetch(...args)) {
  return async (input, init) => {
    const { pathname, searchParams } = new URL(input?.url ?? input)

    if (!pathname.startsWith('/auth/v1/')) {
      // With no login to send, the SDK sends the public key. Row-level security
      // answers that with "no rows" and a 200, so a delete would look done and
      // then come back. Everything stored here is the owner's: fail instead, and
      // sync keeps the change for next time.
      const authorization = new Headers(init?.headers).get('Authorization')
      if (!authorization || authorization === `Bearer ${publicKey}`) throw new TypeError('Not signed in to Supabase yet')
      return send(input, init)
    }

    const res = await send(input, init)
    if (res.ok || searchParams.get('grant_type') !== 'refresh_token' || rejectsTheLogin(res)) return res
    // A paused free project answers 540, and the SDK would throw the login away.
    // A 503 is what it retries.
    return new Response(null, { status: 503 })
  }
}
