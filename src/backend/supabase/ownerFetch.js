// The network layer under the Supabase SDK. It closes two gaps in what the SDK
// does with a login it can't refresh (#321).

// Supabase's codes for a login that is over. Named one by one, because the SDK
// deletes the login on any error it doesn't recognise and the device is then
// cleared: a paused project, a gateway's 401 or a web page says nothing about the
// login. One missing from this list costs a sync that keeps failing, not data.
const LOGIN_IS_OVER = new Set([
  'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired',
  'user_not_found', 'user_banned', 'invalid_grant',
])

async function rejectsTheLogin(res) {
  const body = await res.clone().json().catch(() => null)
  // Supabase has used all three names for this field.
  return [body?.code, body?.error_code, body?.error].some((code) => LOGIN_IS_OVER.has(code))
}

export function createOwnerFetch(publicKey, send = (...args) => fetch(...args)) {
  return async (input, init) => {
    const { pathname, searchParams } = new URL(input?.url ?? input)

    if (!pathname.includes('/auth/v1/')) {
      // With no login to send, the SDK sends the public key. Row-level security
      // answers that with "no rows" and a 200, so a delete would look done and
      // then come back. Everything stored here is the owner's: fail instead, and
      // sync keeps the change for next time.
      const authorization = new Headers(init?.headers).get('Authorization')
      if (!authorization || authorization === `Bearer ${publicKey}`) throw new TypeError('Not signed in to Supabase yet')
      return send(input, init)
    }

    const res = await send(input, init)
    if (res.ok || searchParams.get('grant_type') !== 'refresh_token' || await rejectsTheLogin(res)) return res
    // A 503 is what the SDK keeps the login for, and retries.
    return new Response(null, { status: 503 })
  }
}
