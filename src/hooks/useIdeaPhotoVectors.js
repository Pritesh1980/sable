import { useEffect, useMemo, useState } from 'react'
import { vectorLookup } from '../data/embeddings'
import { refIdentity } from '../data/imageRef'
import { loadVectors, buildStyleIndex } from '../data/styleIndex'

// The style index for Plan (#290): the artists' photos and the Ideas' reference
// photos, read on mount and never embedded on mount, so opening Plan cannot
// start the model download. Idea photos sit in the same index under their
// stored ref's identity (the blob key, which is stable), not their display url.
//
// `getVec` is null until the index has been read, and stays null when no artist
// photo is indexed: Plan then ranks by tags alone, as it always has.
// `missing` counts Idea photos not yet indexed while artists are; `match()`
// embeds just those, on a tap. `unreadable` counts the ones a tap tried and
// could not read (offline, or the photo is gone), so Plan can say so.
const IDEAS_ID = '__idea_photos__'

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
  const [vectors, setVectors] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [tried, setTried] = useState(() => new Set())

  useEffect(() => {
    let alive = true
    loadVectors(source)
      .then((v) => alive && setVectors(v))
      .catch(() => alive && setVectors(new Map()))
    return () => {
      alive = false
    }
  }, [source])

  // Checked against the artists' own photos: an Idea may reuse an artist's photo.
  const artistIndexed = vectors
    ? artists.some((artist) => (artist.images || []).some((image) => vectors.has(refIdentity(image))))
    : false
  const getVec = useMemo(() => (vectors && artistIndexed ? vectorLookup(vectors) : null), [vectors, artistIndexed])
  const unindexed = getVec ? ideaPhotos.filter((image) => !getVec(image)) : []
  const unreadable = unindexed.filter((image) => tried.has(refIdentity(image))).length

  async function match() {
    setError('')
    setProgress({ done: 0, total: unindexed.length })
    try {
      await buildStyleIndex([{ id: IDEAS_ID, images: unindexed }], { onProgress: setProgress })
      // Re-read before clearing progress, so the prompt never flashes the
      // photos that did index as unreadable.
      setVectors(await loadVectors(source))
      setTried(new Set(unindexed.map(refIdentity)))
    } catch (e) {
      console.error('[tattoo] idea photo index failed:', e)
      setError('Could not compare the photos. Check your connection and try again.')
    }
    setProgress(null)
  }

  return { getVec, missing: unindexed.length, unreadable, progress, error, match }
}
