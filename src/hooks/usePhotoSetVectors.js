import { useEffect, useMemo, useRef, useState } from 'react'
import { vectorLookup } from '../data/embeddings'
import { refIdentity } from '../data/imageRef'
import { loadVectors, buildStyleIndex } from '../data/styleIndex'

// The style index for a set of photos beside the artists' (#290, #292, #299): an Idea's reference
// photos (Plan, Brief), a Board's photos, or the favourites (Find patterns). Vectors are read on
// mount and never embedded on mount, so opening Plan, Brief or Boards cannot start the model
// download. Photos sit in the same index under their stored ref's identity (the blob key, which
// is stable), not their display url.
//
// `refs` must be memoised by the caller: a new array each render re-keys the effects.
//
// `getVec` is null until the index has been read, and stays null when no artist
// photo is indexed (unless `requireArtistIndex` is false): callers then rank by tags alone.
// `missing` counts photos of the set not yet indexed; `match()` embeds just those, on a tap.
// `unreadable` counts the ones a tap tried and could not read (offline, or the photo is gone),
// so the UI can say so.
//
// Unmounting aborts a running match() for every caller. Vectors already stored are kept, so a
// later tap resumes where it stopped.
const indexListeners = new Set()

function notifyIndexListeners() {
  for (const listener of indexListeners) listener()
}

function compareIds(a, b) {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

// `requireArtistIndex` (default true) keeps Plan and Brief ranking by tags until an
// artist photo is indexed. Find patterns compares favourites with each other and
// passes false, so `getVec` is ready as soon as the index has been read.
export default function usePhotoSetVectors(artists, refs, poolId, { requireArtistIndex = true } = {}) {
  const source = useMemo(() => [...artists, { id: poolId, images: refs }], [artists, refs, poolId])
  const sourceKey = useMemo(() => {
    const ids = new Set()
    for (const artist of artists) {
      for (const image of artist.images || []) {
        const id = refIdentity(image)
        if (id) ids.add(id)
      }
    }
    for (const image of refs) {
      const id = refIdentity(image)
      if (id) ids.add(id)
    }
    return [...ids].sort(compareIds).join('\n')
  }, [artists, refs])
  const latestSourceRef = useRef(source)
  const aliveRef = useRef(true)
  const loadEpochRef = useRef(0)
  const [vectors, setVectors] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const abortRef = useRef(null)
  const [tried, setTried] = useState(() => new Set())

  useEffect(() => {
    latestSourceRef.current = source
  }, [source])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!sourceKey) return undefined
    const refresh = () => {
      const epoch = ++loadEpochRef.current
      loadVectors(latestSourceRef.current)
        .then((v) => {
          if (aliveRef.current && loadEpochRef.current === epoch) setVectors(v)
        })
        .catch(() => {
          if (aliveRef.current && loadEpochRef.current === epoch) setVectors(new Map())
        })
    }
    refresh()
    indexListeners.add(refresh)
    return () => {
      indexListeners.delete(refresh)
    }
  }, [sourceKey])

  // Checked against the artists' own photos: an Idea may reuse an artist's photo.
  const artistIndexed = vectors
    ? artists.some((artist) => (artist.images || []).some((image) => vectors.has(refIdentity(image))))
    : false
  const getVec = useMemo(() => (vectors && (artistIndexed || !requireArtistIndex) ? vectorLookup(vectors) : null), [vectors, artistIndexed, requireArtistIndex])
  const unindexed = getVec ? refs.filter((image) => !getVec(image)) : []
  const unreadable = unindexed.filter((image) => tried.has(refIdentity(image))).length

  async function match() {
    const targets = unindexed
    if (aliveRef.current) {
      setError('')
      setProgress({ done: 0, total: targets.length })
    }
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await buildStyleIndex([{ id: poolId, images: targets }], {
        signal: controller.signal,
        onProgress: (p) => {
          if (aliveRef.current) setProgress(p)
        },
      })
      notifyIndexListeners()
      // Re-read against the latest draft before clearing progress, so a draft
      // edit mid-flight isn't overwritten and newly indexed photos don't flash unreadable.
      const epoch = ++loadEpochRef.current
      const next = await loadVectors(latestSourceRef.current)
      if (aliveRef.current) {
        if (loadEpochRef.current === epoch) setVectors(next)
        // A stopped run never attempted the rest, so they are not unreadable.
        if (!controller.signal.aborted) setTried((prev) => new Set([...prev, ...targets.map(refIdentity).filter(Boolean)]))
      }
    } catch (e) {
      console.error('[tattoo] photo-set index failed:', e)
      if (aliveRef.current) {
        setError('Could not compare the photos. Check your connection and try again.')
      }
    }
    if (abortRef.current === controller) abortRef.current = null
    if (aliveRef.current) setProgress(null)
  }

  // Ends a running match() after the photo in flight; what is embedded stays.
  function stop() {
    abortRef.current?.abort()
  }

  return {
    getVec,
    missing: unindexed.length,
    unreadable,
    progress,
    error: refs.length > 0 ? error : '',
    match,
    stop,
  }
}
