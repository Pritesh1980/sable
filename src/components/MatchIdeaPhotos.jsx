// Shown only when the artists are in the style index but some Ideas' photos
// are not. Comparing them is a tap, because the first run downloads the model.
export default function MatchIdeaPhotos({ missing, unreadable, progress, error, match, className = 'mt-6' }) {
  if (!missing && !progress && !error) return null
  const photos = missing === 1 ? '1 idea photo' : `${missing} idea photos`
  let text = ''
  if (progress) text = `Comparing idea photos… ${progress.done}/${progress.total}`
  else if (unreadable) text = `${unreadable === missing ? photos : `${unreadable} of ${photos}`} couldn't be read. They may need a connection.`
  else if (missing) text = `Compare ${photos} with your artists' work, so look counts as well as styles. Runs on this phone; the first time downloads the style model.`
  return (
    <div className={`${className} border-y border-ink-border py-3`.trim()}>
      {text && (
        <div className="flex items-center justify-between gap-3">
          <p role={progress ? 'status' : undefined} className="font-body text-sm text-cream-muted leading-snug min-w-0">{text}</p>
          {!progress && (
            <button
              type="button"
              onClick={match}
              className="shrink-0 min-h-11 px-3 border border-ink-border hover:border-accent rounded-xs font-body text-sm text-cream transition-colors focus-visible:outline-2 focus-visible:outline-accent"
            >
              {unreadable ? 'Try again' : 'Compare'}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className={`font-body text-sm text-accent ${text ? 'mt-2' : ''}`}>{error}</p>}
    </div>
  )
}
