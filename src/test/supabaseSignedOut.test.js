import { beforeEach, expect, it, vi } from 'vitest'

const sb = { auth: { onAuthStateChange: vi.fn() } }
vi.mock('../backend/supabase/client', () => ({ getSupabaseClient: () => sb }))
vi.stubEnv('VITE_SUPABASE_URL', 'https://fictional.supabase.co')
const { createSupabaseAuth } = await import('../backend/supabase/supabaseAuth')

beforeEach(() => {
  localStorage.setItem('sb-fictional-auth-token', JSON.stringify({ refresh_token: 'r', user: { id: 'owner' } }))
})

// With storage full, the SDK can sign out in memory and leave the old login on
// disk (#321 review, codex). An explicit sign-out must still get through.
it('passes on a sign-out even if an old login is still stored, but not a mere "no session"', () => {
  let emit
  sb.auth.onAuthStateChange.mockImplementation((cb) => { emit = cb; return { data: { subscription: {} } } })
  const heard = vi.fn()
  createSupabaseAuth().onAuthStateChange(heard)
  emit('INITIAL_SESSION', null)
  expect(heard).not.toHaveBeenCalled()
  emit('SIGNED_OUT', null)
  expect(heard).toHaveBeenCalledWith(null, { recovery: false })
})
