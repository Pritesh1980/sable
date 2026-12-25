import { useCallback, useEffect, useRef, useState } from 'react'
import { AuthContext } from './auth-context'
import { backend } from '../backend'
import { purgeLocalUserData } from '../backend/purge'
import { clearBlobUrls } from '../data/blobUrls'

// Persists the last-known signed-in identity across reloads (deliberately NOT
// in purge.js's PURGE_KEYS — it's the bookkeeping marker purge itself relies
// on, not signed-in user data). Without this, an in-memory ref alone can't
// detect a full-page reload/navigation (e.g. an OAuth redirect) that boots
// straight into a different account (#28 review, codex).
const LAST_USER_KEY = 'tattoo_last_user_id'

// Holds the current auth session and exposes signIn/signOut, wired to
// backend.auth. Mirrors the ThemeContext split (context · provider · hook).
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  // True from a password-reset link signing the user in until they set a new
  // password (or sign out). Set synchronously from the adapter's recovery flag.
  const [recovering, setRecovering] = useState(false)
  const transitionQueue = useRef(Promise.resolve())

  useEffect(() => {
    let mounted = true
    let baselineSet = false
    let prevUserId
    let requestedUserId
    let revision = 0

    function applyIdentity(nextSession, meta) {
      if (!mounted) return
      const nextUserId = nextSession?.user?.id || null
      // Checked on every identity, including the initial session, so the app
      // never mounts before the set-new-password screen.
      if (nextUserId && (meta?.recovery || backend.auth.recoveryPending?.())) setRecovering(true)
      else if (!nextUserId) setRecovering(false)
      const currentRevision = ++revision
      if (!baselineSet) {
        baselineSet = true
        const lastKnown = localStorage.getItem(LAST_USER_KEY)
        prevUserId = lastKnown === null ? nextUserId : lastKnown
      }
      if (requestedUserId !== nextUserId) {
        // Gate and invalidate the authoritative owner immediately, before any
        // asynchronous cleanup or publication of the next session.
        setLoading(true)
        backend.setIdentity(null)
        // A→null→A can skip the queued purge entirely. Invalidate display
        // work here as well, even when the eventual owner is unchanged.
        clearBlobUrls()
      }
      requestedUserId = nextUserId

      // Never await work in the SDK's onAuthStateChange callback. Purges run
      // serially outside it; only the latest revision may publish an identity.
      transitionQueue.current = transitionQueue.current.then(async () => {
        if (!mounted || currentRevision !== revision) return
        // Not knowing who is signed in is no reason to clear the device. The next
        // identity decides: the same owner keeps everything, anyone else doesn't.
        if (prevUserId !== nextUserId && !meta?.unknown) {
          await purgeLocalUserData()
          prevUserId = nextUserId
        }
        if (!mounted || currentRevision !== revision) return
        const allowed = !backend.capabilities.realAuth ||
          (Boolean(backend.privateOwnerId) && nextUserId === backend.privateOwnerId)
        backend.setIdentity(allowed ? nextUserId : null)
        try {
          if (nextUserId) localStorage.setItem(LAST_USER_KEY, nextUserId)
          else if (!meta?.unknown) localStorage.removeItem(LAST_USER_KEY)
        } catch { console.error('[tattoo] failed to persist last user id') }
        setSession(nextSession)
        setLoading(false)
      }).catch(() => {
        // A failed purge must not open another owner's library. No raw auth or
        // storage errors (which may contain secrets) are logged.
        console.error('[tattoo] auth transition failed')
      })
    }

    const unsub = backend.auth.onAuthStateChange(applyIdentity)
    backend.auth
      .getSession()
      .then((s) => {
        if (!mounted || revision !== 0) return
        applyIdentity(s)
      })
      .catch(() => {
        if (!mounted || revision !== 0) return
        console.error('[tattoo] getSession failed')
        applyIdentity(null, { unknown: true })
      })
    return () => {
      mounted = false
      revision += 1
      backend.setIdentity(null)
      clearBlobUrls()
      unsub?.()
    }
  }, [])

  const signIn = useCallback((creds) => backend.auth.signIn(creds), [])
  const signOut = useCallback(async () => {
    await backend.auth.signOut()
    // The event's serialized purge is the only cleanup lane. A second purge
    // here could finish late and clear the next account's newly mounted data.
    await transitionQueue.current
  }, [])

  const canResetPassword =
    typeof backend.auth.requestPasswordReset === 'function' &&
    typeof backend.auth.updatePassword === 'function'
  const requestPasswordReset = useCallback((args) => backend.auth.requestPasswordReset(args), [])
  const updatePassword = useCallback(async (args) => {
    await backend.auth.updatePassword(args)
    setRecovering(false)
  }, [])

  const value = {
    user: session?.user || null,
    session,
    loading,
    signIn,
    signOut,
    canResetPassword,
    requestPasswordReset,
    updatePassword,
    recovering,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
