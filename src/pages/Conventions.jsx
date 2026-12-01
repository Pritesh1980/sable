import { useCallback, useEffect, useRef, useState } from 'react'
import { CONVENTIONS, getConventionFavicon, isPastEdition, mergeConventionOverrides, migrateEditionMap, toggleConventionAttendee, viewEdition } from '../data/conventions'
import { mergeLineupEntries, parseLineup } from '../data/lineup'
import { curatedPicksFor, isProvisionalLineup, mergeLineupSeeds } from '../data/lineupSeeds'
import { worthTheTrip } from '../data/worthTheTrip'
import { parseLineupHash } from '../data/lineupGrabber'
import { mergeWinnerEntries, winnerKey } from '../data/winners'
import { deletePhoto, newPhotoId, putPhoto, withPhotoId, withoutPhotoId } from '../data/winnerPhotos'
import { DEFAULT_STUDIOS, createArtist } from '../data/artists'
import { buildIcs, requestCalendarDownload } from '../data/calendar'
import { currentPackOwner, showPackStore } from '../data/showPackStore'
import ConventionLineup from '../components/ConventionLineup'
import ConventionWinners from '../components/ConventionWinners'
import ShowPack from '../components/ShowPack'
import ShowPackViewer from '../components/ShowPackViewer'
import Logo from '../components/Logo'
import useOverlayParam from '../hooks/useOverlayParam'

function DistanceBadge({ distanceMiles }) {
  if (distanceMiles === null || distanceMiles === undefined) {
    return <span className="text-xs font-mono text-cream-muted/40 tracking-wide">distance TBC</span>
  }
  if (distanceMiles === 0) {
    return <span className="text-xs font-mono text-accent tracking-widest uppercase">◎ In Milton Keynes</span>
  }
  return (
    <span className="text-xs font-mono text-cream-muted/70 tracking-wide whitespace-nowrap">
      {distanceMiles} mi from MK
    </span>
  )
}

function ConventionLogo({ convention, size }) {
  const favicon = getConventionFavicon(convention)
  if (!favicon) {
    return (
      <div className={`${size} shrink-0 bg-ink-muted rounded-xs flex items-center justify-center`}>
        <span className="font-display text-cream-muted/40">{convention.name[0]}</span>
      </div>
    )
  }
  return (
    <div className={`${size} shrink-0 bg-ink-muted rounded-xs overflow-hidden flex items-center justify-center`}>
      <img
        src={favicon}
        alt=""
        className="w-2/3 h-2/3 object-contain"
        onError={(e) => { e.currentTarget.style.display = 'none' }}
        loading="lazy"
      />
    </div>
  )
}

// Once the latest edition in the data is over, its dates would otherwise read
// as upcoming (#160).
function PastEditionNote({ convention }) {
  return (
    <p className="text-[0.6875rem] font-mono text-accent/80 tracking-wide mt-1">
      This edition has passed — {convention.url ? 'check the site for next year’s dates' : 'next year’s dates TBC'}.
    </p>
  )
}

// Days from a listings site rather than the show itself: worth checking
// before booking travel.
const UNCONFIRMED_DATE_NOTE = 'Dates from a listings site — not yet confirmed by the show.'

function UnconfirmedNote() {
  return (
    <p className="text-[0.6875rem] font-mono text-cream-muted/60 tracking-wide mt-1">
      {UNCONFIRMED_DATE_NOTE}
    </p>
  )
}

// What sits under the dates: a past edition you switched back to is a record;
// the current one may be over, or not yet confirmed.
function EditionNotes({ convention, past, current }) {
  if (!current) {
    return (
      <p className="text-[0.6875rem] font-mono text-cream-muted/60 tracking-wide mt-1">
        Past edition — a record of who was there.
      </p>
    )
  }
  if (past) return <PastEditionNote convention={convention} />
  if (convention.unconfirmed) return <UnconfirmedNote />
  return null
}

// Go or skip, and why (#190). Only for an edition still to come: once a show
// is over there is no trip left to decide on. With nothing to go on yet (no
// line-up, nobody marked) there is no line at all: the attendance and artist
// index rows below already say they are empty, and seven cards repeating
// "too early to say" was noise.
const TRIP_TONE = {
  go: 'text-accent',
  maybe: 'text-cream',
  skip: 'text-cream-muted/70',
  unknown: 'text-cream-muted/70',
}

