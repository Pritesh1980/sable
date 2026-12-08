import { useCallback, useEffect, useMemo, useState } from 'react'
import { isTopmostDialog } from './useDialogFocus'

// True when the active element is a form field — keyboard nav must not steal
// keystrokes from a text input, textarea, select, or contenteditable region.
function isFormFieldFocused() {
  const el = typeof document !== 'undefined' ? document.activeElement : null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

// Groups a flat WallItems array into contiguous per-artist runs. Wall items
// are already ordered artist-by-artist (see src/data/wall.js), so a single
// linear pass is enough — no sorting or bucketing needed.
function buildArtistGroups(items) {
  const groups = []
  for (let i = 0; i < items.length; i++) {
    const { artistId } = items[i]
    const last = groups[groups.length - 1]
    if (last && last.artistId === artistId) {
      last.endIndex = i + 1
    } else {
      groups.push({ artistId, startIndex: i, endIndex: i + 1 })
    }
  }
  return groups
}

function photoKey(item) {
  if (item?.savedId) return `saved\u0000${item.savedId}`
  return item ? `${item.artistId}\u0000${item.imageIndex}` : undefined
}

function groupForIndex(groups, index) {
  return groups.find((g) => index >= g.startIndex && index < g.endIndex)
}

// Keyboard model for the full-screen wall viewer.
// ←/→ move within the current artist's images (wraps at the ends).
// ↑/↓ jump to the previous/next artist's first image (no wrap past the ends).
// G/I/Esc call the matching callback. Ignored while a form field has focus.
// Stacked overlays (#159, CLAUDE.md "Stacked overlays and Escape"): keys are
// ignored once another layer has handled them (defaultPrevented) or while a
// dialog sits above `dialogRef`, and the Escape this layer acts on is marked
// handled. Escape calls `onClose`; the viewer passes a handler that closes its
// Info & notes panel first, so one press peels one layer.
export default function useWallKeyboard({
  items,
  initialIndex = 0,
  onClose,
  onGenerate,
  onToggleInfo,
  onToggleFavourite,
  onMoreLikeThis,
  onDescribe,
  onUseInIdea,
  enabled = true,
  dialogRef,
}) {
  // The open photo is held by identity as well as by position (#159, codex
  // review). `items` is rebuilt from the artists on every render, so a photo
  // synced in on an earlier artist shifts every later photo along by one; a
  // bare position would then show, and the Wall would write into the URL, the
  // neighbour that slid into the old slot. Moves update both; a shift is
  // followed during render, so the wrong photo is never committed.
  const [pos, setPos] = useState(() => ({ index: initialIndex, key: photoKey(items[initialIndex]) }))
  if (pos.key !== undefined && photoKey(items[pos.index]) !== pos.key) {
    const found = items.findIndex((item) => photoKey(item) === pos.key)
    if (found !== -1) setPos({ index: found, key: pos.key })
  }
  const index = pos.index
  const setIndex = useCallback((next) => {
    setPos((p) => {
      const i = typeof next === 'function' ? next(p.index) : next
      return i === p.index ? p : { index: i, key: photoKey(items[i]) }
    })
  }, [items])

  const groups = useMemo(() => buildArtistGroups(items), [items])

  const moveWithinArtist = useCallback((delta) => {
    setIndex((current) => {
      const g = groupForIndex(groups, current)
      if (!g) return current
      const count = g.endIndex - g.startIndex
      const pos = current - g.startIndex
      const nextPos = (pos + delta + count) % count
      return g.startIndex + nextPos
    })
  }, [groups, setIndex])

  const jumpArtist = useCallback((delta) => {
    setIndex((current) => {
      const gi = groups.findIndex((g) => current >= g.startIndex && current < g.endIndex)
      if (gi === -1) return current
      const nextGi = gi + delta
      if (nextGi < 0 || nextGi >= groups.length) return current
      return groups[nextGi].startIndex
    })
  }, [groups, setIndex])

  useEffect(() => {
    if (!enabled) return undefined

    function handleKeyDown(e) {
      if (isFormFieldFocused()) return
      if (e.defaultPrevented) return
      if (dialogRef?.current && !isTopmostDialog(dialogRef.current)) return

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault()
          moveWithinArtist(-1)
          break
        case 'ArrowRight':
          e.preventDefault()
          moveWithinArtist(1)
          break
        case 'ArrowUp':
          e.preventDefault()
          jumpArtist(-1)
          break
        case 'ArrowDown':
          e.preventDefault()
          jumpArtist(1)
          break
        case 'g':
        case 'G':
          onGenerate?.(items[index])
          break
        case 'i':
        case 'I':
          onToggleInfo?.()
          break
        case 'f':
        case 'F':
          if (e.metaKey || e.ctrlKey || e.altKey) break
          onToggleFavourite?.(items[index])
          break
        case 'm':
        case 'M':
          if (e.metaKey || e.ctrlKey || e.altKey) break
          onMoreLikeThis?.(items[index])
          break
        case 'd':
        case 'D':
          if (e.metaKey || e.ctrlKey || e.altKey) break
          onDescribe?.(items[index])
          break
        case 'u':
        case 'U':
          if (e.metaKey || e.ctrlKey || e.altKey) break
          onUseInIdea?.(items[index])
          break
        case 'Escape':
          e.preventDefault()
          onClose?.()
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [enabled, moveWithinArtist, jumpArtist, onGenerate, onToggleInfo, onToggleFavourite, onMoreLikeThis, onDescribe, onUseInIdea, onClose, items, index, dialogRef])

  const group = groupForIndex(groups, index)
  // Photos saved without an artist (#220 K) form a run of their own at the front;
  // it is not an artist, so it does not count in "Artist N of M".
  const artistGroups = groups.filter((g) => g.artistId !== null)
  const groupIndex = group && group.artistId !== null ? artistGroups.indexOf(group) : -1

  return {
    index,
    current: items[index],
    setIndex,
    moveWithinArtist,
    jumpArtist,
    positionInArtist: group ? index - group.startIndex : 0,
    artistImageCount: group ? group.endIndex - group.startIndex : 0,
    artistOrdinal: groupIndex + 1,
    artistCount: artistGroups.length,
  }
}
