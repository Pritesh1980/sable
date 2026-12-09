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
// Dates and miles are each kept whole, so a narrow column breaks between the
// parts, never inside one or after a dangling "·" (agy review).
function Miles({ miles }) {
  if (miles == null) return null
  if (miles === 0) return <> · <span className="whitespace-nowrap"><span aria-hidden="true">local</span><span className="sr-only">in Milton Keynes</span></span></>
  return <> · <span className="whitespace-nowrap"><span aria-hidden="true">~{miles} mi</span><span className="sr-only">about {miles} miles from Milton Keynes</span></span></>
}

function OptionText({ option }) {
  if (option.kind === 'studio') return option.city
  const where = option.kind === 'guestSpot' ? option.city : option.name
  return (
    <>
      {where} · <span className="whitespace-nowrap">{option.dates}</span>
      {option.unconfirmed && ' (unconfirmed)'}
    </>
  )
}

export default function ArtistReach({ reach, className = '' }) {
  const options = reachOptions(reach)
  if (options.length === 0) return null
  return (
    <ul aria-label="Ways to get tattooed" className={`font-mono text-[0.6875rem] tracking-wide space-y-0.5 ${className}`}>
      {options.map((option) => {
        const Icon = ICONS[option.kind]
        const dated = option.kind !== 'studio'
        return (
          <li
            key={option.kind}
            data-reach={option.kind}
            className={`flex items-start gap-1 min-w-0 leading-snug ${dated ? 'text-cream' : 'text-cream-muted'}`}
          >
            {/* Accent on the icon only: accent text this small is under 4.5:1. */}
            <Icon size={12} aria-hidden="true" className={`shrink-0 mt-px ${dated ? 'text-accent' : ''}`} />
            <span className="min-w-0 break-words">
              <span className="sr-only">{SPOKEN[option.kind]}: </span>
              <OptionText option={option} />
              <Miles miles={option.distanceMiles} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}
