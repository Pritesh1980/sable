import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Columns2, ChevronRight } from 'lucide-react'
import ArtistImage from '../components/ArtistImage'
import TagPill from '../components/TagPill'
import EmptyState from '../components/EmptyState'
import StartChecklist from '../components/StartChecklist'
import SampleArtistNotice from '../components/SampleArtistNotice'
import NearbySoon from '../components/NearbySoon'
import TasteOverTime from '../components/TasteOverTime'
import ArtistReach from '../components/ArtistReach'
import { readNearbyRadius } from '../data/nearbyRadius'
import { IDEA_STATUSES } from '../data/brief'
import { artistsForIdeaPhotos } from '../data/ideaMatch'
import useIdeaPhotoVectors from '../hooks/useIdeaPhotoVectors'
import { todayIso } from '../data/guestSpots'
import { artistReach, reachOptions } from '../data/reach'
import { finalistsLink } from '../data/finalists'

// Plan (#220, group D) answers one question: which artist for which idea. It
// replaced Pipeline, which was built around a contact workflow (researching →
// contact next → contacted) the owner does not use. Each open idea sits beside
// up to three saved artists: the ones already linked to it, then the closest
// by shared styles, with rank breaking ties. Where the Idea's reference photos
// and the artists' photos are in the style index, closeness in look counts too
// (#290), and each artist shows their photo nearest the Idea's. Each row also
// says how you can get to the artist (#293), and Side by side opens them
// side by side with the Idea's photos.

const rise = (step) => ({ animationDelay: `${step * 70}ms`, animationFillMode: 'both' })
const artistLabel = (artist) => artist.name || `@${artist.handle}`

function ArtistRow({ artist, linked, overlapTags, closestImage, closeInLook, reach }) {
  const shared = overlapTags.length
  const nameId = useId()
  const reachId = useId()
  // Straight to Guest spots only when that's the soonest way shown (codex).
  const toSpots = reachOptions(reach)[0]?.kind === 'guestSpot'
  return (
    <li>
      {/* Named by the artist alone; the reach is its description, so a
          screen reader's links list isn't every date and mile (codex). */}
      <Link
        to={`/gallery?artist=${encodeURIComponent(artist.id)}${toSpots ? '#guest-spots' : ''}`}
        aria-labelledby={nameId}
        aria-describedby={reachOptions(reach).length ? reachId : undefined}
        className="group flex items-start gap-3 min-h-14 py-2 pr-1 hover:bg-ink-muted/40 rounded-xs transition-colors"
      >
        <span className="w-10 h-12 shrink-0 overflow-hidden rounded-xs bg-ink-muted">
          <ArtistImage src={closestImage || artist.images?.[0]} label={artistLabel(artist)} className="w-full h-full object-cover" monogramClassName="text-base" />
        </span>
        <span className="min-w-0 flex-1">
          <span id={nameId} className="block font-display text-lg text-cream leading-tight truncate group-hover:text-accent transition-colors">
            {artistLabel(artist)}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 font-mono text-[0.6875rem] tracking-widest text-cream-muted mt-0.5">
            {linked && <span className="text-accent uppercase">Linked</span>}
            {shared > 0 && <span>{shared} shared {shared === 1 ? 'style' : 'styles'}</span>}
            {closeInLook && <span>Close in look</span>}
          </span>
          <ArtistReach reach={reach} inline id={reachId} className="mt-1" />
        </span>
        {artist.rank != null && <span className="font-mono text-xs text-cream-muted/70 shrink-0 mt-1">#{artist.rank}</span>}
      </Link>
    </li>
  )
}

function IdeaCard({ idea, artists, getVec, reachFor, step }) {
  const titleId = useId()
  const status = IDEA_STATUSES.find((s) => s.value === (idea.status || 'idea')) || IDEA_STATUSES[0]
  const rows = artistsForIdeaPhotos(idea, artists, getVec)
  const hasTags = idea.tags?.length > 0
  const ideaLink = `/brief?idea=${encodeURIComponent(idea.id)}`
  const hintClass = 'font-body text-sm text-cream-muted leading-relaxed'
  // Compare needs two: the rows shown here, plus any linked artist they left out.
  const savedIds = new Set(artists.map((a) => a.id))
  const finalistCount = new Set([...rows.map((r) => r.artist.id), ...(idea.linkedArtists || []).filter((id) => savedIds.has(id))]).size

  return (
    <article
      aria-labelledby={titleId}
      className="border-t border-ink-border pt-5 pb-6 animate-slide-up motion-reduce:animate-none"
      style={rise(step)}
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="font-display text-2xl text-cream leading-tight min-w-0">
          <Link to={ideaLink} className="hover:text-accent transition-colors">{idea.title || 'Untitled idea'}</Link>
        </h2>
        <span className={`font-mono text-[0.6875rem] tracking-widest uppercase shrink-0 mt-2 ${status.color}`}>{status.label}</span>
      </div>
      {hasTags && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {idea.tags.map((tag) => <TagPill key={tag} tag={tag} active small />)}
        </div>
      )}

      {rows.length > 0 && (
        <ol aria-label={`Artists for ${idea.title || 'this idea'}`} className="mt-3 divide-y divide-ink-border/60">
          {rows.map((row) => <ArtistRow key={row.artist.id} {...row} reach={reachFor(row.artist)} />)}
        </ol>
      )}
      {/* A hairline footer, not a boxed button: Plan's photo strip already has
          a bordered "Compare" that does something else (agy). */}
      {finalistCount >= 2 && (
        <Link
          to={finalistsLink(idea.id, rows.map((r) => r.artist.id))}
          aria-label={`Compare ${finalistCount} finalists for ${idea.title || 'this idea'} side by side`}
          className="group mt-1 min-h-11 flex items-center justify-between gap-3 border-t border-ink-border/60 pt-1 font-body text-sm text-cream-muted hover:text-cream transition-colors"
        >
          <span className="flex items-center gap-2">
            <Columns2 size={16} aria-hidden="true" className="text-accent" />
            Side by side · {finalistCount}
          </span>
          <ChevronRight size={16} aria-hidden="true" className="group-hover:translate-x-0.5 transition-transform" />
        </Link>
      )}
      {!hasTags && rows.length === 0 && (
        <p className={`${hintClass} mt-3`}>
          <Link to={ideaLink} className="text-accent hover:text-cream underline underline-offset-4">Add styles to this idea</Link>
          {' '}to see which artists suit it.
        </p>
      )}
      {hasTags && rows.length === 0 && (
        <p className={`${hintClass} mt-3`}>None of your artists share these styles yet.</p>
      )}
    </article>
  )
}