function TripVerdict({ trip }) {
  if (!trip) return null
  if (trip.verdict === 'unknown' && !trip.provisional) return null
  return (
    <p className="text-xs font-mono leading-relaxed mt-2">
      <span className={`${TRIP_TONE[trip.verdict]} text-[0.625rem] tracking-widest uppercase`}>{trip.label}</span>
      <span className="text-cream-muted/80"> · {trip.reasons.join(' · ')}</span>
    </p>
  )
}

// One button per edition, oldest first, so the row reads as a timeline (#178).
// A card opens on the current edition; earlier ones keep their attendance,
// line-up and winners as history.
function EditionPicker({ convention, onPick }) {
  if (!convention.editions || convention.editions.length < 2) return null
  return (
    <div role="group" aria-label={`${convention.name} edition`} className="flex flex-wrap gap-1.5 mt-2">
      {convention.editions.map((e) => {
        const on = e.year === convention.year
        return (
          <button
            key={e.year}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(e.year)}
            className={`min-h-11 min-w-11 px-3 rounded-xs border text-[0.6875rem] font-mono tracking-widest transition-colors ${
              on
                ? 'border-accent bg-accent/10 text-accent'
                : 'border-ink-border text-cream-muted hover:border-cream-muted hover:text-cream'
            }`}
          >
            {e.year}
          </button>
        )
      })}
    </div>
  )
}

function artistLabel(a) {
  return a.name || `@${a.handle}`
}

function CalendarAction({ convention, current, past, onAddCalendar }) {
  if (!current || past || !convention.startDate || !convention.endDate) return null
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => onAddCalendar(convention)}
        className="inline-flex items-center min-h-11 px-3 text-[0.6875rem] font-mono text-accent tracking-widest uppercase border border-accent/40 rounded-xs hover:border-accent hover:text-accent-hover transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Add to calendar
      </button>
    </div>
  )
}

