import { MapPin, Ticket, Store } from 'lucide-react'
import { reachOptions } from '../data/reach'

// One compact form for reach (#293), used on Plan rows and in Compare: one item
// per way, icon first, soonest first, studio last, at most three. An item wraps
// rather than truncates: in a phone-width Compare column, cutting the line cut
// exactly the dates and miles you came to read.

const ICONS = { guestSpot: MapPin, convention: Ticket, studio: Store }
const SPOKEN = { guestSpot: 'Guest spot', convention: 'Convention', studio: 'Studio' }

// Miles are approximate and from Milton Keynes: "~55 mi" on screen, the full
// phrase for a screen reader. A show in Milton Keynes itself reads "local".
// Miles are kept whole, so a line never ends on a dangling "·" (agy review);
// dates may wrap, since a cross-year range is wider than a 320px column (codex).
function Miles({ miles }) {
  if (miles == null) return null
  if (miles === 0) return <> <span className="whitespace-nowrap">· <span aria-hidden="true">local</span><span className="sr-only">in Milton Keynes</span></span></>
  return <> <span className="whitespace-nowrap">· <span aria-hidden="true">~{miles} mi</span><span className="sr-only">about {miles} miles from Milton Keynes</span></span></>
}

function OptionText({ option }) {
  if (option.kind === 'studio') return option.city
  const where = option.kind === 'guestSpot' ? option.city : option.name
  return (
    <>
      {where} · {option.dates}
      {option.unconfirmed && ' (unconfirmed)'}
    </>
  )
}

// `inline` renders spans, for a place that only takes phrasing content (inside
// a Plan row's link); otherwise a labelled list.
export default function ArtistReach({ reach, className = '', inline = false, id }) {
  const options = reachOptions(reach)
  if (options.length === 0) return null
  const List = inline ? 'span' : 'ul'
  const Item = inline ? 'span' : 'li'
  return (
    <List
      id={id}
      aria-label={inline ? undefined : 'Ways to get tattooed'}
      className={`${inline ? 'block ' : ''}font-mono text-[0.6875rem] space-y-1 ${className}`}
    >
      {options.map((option) => {
        const Icon = ICONS[option.kind]
        const dated = option.kind !== 'studio'
        return (
          <Item
            key={option.kind}
            data-reach={option.kind}
            className="flex items-start gap-1 min-w-0 leading-snug text-cream-muted"
          >
            {/* Accent on the icon only: accent text this small is under 4.5:1,
                and muted text keeps reach quieter than why the artist fits (agy). */}
            <Icon size={12} aria-hidden="true" className={`shrink-0 mt-px ${dated ? 'text-accent' : ''}`} />
            <span className="min-w-0 break-words">
              <span className="sr-only">{SPOKEN[option.kind]}: </span>
              <OptionText option={option} />
              <Miles miles={option.distanceMiles} />
            </span>
          </Item>
        )
      })}
    </List>
  )
}