// Shown only when the artists are in the style index but some Ideas' photos
// are not. Comparing them is a tap, because the first run downloads the model.
function MatchIdeaPhotos({ missing, unreadable, progress, error, match }) {
  if (!missing && !progress && !error) return null
  const photos = missing === 1 ? '1 idea photo' : `${missing} idea photos`
  let text
  if (progress) text = `Comparing idea photos… ${progress.done}/${progress.total}`
  else if (unreadable) text = `${unreadable === missing ? photos : `${unreadable} of ${photos}`} couldn't be read. They may need a connection.`
  else text = `Compare ${photos} with your artists' work, so look counts as well as styles. Runs on this phone; the first time downloads the style model.`
  return (
    <div className="mt-6 flex items-center justify-between gap-3 border-y border-ink-border py-3">
      <p role={progress ? 'status' : undefined} className="font-body text-sm text-cream-muted leading-snug min-w-0">{text}</p>
      {!progress && (
        <button
          type="button"
          onClick={match}
          className="shrink-0 min-h-11 px-3 border border-ink-border hover:border-accent rounded-xs font-body text-sm text-cream transition-colors"
        >
          {unreadable ? 'Try again' : 'Compare'}
        </button>
      )}
      {error && <p role="alert" className="font-body text-sm text-accent">{error}</p>}
    </div>
  )
}

export default function Plan({ artists = [], ideas = [], setArtists = () => {}, mergedConventions = [], today = todayIso() }) {
  const [radiusMiles, setRadiusMiles] = useState(readNearbyRadius)
  const openIdeas = useMemo(() => ideas.filter((idea) => (idea.status || 'idea') !== 'done'), [ideas])
  const photos = useIdeaPhotoVectors(artists, openIdeas)

  // How to reach each artist (#293): guest spots at the same radius the
  // section below uses, conventions from the merged attendance, the studio.
  const [y, m, d] = today.split('-').map(Number)
  const now = new Date(y, m - 1, d, 12)
  const reachFor = (artist) => artistReach(artist, { conventions: mergedConventions, today, now, radiusMiles })

  return (
    <main className="min-h-screen bg-ink-black pt-safe-top">
      <div className="max-w-3xl mx-auto px-4 md:px-8 pt-10 pb-24">
        <header className="animate-slide-up motion-reduce:animate-none" style={rise(0)}>
          <h1 className="font-display text-5xl text-cream leading-none tracking-tight">Plan</h1>
          <p className="font-body text-sm text-cream-muted leading-relaxed mt-4 max-w-prose">
            Which artist for which idea. Each open idea sits beside the saved artists who suit it: the ones you linked, then the best by shared styles and look, then your rank.
          </p>
        </header>

        {artists.length === 0 ? (
          <div className="mt-8">
            <StartChecklist ideas={ideas} setArtists={setArtists} />
          </div>
        ) : (
          <>
            <SampleArtistNotice artists={artists} setArtists={setArtists} className="mt-6" />
            <MatchIdeaPhotos {...photos} />
            <div className="mt-8">
              {openIdeas.length === 0 ? (
                <EmptyState
                  definition="An idea is a tattoo you want. Write one and give it styles, and Plan puts it beside the artists who suit it."
                  to="/brief?new=1"
                  cta="Write an idea"
                />
              ) : (
                openIdeas.map((idea, i) => (
                  <IdeaCard key={idea.id} idea={idea} artists={artists} getVec={photos.getVec} reachFor={reachFor} step={i + 1} />
                ))
              )}
              {openIdeas.length > 0 && (
                <p className="font-body text-xs text-cream-muted border-t border-ink-border pt-3">
                  Miles are approximate, from Milton Keynes; local means in Milton Keynes.
                </p>
              )}
            </div>

            <section aria-labelledby="plan-nearby" className="mt-12">
              <h2 id="plan-nearby" className="font-display text-2xl text-cream leading-none border-b border-ink-border pb-2 mb-4">
                Nearby soon
              </h2>
              <NearbySoon artists={artists} today={today} radiusMiles={radiusMiles} onRadiusChange={setRadiusMiles} />
            </section>

            <section aria-labelledby="plan-taste-history" className="mt-12">
              <h2 id="plan-taste-history" className="scroll-mt-20 font-display text-2xl text-cream leading-none border-b border-ink-border pb-2 mb-4">
                Your taste over time
              </h2>
              <TasteOverTime artists={artists} today={today} />
            </section>
          </>
        )}
      </div>
    </main>
  )
}
