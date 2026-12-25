// Who is signed in on this device, read from storage without the network.
//
// An access token lasts an hour. After that the SDK has to refresh it, and until
// it has, it reports "no session": the same thing it reports when a login has
// been rejected. Storage tells the two apart. The SDK deletes the stored login
// when it is rejected or signed out, and keeps it when it just couldn't get
// through (#321).

// The SDK's own default, spelled out so it can be read here (client.js passes
// it back). Changing it would sign the owner out on every device.
export const loginStorageKey = (url) => `sb-${new URL(url).hostname.split('.')[0]}-auth-token`

export function storedUser(url = import.meta.env.VITE_SUPABASE_URL) {
  try {
    const login = JSON.parse(localStorage.getItem(loginStorageKey(url)))
    return login?.refresh_token && login.user?.id ? { id: login.user.id, email: login.user.email } : null
  } catch {
    return null
  }
}
