import { useMemo, useState } from 'react'
import RefImage from './RefImage'
import useDialogFocus, { useEscapeToClose } from '../hooks/useDialogFocus'
import usePhotoSetVectors from '../hooks/usePhotoSetVectors'
import { BLANK_BOARD, addPhotosToBoard } from '../data/boards'
import {
  PATTERN_THRESHOLDS,
  MIN_PATTERN_CANDIDATES,
  patternCandidates,
  suggestPhotoGroups,
} from '../data/photoPatterns'
import { randomId } from '../data/randomId'

const POOL_ID = '__favourite_photos__'

const LEVELS = [
  { id: 'broader', label: 'Broader' },
  { id: 'default', label: 'Default' },
  { id: 'tighter', label: 'Tighter' },
]

const button =
  'min-h-11 min-w-11 rounded-xs border border-ink-border px-3 text-sm text-cream hover:border-cream-muted focus-visible:outline-2 focus-visible:outline-cream disabled:opacity-40 disabled:cursor-not-allowed'

function GroupCard({ group, onKeep }) {
  const [name, setName] = useState('')
  const [unticked, setUnticked] = useState(() => new Set())
  const ticked = group.photos.filter((rec) => !unticked.has(rec.id))
  const canKeep = name.trim() !== '' && ticked.length > 0

  function toggle(id) {
    setUnticked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function keep() {
    if (!canKeep) return
    const { photos } = addPhotosToBoard({ ...BLANK_BOARD }, ticked.map((rec) => rec.image))
    onKeep({ ...BLANK_BOARD, id: randomId(), name: name.trim(), photos }, group.key)
  }

  return (
    <li className="border border-ink-border rounded-xs bg-ink-card p-3 space-y-3 animate-slide-up">
      <p className="text-xs font-mono text-cream-muted tracking-widest uppercase">
        {ticked.length} of {group.photos.length} photos
      </p>
      <ul className="flex flex-wrap gap-2">
        {group.photos.map((rec, i) => {
          const on = !unticked.has(rec.id)
          return (
            <li key={rec.id}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Photo ${i + 1}`}
                onClick={() => toggle(rec.id)}
                className={`block w-16 h-16 min-h-11 min-w-11 rounded-xs overflow-hidden border bg-ink-muted focus-visible:outline-2 focus-visible:outline-cream ${on ? 'border-cream' : 'border-ink-border opacity-40'}`}
              >
                <RefImage src={rec.image} className="w-full h-full object-cover" />
              </button>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          aria-label="Name this pattern"
          placeholder="Name this pattern"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-h-11 flex-1 min-w-0 basis-40 rounded-xs border border-ink-border bg-ink-muted px-3 text-sm text-cream placeholder-cream-muted/60 outline-hidden focus-visible:ring-2 focus-visible:ring-cream"
        />
        <button type="button" onClick={keep} disabled={!canKeep} className={`${button} text-accent`}>
          Keep as board
        </button>
      </div>
    </li>
  )
}

// Full-screen "Find patterns" (#299): groups look-alike favourites that sit on
// no board and in no idea, so each group can be kept as a Board. Opening only
// reads the stored index; the model runs after a tap on Compare.
export default function FindPatterns({ favourites, boards, ideas, artists, onKeep, onClose }) {
  const [level, setLevel] = useState('default')
  const [kept, setKept] = useState(() => new Set())
  const focusRef = useDialogFocus(true)
  const escapeRef = useEscapeToClose(onClose)

  const candidates = useMemo(
    () => patternCandidates(favourites, boards, ideas),
    [favourites, boards, ideas],
  )
  const refs = useMemo(() => candidates.map((rec) => rec.image), [candidates])
  const { getVec, missing, unreadable, progress, error, match, stop } = usePhotoSetVectors(artists, refs, POOL_ID, { requireArtistIndex: false })

  const result = useMemo(
    () => (getVec ? suggestPhotoGroups(candidates, getVec, { threshold: PATTERN_THRESHOLDS[level] }) : null),
    [candidates, getVec, level],
  )
  const groups = result ? result.groups.filter((g) => !kept.has(g.key)) : []

  function keep(board, key) {
    onKeep(board)
    setKept((prev) => new Set(prev).add(key))
  }

  // Too few to group at all: say so up front, no model needed.
  const fewCandidates = candidates.length < MIN_PATTERN_CANDIDATES
  const showCompare = !fewCandidates && getVec && missing > 0 && !progress
  const showTooFew = fewCandidates || (result?.tooFew && missing === 0 && !progress)

  return (
    <div
      ref={(node) => { focusRef.current = node; escapeRef.current = node }}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Find patterns"
      className="fixed inset-0 top-[var(--nav-top)] z-50 bg-ink-black flex flex-col animate-fade-in overflow-y-auto outline-hidden focus-visible:ring-2 focus-visible:ring-cream"
    >
      <div className="px-5 pt-safe-top pt-6 pb-2 border-b border-ink-border sticky top-0 bg-ink-black z-10">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <button type="button" onClick={onClose} className="min-h-11 text-cream-muted hover:text-cream text-sm tracking-widest uppercase">
            ← Back
          </button>
          <h2 className="font-display text-cream text-2xl">Find patterns</h2>
        </div>
        <div role="radiogroup" aria-label="Group size" className="flex flex-wrap items-center gap-2 pt-2">
          {LEVELS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={level === id}
              onClick={() => setLevel(id)}
              className={`min-h-11 min-w-11 px-3 rounded-xs border text-sm focus-visible:outline-2 focus-visible:outline-cream ${level === id ? 'border-cream text-cream bg-ink-muted' : 'border-ink-border text-cream-muted hover:text-cream'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 px-5 py-6 max-w-2xl mx-auto w-full space-y-4">
        {progress && (
          <div role="status" className="flex flex-wrap items-center gap-3">
            <p className="text-cream-muted text-sm font-body">
              Comparing photos: {progress.done} of {progress.total}
            </p>
            <button type="button" onClick={stop} className={button}>Stop</button>
          </div>
        )}

        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-accent text-sm font-body">{error}</p>
            <button type="button" onClick={match} className={button}>Try again</button>
          </div>
        )}

        {unreadable > 0 && !progress && (
          <p className="text-cream-muted/80 text-xs font-mono">
            {unreadable} photo{unreadable !== 1 ? 's' : ''} could not be read.
          </p>
        )}

        {showCompare && (
          <div className="space-y-2">
            <p className="text-cream-muted text-sm font-body">
              {missing} of your favourites {missing !== 1 ? 'have' : 'has'} not been compared yet. This runs on your device.
            </p>
            <button type="button" onClick={match} className={button}>Compare your favourites</button>
          </div>
        )}

        {!fewCandidates && !getVec && !progress && (
          <p role="status" className="text-cream-muted/80 text-sm font-body">Loading…</p>
        )}

        {showTooFew && (
          <p className="text-cream-muted text-sm font-body">
            Patterns need at least {MIN_PATTERN_CANDIDATES} favourites that aren&apos;t on a board or in an idea yet.
          </p>
        )}

        {result && !result.tooFew && groups.length === 0 && (
          <p className="text-cream-muted text-sm font-body">
            No groups of look-alikes at this setting. Try Broader.
          </p>
        )}

        {groups.length > 0 && (
          <ul className="space-y-4">
            {groups.map((group) => (
              <GroupCard key={group.key} group={group} onKeep={keep} />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
