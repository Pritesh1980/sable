// An Idea's finalists in Compare (#293). Plan links here with the artists it
// shows, in its order, because that order can depend on photo matching worked
// out on the device (#290); Compare can't redo it, so it takes the list as
// given. Without a list (an old bookmark), it falls back to the tag matching.
import { artistsForIdea } from './planning'

export const MAX_FINALISTS = 6

export function finalistsLink(ideaId, artistIds = []) {
  const params = new URLSearchParams({ view: 'compare', idea: ideaId })
  if (artistIds.length) params.set('artists', artistIds.join(','))
  return `/gallery?${params}`
}

// → { idea, ids } or null. The ids are saved artists only, each once: the
// listed ones, then anyone linked to the Idea that the list left out.
export function finalistsFromParams(params, ideas = [], artists = []) {
  if (params.get('view') !== 'compare') return null
  const ideaId = params.get('idea')
  const idea = ideaId ? ideas.find((i) => i.id === ideaId) : null
  if (!idea) return null
  const listed = (params.get('artists') || '').split(',').filter(Boolean)
  const base = listed.length ? listed : artistsForIdea(idea, artists).map((row) => row.artist.id)
  const known = new Set(artists.map((a) => a.id))
  const ids = [...new Set([...base, ...(idea.linkedArtists || [])])].filter((id) => known.has(id))
  return { idea, ids: ids.slice(0, MAX_FINALISTS) }
}
