import { useState } from 'react'

// Shown only when the artists are in the style index but some Ideas' photos
// are not. Comparing them is a tap, because the first run downloads the model.
export default function MatchIdeaPhotos({ missing, unreadable, progress, error, match, className = 'mt-6' }) {
  const [prevBusy, setPrevBusy] = useState(false)
  const [completed, setCompleted] = useState(false)
  const busy = Boolean(progress)

  if (busy !== prevBusy) {
    setPrevBusy(busy)
    if (!busy && !missing && !error) setCompleted(true)
    else if (busy) setCompleted(false)
  } else if (completed && (missing || error)) {
    setCompleted(false)
  }

  const showStrip = Boolean(missing || busy || error)
  if (!showStrip && !completed) return null

  const photos = missing === 1 ? '1 idea photo' : `${missing} idea photos`
  const pronoun = unreadable === 1 ? 'It' : 'They'
  let text = ''
  if (busy) text = `Comparing idea photos… ${progress.done}/${progress.total}`
  else if (unreadable) text = `${unreadable === missing ? photos : `${unreadable} of ${photos}`} couldn't be read. ${pronoun} may need a connection.`
  else if (missing) text = `Compare ${photos} with your artists' work, so look counts as well as styles. Runs on this phone; the first time downloads the style model.`

  const buttonLabel = busy ? 'Comparing…' : (unreadable ? 'Try again' : 'Compare')
  const statusText = showStrip ? text : 'Photos compared — artist matches updated.'

  return (
    <div className={showStrip ? `${className} border-y border-ink-border py-3`.trim() : undefined}>
      {statusText && (
        <div className={showStrip ? 'flex flex-col items-start gap-3 min-[400px]:flex-row min-[400px]:items-center min-[400px]:justify-between' : undefined}>
          <p
            role="status"
            className={showStrip ? 'font-body text-sm text-cream-muted leading-snug min-w-0' : 'sr-only'}
          >
            {statusText}
          </p>
          {showStrip && (busy || missing > 0) && (
            <button
              type="button"
              aria-disabled={busy || undefined}
              onClick={() => { if (!busy) match() }}
              className="shrink-0 min-h-11 px-3 border border-ink-border hover:border-accent rounded-xs font-body text-sm text-cream transition-colors aria-disabled:opacity-60 aria-disabled:cursor-default focus-visible:outline-2 focus-visible:outline-accent"
            >
              {buttonLabel}
            </button>
          )}
        </div>
      )}
      {showStrip && error && <p role="alert" className={`font-body text-sm text-accent-hover ${text ? 'mt-2' : ''}`}>{error}</p>}
    </div>
  )
}
