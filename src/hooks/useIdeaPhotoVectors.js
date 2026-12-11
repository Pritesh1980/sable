import { useEffect, useMemo, useRef, useState } from 'react'
import { vectorLookup } from '../data/embeddings'
import { refIdentity } from '../data/imageRef'
import { loadVectors, buildStyleIndex } from '../data/styleIndex'

// The style index for Plan and Brief (#290, #292): the artists' photos and the
// Ideas' reference photos, read on mount and never embedded on mount, so
// opening Plan or Brief cannot start the model download. Idea photos sit in the
// same index under their stored ref's identity (the blob key, which is stable),
// not their display url.
//
// `getVec` is null until the index has been read, and stays null when no artist
// photo is indexed: callers then rank by tags alone, as before.
// `missing` counts Idea photos not yet indexed while artists are; `match()`
// embeds just those, on a tap. `unreadable` counts the ones a tap tried and
// could not read (offline, or the photo is gone), so the UI can say so.
const IDEAS_ID = '__idea_photos__'
const indexListeners = new Set()

function notifyIndexListeners() {
  for (const listener of indexListeners) listener()
}

function compareIds(a, b) {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

export default function useIdeaPhotoVectors(artists, ideas) {
  const ideaPhotos = useMemo(() => {
    const seen = new Set()
    const refs = []
    for (const idea of ideas) {
      for (const image of idea.images || []) {
        const id = refIdentity(image)
        if (id && !seen.has(id)) {
          seen.add(id)
          refs.push(image)
        }
      }
    }
    return refs
  }, [ideas])
  const source = useMemo(() => [...artists, { id: IDEAS_ID, images: ideaPhotos }], [artists, ideaPhotos])
  const sourceKey = useMemo(() => {
    const ids = new Set()
    for (const artist of artists) {
      for (const image of artist.images || []) {
        const id = refIdentity(image)
        if (id) ids.add(id)
      }
    }
    for (const image of ideaPhotos) {
      const id = refIdentity(image)
      if (id) ids.add(id)
    }
    return [...ids].sort(compareIds).join('\n')
  }, [artists, ideaPhotos])
  const latestSourceRef = useRef(source)
  const aliveRef = useRef(true)
  const loadEpochRef = useRef(0)
  const [vectors, setVectors] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [tried, setTried] = useState(() => new Set())

  useEffect(() => {
    latestSourceRef.current = source
  }, [source])

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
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
  const getVec = useMemo(() => (vectors && artistIndexed ? vectorLookup(vectors) : null), [vectors, artistIndexed])
  const unindexed = getVec ? ideaPhotos.filter((image) => !getVec(image)) : []
  const unreadable = unindexed.filter((image) => tried.has(refIdentity(image))).length

  async function match() {
    const targets = unindexed
    if (aliveRef.current) {
      setError('')
      setProgress({ done: 0, total: targets.length })
    }
    try {
      await buildStyleIndex([{ id: IDEAS_ID, images: targets }], {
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
        setTried((prev) => new Set([...prev, ...targets.map(refIdentity).filter(Boolean)]))
      }
    } catch (e) {
      console.error('[tattoo] idea photo index failed:', e)
      if (aliveRef.current) {
        setError('Could not compare the photos. Check your connection and try again.')
      }
    }
    if (aliveRef.current) setProgress(null)
  }

  return {
    getVec,
    missing: unindexed.length,
    unreadable,
    progress,
    error: ideaPhotos.length > 0 ? error : '',
    match,
  }
}
