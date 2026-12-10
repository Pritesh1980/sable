// Reach (#293): how you can get tattooed by a saved artist, and when. Three
// ways, each from data the app already holds:
//   guestSpot   the soonest nearby guest spot (nearbySoon: same radius and
//               horizon as Plan's "Nearby soon", so the two never disagree)
//   convention  the soonest upcoming convention edition they're attending
//   studio      their home studio's city and distance
// Distances are approximate driving miles from Milton Keynes. Nothing is
// guessed: a TBC studio, an unknown city or a finished show gives null.
//
// Attendance is the merged list from mergeConventionOverrides (the user's own
// toggles over the shipped data), the one artist detail and the idea editor
// read. A pasted line-up match is NOT attendance on its own: line-ups are
// someone else's list matched by name and stay on one device, and each matched
// row already has an "Attending?" toggle that writes the same overrides.
import { DEFAULT_STUDIOS } from './artists'
import { isPastEdition } from './conventions'
import { nearbySoon, formatSpotDates, todayIso, NEARBY_DAYS, NEARBY_RADIUS_MILES } from './guestSpots'

function studioReach(artist) {
  const studio = artist?.studio ? DEFAULT_STUDIOS.find((s) => s.id === artist.studio) : null
  if (!studio || !studio.confirmed || !studio.city) return null
  return {
    id: studio.id,
    name: studio.name,
    city: studio.city,
    distanceMiles: Number.isFinite(studio.distanceMiles) ? studio.distanceMiles : null,
  }
}

function guestSpotReach(artist, { today, days, radiusMiles }) {
  const [first] = nearbySoon([artist], { today, days, radiusMiles })
  if (!first) return null
  const { spot, distanceMiles } = first
  return {
    id: spot.id,
    city: spot.city,
    studio: spot.studio || '',
    startDate: spot.startDate,
    endDate: spot.endDate,
    dates: formatSpotDates(spot),
    distanceMiles,
  }
}

// An edition's sort key. Without a known day it sorts after every real day of
// its month ('YYYY-MM-99'), or of its year when even the month is unknown, so
// a dated show is never pushed behind a TBC one it may well precede.
function editionSortKey(edition) {
  if (edition.startDate) return edition.startDate
  if (edition.endMonth) return `${edition.endMonth}-99`
  return `${edition.year}-99`
}

function conventionReach(artist, conventions, now) {
  const options = []
  for (const show of conventions || []) {
    for (const edition of show.editions || []) {
      if (!(edition.attendingArtistIds || []).includes(artist?.id)) continue
      if (isPastEdition(edition, now)) continue
      options.push({
        id: show.id,
        year: edition.year,
        name: show.name,
        dates: edition.dates,
        startDate: edition.startDate ?? null,
        sortKey: editionSortKey(edition),
        unconfirmed: Boolean(edition.unconfirmed),
        distanceMiles: Number.isFinite(show.distanceMiles) ? show.distanceMiles : null,
      })
    }
  }
  options.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || (a.distanceMiles ?? Infinity) - (b.distanceMiles ?? Infinity))
  return options[0] || null
}

// `conventions` is mergeConventionOverrides(...) output. `now` decides which
// editions are over; `today` (ISO) which guest spots are.
export function artistReach(artist, {
  conventions = [],
  now = new Date(),
  today = todayIso(now),
  days = NEARBY_DAYS,
  radiusMiles = NEARBY_RADIUS_MILES,
} = {}) {
  return {
    guestSpot: guestSpotReach(artist, { today, days, radiusMiles }),
    convention: conventionReach(artist, conventions, now),
    studio: studioReach(artist),
  }
}

// The ways as one list for display: dated ones soonest first, then the studio
// (always there, so it never outranks a date).
export function reachOptions(reach) {
  const dated = []
  if (reach?.guestSpot) dated.push({ kind: 'guestSpot', sortKey: reach.guestSpot.startDate, ...reach.guestSpot })
  if (reach?.convention) dated.push({ kind: 'convention', ...reach.convention })
  dated.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
  return reach?.studio ? [...dated, { kind: 'studio', ...reach.studio }] : dated
}
