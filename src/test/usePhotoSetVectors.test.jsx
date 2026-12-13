import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { refIdentity } from '../data/imageRef'

const index = new Map()
vi.mock('../data/styleIndex', () => ({
  loadVectors: vi.fn(async (sources) => {
    const out = new Map()
    for (const s of sources) for (const image of s.images || []) {
      const id = refIdentity(image)
      if (id && index.has(id)) out.set(id, index.get(id))
    }
    return out
  }),
  buildStyleIndex: vi.fn(async (sources) => {
    for (const s of sources) for (const image of s.images || []) {
      const id = refIdentity(image)
      if (id) index.set(id, [1, 0, 0])
    }
  }),
}))

const { default: usePhotoSetVectors } = await import('../hooks/usePhotoSetVectors')
const { buildStyleIndex, loadVectors } = await import('../data/styleIndex')

const artists = [{ id: 'a1', images: ['/a1.jpg'] }]
const POOL = '__favourite_photos__'
const refs = [{ key: 'user/u1/f1.jpg' }, { key: 'user/u1/f2.jpg' }]

beforeEach(() => {
  index.clear()
  index.set('path:/a1.jpg', [0, 1, 0])
  vi.clearAllMocks()
})

describe('usePhotoSetVectors', () => {
  it('reads on mount and never builds', async () => {
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    expect(loadVectors).toHaveBeenCalled()
    expect(buildStyleIndex).not.toHaveBeenCalled()
  })

  it('counts refs with no vector as missing', async () => {
    index.set('key:user/u1/f1.jpg', [1, 0, 0])
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    expect(result.current.missing).toBe(1)
  })

  it('match() embeds only the missing refs under the pool id', async () => {
    index.set('key:user/u1/f1.jpg', [1, 0, 0])
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    await act(async () => { await result.current.match() })
    expect(buildStyleIndex).toHaveBeenCalledTimes(1)
    const [sources] = buildStyleIndex.mock.calls[0]
    expect(sources).toEqual([{ id: POOL, images: [refs[1]] }])
  })

  it('a rejected build sets error and keeps loaded vectors', async () => {
    buildStyleIndex.mockRejectedValueOnce(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    await act(async () => { await result.current.match() })
    expect(result.current.error).toMatch(/Could not compare/)
    expect(result.current.getVec).not.toBeNull()
    expect(result.current.getVec('/a1.jpg')).toEqual([0, 1, 0])
  })

  it('stop() ends a running match without an error and keeps what was embedded', async () => {
    buildStyleIndex.mockImplementationOnce(async (sources, { signal }) => {
      index.set('key:user/u1/f1.jpg', [1, 0, 0])
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    let running
    act(() => { running = result.current.match() })
    await waitFor(() => expect(result.current.progress).not.toBeNull())
    await act(async () => {
      result.current.stop()
      await running
    })
    expect(result.current.error).toBe('')
    expect(result.current.progress).toBeNull()
    expect(result.current.missing).toBe(1)
    expect(result.current.unreadable).toBe(0)
  })

  it('aborts a running build when unmounted', async () => {
    let seen
    buildStyleIndex.mockImplementationOnce(async (sources, { signal }) => {
      seen = signal
      await new Promise((resolve) => signal.addEventListener('abort', resolve))
    })
    const { result, unmount } = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    act(() => { result.current.match() })
    await waitFor(() => expect(seen).toBeDefined())
    unmount()
    expect(seen.aborted).toBe(true)
  })

  it('requireArtistIndex: false gives getVec once read, with no artist vector', async () => {
    index.clear()
    const { result } = renderHook(() => usePhotoSetVectors(artists, refs, POOL, { requireArtistIndex: false }))
    await waitFor(() => expect(result.current.getVec).not.toBeNull())
    expect(result.current.missing).toBe(2)
    const def = renderHook(() => usePhotoSetVectors(artists, refs, POOL))
    await act(async () => { await Promise.resolve() })
    expect(def.result.current.getVec).toBeNull()
  })
})
