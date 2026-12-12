import { useMemo } from 'react'
import { refIdentity } from '../data/imageRef'
import usePhotoSetVectors from './usePhotoSetVectors'

// The style index for Plan and Brief (#290, #292): the Ideas' reference photos
// beside the artists' own. All the loading and embedding lives in
// usePhotoSetVectors; this only collects the Idea photos (deduped by identity).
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
  return usePhotoSetVectors(artists, ideaPhotos, IDEAS_ID)
}
