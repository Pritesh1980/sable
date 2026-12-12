import { favouriteRef } from './favourites'
import { refIdentity } from './imageRef'
import { randomId } from './randomId'


export const BLANK_BOARD = {
  name: '',
  description: '',
  ideaIds: [],
  cover: '',
  photos: [],
}

export function addIdeaToBoard(board, ideaId) {
  if (board.ideaIds.includes(ideaId)) return { ...board }
  return { ...board, ideaIds: [...board.ideaIds, ideaId] }
}

export function removeIdeaFromBoard(board, ideaId) {
  return { ...board, ideaIds: board.ideaIds.filter((id) => id !== ideaId) }
}

export function moveIdeaInBoard(board, ideaId, delta) {
  const idx = board.ideaIds.indexOf(ideaId)
  if (idx < 0) return { ...board }
  const target = idx + delta
  if (target < 0 || target >= board.ideaIds.length) return { ...board }
  const next = [...board.ideaIds]
  const [item] = next.splice(idx, 1)
  next.splice(target, 0, item)
  return { ...board, ideaIds: next }
}

export function getBoardIdeas(board, ideas) {
  const byId = new Map(ideas.map((i) => [i.id, i]))
  return board.ideaIds.map((id) => byId.get(id)).filter(Boolean)
}

export function getBoardCover(board, ideas) {
  if (board.cover) return board.cover
  const boardIdeas = getBoardIdeas(board, ideas)
  for (const idea of boardIdeas) {
    if (idea.images?.length) return idea.images[0]
  }
  const first = getBoardPhotos(board)[0]
  return first ? first.image : ''
}

export function getBoardPhotos(board) {
  return Array.isArray(board?.photos) ? board.photos : []
}

export function addPhotosToBoard(board, images, now = Date.now()) {
  const photos = [...getBoardPhotos(board)]
  const seen = new Set(photos.map((p) => refIdentity(p.image)))
  for (const image of images || []) {
    const ref = favouriteRef(image)
    if (ref === null) continue
    const id = refIdentity(ref)
    if (!id || seen.has(id)) continue
    seen.add(id)
    photos.push({ id: randomId(), image: ref, addedAt: now })
  }
  return { ...board, photos }
}

export function removePhotoFromBoard(board, photoId) {
  return { ...board, photos: getBoardPhotos(board).filter((p) => p.id !== photoId) }
}

export function boardPhotoIdentities(boards = []) {
  const ids = new Set()
  for (const board of boards) {
    for (const photo of getBoardPhotos(board)) {
      const id = refIdentity(photo.image)
      if (id) ids.add(id)
    }
  }
  return ids
}
