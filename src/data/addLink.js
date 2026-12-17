// /gallery?add=1&handle=…&name=…&tags=… opens Quick Add prefilled, the same
// { handle, name, tags } the Wall's Consider shelf passes. Scout's digest
// emails link here (#310). A link is outside input: every field is checked
// against the allowlists screenshot intake uses, and anything else is dropped.
import { normaliseHandle } from './lineup'
import { STYLE_TAGS } from './artists'

const NAME_MAX = 80

function cleanName(raw = '') {
  let out = ''
  for (const ch of String(raw || '')) {
    const code = ch.codePointAt(0) ?? 0
    out += code < 0x20 || code === 0x7f ? ' ' : ch
  }
  return out.replace(/ {2,}/g, ' ').trim().slice(0, NAME_MAX).trim()
}

export function parseAddLink(searchParams) {
  if (!searchParams) return null
  const handle = normaliseHandle(searchParams.get('handle') || '')
  const name = cleanName(searchParams.get('name') || '')
  const tags = [...new Set(String(searchParams.get('tags') || '').split(',').map((t) => t.trim()))]
    .filter((t) => STYLE_TAGS.includes(t))
  if (!handle && !name && tags.length === 0) return null
  return { handle, name, tags }
}
