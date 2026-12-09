import { MapPin, Ticket, Store } from 'lucide-react'
import { reachOptions } from '../data/reach'

// One compact form for reach (#293), used on Plan rows and in Compare: a short
// line per way, icon first, soonest first, studio last. Lines truncate rather
// than wrap, so three ways never turn a row into a paragraph.

const ICONS = { guestSpot: MapPin, convention: Ticket, studio: Store }
const SPOKEN = { guestSpot: 'Guest spot', convention: 'Convention', studio: 'Studio' }

// Miles are approximate and from Milton Keynes: "~55 mi" on screen, the full
// phrase for a screen reader. A show in Milton Keynes itself reads "local".
function Miles({ miles }) {
  if (miles == null) return null
  if (miles === 0) return <> · <span aria-hidden="true">local</span><span className="sr-only">in Milton Keynes</span></>
  return <> · <span aria-hidden="true">~{miles} mi</span><span className="sr-only">about {miles} miles from Milton Keynes</span></>
}

function optionText(option) {
  if (option.kind === 'guestSpot') return `${option.city} · ${option.dates}`
  if (option.kind === 'convention') return `${option.name} · ${option.dates}${option.unconfirmed ? ' (unconfirmed)' : ''}`
  return option.city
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
            className={`flex items-center gap-1 min-w-0 ${dated ? 'text-accent/90' : 'text-cream-muted'}`}
          >
            <Icon size={12} aria-hidden="true" className="shrink-0" />
            <span className="truncate">
              <span className="sr-only">{SPOKEN[option.kind]}: </span>
              {optionText(option)}
              <Miles miles={option.distanceMiles} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}