// Lets you record which of your saved artists are appearing at a convention.
// (Manual for now — automatic look-up is on the backlog.)
function AttendeesEditor({ artists, attendingIds, onToggle, record = false }) {
  const [expanded, setExpanded] = useState(false)
  const attending = artists.filter((a) => attendingIds.includes(a.id))
  const verb = record ? 'attended' : 'attending'

  return (
    <div className="mt-4 pt-3 border-t border-ink-border">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[0.625rem] font-mono text-cream-muted tracking-widest uppercase">
          {attending.length > 0
            ? `◎ ${attending.length} of your artists ${verb}`
            : `Your artists ${verb}`}
        </p>
        {artists.length > 0 && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="min-w-11 min-h-11 px-3 flex items-center justify-center shrink-0 text-[0.625rem] font-mono text-accent tracking-widest uppercase hover:text-accent-hover transition-colors"
          >
            {expanded ? 'Done' : 'Edit'}
          </button>
        )}
      </div>

      {!expanded && attending.length > 0 && (
        <p className="text-cream-muted/80 text-xs font-mono mt-1.5 leading-relaxed">
          {attending.map(artistLabel).join(' · ')}
        </p>
      )}

      {!expanded && attending.length === 0 && (
        <p className="text-cream-muted/40 text-xs font-mono mt-1.5">
          {artists.length > 0 ? 'None marked yet — tap Edit.' : 'Add artists first.'}
        </p>
      )}

      {expanded && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {artists.map((a) => {
            const on = attendingIds.includes(a.id)
            return (
              <button
                key={a.id}
                onClick={() => onToggle(a.id)}
                className={`text-[0.6875rem] px-2 py-1 rounded-xs border font-mono tracking-wide transition-colors ${
                  on
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-ink-border text-cream-muted hover:border-cream-muted hover:text-cream'
                }`}
              >
                {artistLabel(a)}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Offline pack (#209): for a show still to come, or any edition that already
// has a pack on this phone (so a pack for a show that has passed can still be
// opened or removed).
function PackRow({ convention, current, past, packProps }) {
  if (!packProps || (!(current && !past) && !packProps.pack)) return null
  return <ShowPack key={`pack-${convention.editionKey}`} convention={convention} {...packProps} />
}

function HeroCard({ convention, past, current, trip, onPickYear, onAddCalendar, artists, attendingIds, onToggle, lineupProps, winnerProps, packProps }) {
  return (
    <div id={`convention-${convention.id}`} className="bg-gradient-to-br from-accent/10 to-ink-card border border-accent/40 rounded-xs p-6 animate-slide-up">
      <div className="flex items-start gap-4">
        <ConventionLogo convention={convention} size="w-14 h-14" />
        <div className="flex-1 min-w-0">
          <p className="text-[0.625rem] font-mono text-accent tracking-[0.3em] uppercase mb-1">Closest to you</p>
          <h2 className="font-display text-2xl md:text-3xl text-cream leading-tight">{convention.name}</h2>
          <p className="text-cream-muted text-sm font-mono mt-1">{convention.location}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1">
            <p className="text-cream text-sm font-mono">{convention.dates}</p>
            <DistanceBadge distanceMiles={convention.distanceMiles} />
          </div>
          <EditionNotes convention={convention} past={past} current={current} />
          <EditionPicker convention={convention} onPick={onPickYear} />
          <TripVerdict trip={trip} />
        </div>
      </div>
      <p className="text-cream-muted text-sm md:text-base font-body leading-relaxed mt-4">{convention.summary}</p>
      {convention.url && (
        <a
          href={convention.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center min-h-11 text-xs font-mono text-accent tracking-widest uppercase mt-1 hover:underline"
        >
          More info →
        </a>
      )}
      <CalendarAction convention={convention} current={current} past={past} onAddCalendar={onAddCalendar} />
      <AttendeesEditor key={`att-${convention.editionKey}`} artists={artists} attendingIds={attendingIds} onToggle={onToggle} record={!current} />
      <PackRow convention={convention} current={current} past={past} packProps={packProps} />
      <ConventionLineup
        key={`lineup-${convention.editionKey}`}
        convention={convention}
        current={current}
        artists={artists}
        attendingIds={attendingIds}
        {...lineupProps}
      />
      <ConventionWinners
        key={`winners-${convention.editionKey}`}
        convention={convention}
        artists={artists}
        attendingIds={attendingIds}
        {...winnerProps}
      />
    </div>
  )
}

function ConventionCard({ convention, past, current, trip, onPickYear, onAddCalendar, artists, attendingIds, onToggle, lineupProps, winnerProps, packProps }) {
  return (
    <div
      id={`convention-${convention.id}`}
      className={`flex flex-col bg-ink-card border rounded-xs p-5 animate-slide-up ${
        convention.popular ? 'border-accent/30' : 'border-ink-border'
      }`}
    >
      <div className="flex items-start gap-3">
        <ConventionLogo convention={convention} size="w-11 h-11" />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display text-cream text-lg leading-tight">{convention.name}</h3>
            {convention.popular && (
              <span className="text-[0.5625rem] font-mono text-accent tracking-widest uppercase shrink-0 mt-1.5">★</span>
            )}
          </div>
          <p className="text-cream-muted/80 text-xs font-mono mt-0.5">{convention.location}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-3">
        <p className="text-cream-muted text-xs font-mono">{convention.dates}</p>
        <DistanceBadge distanceMiles={convention.distanceMiles} />
      </div>
      <EditionNotes convention={convention} past={past} current={current} />
      <EditionPicker convention={convention} onPick={onPickYear} />
      <TripVerdict trip={trip} />

      <p className="text-cream-muted text-sm font-body leading-relaxed mt-3 flex-1">{convention.summary}</p>

      {convention.url && (
        <a
          href={convention.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center min-h-11 text-[0.6875rem] font-mono text-cream-muted/70 tracking-widest uppercase mt-1 hover:text-accent transition-colors"
        >
          More info →
        </a>
      )}
      <CalendarAction convention={convention} current={current} past={past} onAddCalendar={onAddCalendar} />
      <AttendeesEditor key={`att-${convention.editionKey}`} artists={artists} attendingIds={attendingIds} onToggle={onToggle} record={!current} />
      <PackRow convention={convention} current={current} past={past} packProps={packProps} />
      <ConventionLineup
        key={`lineup-${convention.editionKey}`}
        convention={convention}
        current={current}
        artists={artists}
        attendingIds={attendingIds}
        {...lineupProps}
      />
      <ConventionWinners
        key={`winners-${convention.editionKey}`}
        convention={convention}
        artists={artists}
        attendingIds={attendingIds}
        {...winnerProps}
      />
    </div>
  )
}

export default function Conventions({
  artists = [],
  setArtists = () => {},
  conventionOverrides = {},
  setConventionOverrides = () => {},
  conventionLineups = {},
  setConventionLineups = () => {},
  conventionWinners = {},
  setConventionWinners = () => {},
  ideas = [],
  downloadCalendar = requestCalendarDownload,
  // Injected by tests; the app always renders against the real clock.
  now = new Date(),
  // Offline packs (#209). Injected by tests; the app uses the device store and
  // the signed-in owner.
  packStore = showPackStore,
  getPackOwner = currentPackOwner,
  readPackPhoto,
  packClock,
}) {
  // Each show as its current edition (#178). Everything below is keyed by
  // edition (`big-london@2027`), never by show id alone: attendance, line-ups
  // and winners all belong to one year of a show.
  const merged = mergeConventionOverrides(conventionOverrides, now)
  const attendanceByKey = Object.fromEntries(
    merged.flatMap((c) => c.editions.map((e) => [e.key, e.attendingArtistIds]))
  )
  // Line-ups and winners stored before #178 sit under bare show ids; read them
  // as their 2026 editions. Writes go through the same migration.
  const lineups = migrateEditionMap(conventionLineups)
  const winners = migrateEditionMap(conventionWinners)

  // Which edition each card is showing, by show id. Unset means current.
  const [years, setYears] = useState({})

  // Offline packs on this phone, by edition key, for whoever is signed in. The
  // owner is captured once: the app shell remounts for a different account.
  const [packOwner] = useState(() => getPackOwner())
  const [packState, setPackState] = useState({ loaded: false, packs: {} })
  const [packReads, setPackReads] = useState(0)
  const reloadPacks = useCallback(() => setPackReads((n) => n + 1), [])
  useEffect(() => {
    let live = true
    const read = packOwner ? packStore.listPacks(packOwner.ownerId) : Promise.resolve([])
    void read
      .then((list) => { packOwner?.assertCurrent(); return list })
      .catch(() => [])
      .then((list) => {
        if (live) setPackState({ loaded: true, packs: Object.fromEntries(list.map((p) => [p.editionKey, p])) })
      })
    return () => { live = false }
  }, [packOwner, packStore, packReads])
  const packView = useOverlayParam('pack')

  function toggle(key, artistId) {
    setConventionOverrides((prev) =>
      toggleConventionAttendee(prev, key, artistId, attendanceByKey[key] || [])
    )
  }

  // A re-import merges rather than replaces: shows add artists to the list in
  // the weeks before the doors open, and you should not lose the one you
  // already added to the gallery from an earlier paste.
  // Only the user's own imports are stored; anything the app ships with is
  // merged in at read time (see mergeLineupSeeds), so a shipped list is never
  // copied into storage just to sit there. Importing also lifts `cleared`.
  function importLineup(key, entries) {
    setConventionLineups((stored) => {
      const prev = migrateEditionMap(stored)
      return {
        ...prev,
        [key]: {
          entries: mergeLineupEntries(prev?.[key]?.entries || [], entries),
          updatedAt: new Date().toISOString(),
          cleared: false,
        },
      }
    })
  }

  // Recorded rather than deleted: for a convention the app ships a line-up for,
  // deleting the record would just bring the shipped one back, and "Clear list"
  // would do nothing.
  function clearLineup(key) {
    setConventionLineups((stored) => ({
      ...migrateEditionMap(stored),
      [key]: { entries: [], updatedAt: new Date().toISOString(), cleared: true },
    }))
  }

  // Adding from the index does both halves of the job: the artist lands in the
  // gallery to research later, and is flagged as attending this show so they
  // show up on the floor plan you actually walk round with.
  function addFromLineup(key, draft) {
    const artist = createArtist(draft, artists)
    if (!artist) return
    setArtists((prev) => [...prev, artist])
    if (!(attendanceByKey[key] || []).includes(artist.id)) {
      toggle(key, artist.id)
    }
  }

  // The grabber's hand-off: it sends the harvest back as
  // `#lineup=<convention>&data=<text>`. Untrusted input, so it goes through the
  // same strict parser a hand-paste does, and the hash is cleared either way so
  // a reload cannot re-import it.
  // Read once, at first render: parsing is pure, so it belongs here rather than
  // in an effect that would have to set state to report what it found.
  const [handoff] = useState(() => {
    const incoming = parseLineupHash(globalThis.location?.hash || '')
    if (!incoming) return null
    const known = CONVENTIONS.some((c) => c.id === incoming.conventionId)
    return { conventionId: incoming.conventionId, entries: known ? parseLineup(incoming.text) : [] }
  })
  const landed = handoff?.entries.length ? handoff : null
  // The show's page publishes the coming line-up, so a hand-off lands on the
  // current edition.
  const landedKey = landed ? merged.find((c) => c.id === landed.conventionId)?.editionKey : null
  // The effect does only the things that touch the world outside React.
  const handled = useRef(false)
  useEffect(() => {
    if (!handoff || handled.current) return
    handled.current = true
    const { pathname = '', search = '' } = globalThis.location || {}
    globalThis.history?.replaceState?.(null, '', `${pathname}${search}`)
    if (landedKey) importLineup(landedKey, landed.entries)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Results trickle out: Best of Day goes up on the Saturday, the rest after the
  // Sunday judging. So an import merges, exactly as the line-up does — and
  // mergeWinnerEntries protects the one thing a re-import can't replace, the
  // photo of the winning piece.
  function importWinners(key, entries) {
    setConventionWinners((stored) => {
      const prev = migrateEditionMap(stored)
      return {
        ...prev,
        [key]: {
          entries: mergeWinnerEntries(prev?.[key]?.entries || [], entries),
          updatedAt: new Date().toISOString(),
          cleared: false,
        },
      }
    })
  }

  function clearWinners(key) {
    setConventionWinners((stored) => ({
      ...migrateEditionMap(stored),
      [key]: { entries: [], updatedAt: new Date().toISOString(), cleared: true },
    }))
  }

  // The component knows which row it is; the page knows which show that row
  // belongs to. Keeping the write here is what stops one convention's photo
  // landing on another's board.
  //
  // The bytes go to IndexedDB first and only the id is put on the record, so the
  // synced-shaped store stays small enough to live in localStorage — a dozen
  // screenshots as data URLs would blow the origin quota (see winnerPhotos.js).
  async function addPhoto(edition, key, dataUrl) {
    const id = newPhotoId()
    await putPhoto(id, dataUrl)
    setConventionWinners((stored) => {
      const prev = migrateEditionMap(stored)
      return {
        ...prev,
        [edition]: {
          ...prev?.[edition],
          entries: (prev?.[edition]?.entries || []).map((e) =>
            winnerKey(e) === key ? withPhotoId(e, id) : e
          ),
          updatedAt: new Date().toISOString(),
        },
      }
    })
  }

  // Drop the reference first, then the bytes: a failed delete leaves an orphan
  // blob (invisible, reclaimed on clear), where the other order would leave a
  // row pointing at nothing.
  async function removePhoto(edition, key, photoId) {
    setConventionWinners((stored) => {
      const prev = migrateEditionMap(stored)
      return {
        ...prev,
        [edition]: {
          ...prev?.[edition],
          entries: (prev?.[edition]?.entries || []).map((e) =>
            winnerKey(e) === key ? withoutPhotoId(e, photoId) : e
          ),
          updatedAt: new Date().toISOString(),
        },
      }
    })
    await deletePhoto(photoId)
  }

  // Same two-part job as adding from the line-up: into the gallery to research,
  // and flagged as attending so they turn up on the floor plan.
  function addFromWinners(key, draft) {
    const artist = createArtist(draft, artists)
    if (!artist) return
    setArtists((prev) => [...prev, artist])
    if (!(attendanceByKey[key] || []).includes(artist.id)) {
      toggle(key, artist.id)
    }
  }

  function winnerPropsFor(key) {
    return {
      entries: winners?.[key]?.entries || [],
      onImport: (entries) => importWinners(key, entries),
      onClear: () => clearWinners(key),
      onAddArtist: (draft) => addFromWinners(key, draft),
      onToggleAttending: (artistId) => toggle(key, artistId),
      onAddPhoto: (winner, dataUrl) => addPhoto(key, winner, dataUrl),
      onRemovePhoto: (winner, photoId) => removePhoto(key, winner, photoId),
    }
  }

  function lineupPropsFor(key) {
    return {
      entries: mergeLineupSeeds(lineups, key),
      onImport: (entries) => importLineup(key, entries),
      onClear: () => clearLineup(key),
      onAddArtist: (draft) => addFromLineup(key, draft),
      onToggleAttending: (artistId) => toggle(key, artistId),
      defaultExpanded: landedKey === key,
    }
  }

  // Everything a card needs for the edition it is showing.
  function cardProps(c) {
    const view = viewEdition(c, years[c.id] ?? c.year)
    const past = isPastEdition(view, now)
    const lineupProps = lineupPropsFor(view.editionKey)
    return {
      convention: view,
      current: view.editionKey === c.editionKey,
      past,
      trip: past ? null : worthTheTrip({
        distanceMiles: view.distanceMiles,
        artists,
        studios: DEFAULT_STUDIOS,
        attendingIds: view.attendingArtistIds,
        entries: lineupProps.entries,
        curated: curatedPicksFor(view.editionKey),
        provisional: isProvisionalLineup(lineups, view.editionKey),
      }),
      onPickYear: (year) => setYears((prev) => ({ ...prev, [c.id]: year })),
      onAddCalendar: (edition) => {
        const handles = artists.filter((a) => edition.attendingArtistIds.includes(a.id) && a.handle)
          .map((a) => `@${a.handle}`)
        const description = [
          edition.unconfirmed ? UNCONFIRMED_DATE_NOTE : '',
          edition.url,
          handles.length ? `Seeing: ${handles.join(', ')}` : '',
        ].filter(Boolean).join('\n')
        downloadCalendar(buildIcs([{
          title: edition.name, location: edition.location,
          startDate: edition.startDate, endDate: edition.endDate, description,
        }], { idFactory: () => `sable-${edition.id}-${edition.year}` }), `sable-${edition.id}-${edition.year}.ics`)
      },
      artists,
      attendingIds: view.attendingArtistIds,
      onToggle: (artistId) => toggle(view.editionKey, artistId),
      lineupProps,
      winnerProps: winnerPropsFor(view.editionKey),
      packProps: {
        artists,
        ideas,
        entries: lineupProps.entries,
        attendingIds: view.attendingArtistIds,
        studios: DEFAULT_STUDIOS,
        pack: packState.packs[view.editionKey] || null,
        loaded: packState.loaded,
        owner: packOwner,
        store: packStore,
        readPhoto: readPackPhoto,
        clock: packClock,
        onPackChange: reloadPacks,
        onOpen: (key) => packView.open(key),
      },
    }
  }

  // Local show first as the hero, then the rest by reachability (nearest first).
  const local = merged.filter((c) => c.distanceMiles === 0)
  const rest = merged
    .filter((c) => c.distanceMiles !== 0)
    .sort((a, b) => (a.distanceMiles ?? Infinity) - (b.distanceMiles ?? Infinity))

  return (
    <div className="min-h-screen bg-ink-black px-4 md:px-8 pt-safe-top pb-24">
      <div className="max-w-5xl mx-auto">
        <div className="pt-12 pb-6">
          <Logo size={24} className="mb-2" />
          <h1 className="font-display text-3xl md:text-4xl text-cream">Convention Radar</h1>
          <p className="text-cream-muted/80 text-xs md:text-sm font-mono mt-2">
            The shows worth your time — biggest UK conventions, your local fest, distances from Milton Keynes.
            Each card shows the next edition; tap a year to look back at the last one.
          </p>
        </div>

        {landed && (
          <div
            role="status"
            className="bg-accent/10 border border-accent/40 rounded-xs px-4 py-3 mb-4 animate-slide-up"
          >
            <p className="text-cream text-sm font-mono">
              Imported {landed.entries.length} artists into{' '}
              {CONVENTIONS.find((c) => c.id === landed.conventionId)?.name}.
            </p>
            <p className="text-cream-muted/70 text-xs font-body mt-0.5">
              Search the index, or filter it to the artists already in your gallery.
            </p>
            <button
              onClick={() => {
                globalThis.document
                  ?.getElementById(`convention-${landed.conventionId}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
              className="min-h-11 flex items-center text-[0.625rem] font-mono text-accent tracking-widest uppercase hover:text-accent-hover transition-colors"
            >
              Take me to it →
            </button>
          </div>
        )}

        {local.map((c) => (
          <HeroCard key={c.id} {...cardProps(c)} />
        ))}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
          {rest.map((c) => (
            <ConventionCard key={c.id} {...cardProps(c)} />
          ))}
        </div>
      </div>
      {packView.value && (
        <ShowPackViewer
          pack={packState.packs[packView.value] || null}
          loaded={packState.loaded}
          owner={packOwner}
          store={packStore}
          clock={packClock}
          onClose={packView.close}
        />
      )}
    </div>
  )
}
