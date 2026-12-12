// Loads operator-approved crops for already-ranked picks, without network access.
import {
  closeSync, constants, fstatSync, openSync, readSync, realpathSync,
} from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { normalizeHandle } from './profile.js'

const MAX_IMAGE_BYTES = 64 * 1024
const MAX_MANIFEST_BYTES = 256 * 1024
const MAX_SIDE = 320
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

// Distinguish intentional, safe warnings from filesystem errors (which include paths).
class ThumbnailError extends Error {}

function requireThumbnail(condition, reason) {
  if (!condition) throw new ThumbnailError(reason)
}

function containsFile(dir, file) {
  const relative = path.relative(dir, file)
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

function readBoundedFile(file, limit, sizeWarning) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    requireThumbnail(stat.isFile(), 'not a regular file')
    requireThumbnail(stat.size <= limit, sizeWarning)
    const bytes = Buffer.alloc(limit + 1)
    let total = 0
    while (total < bytes.length) {
      const count = readSync(fd, bytes, total, bytes.length - total, null)
      if (count === 0) break
      total += count
    }
    requireThumbnail(total <= limit, sizeWarning)
    return bytes.subarray(0, total)
  } finally {
    closeSync(fd)
  }
}

function dimensions(width, height) {
  requireThumbnail(width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE,
    'image dimensions must be 1–320 px per side')
  return { width, height }
}

function readPngDimensions(bytes) {
  const bad = 'invalid or truncated PNG image'
  requireThumbnail(bytes.subarray(0, 8).equals(PNG_SIGNATURE), bad)
  let size
  let sawImageData = false
  // Each chunk has a length, four-letter type, payload and CRC.
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const end = at + length + 12
    requireThumbnail(end <= bytes.length, bad)
    if (at === 8) {
      requireThumbnail(type === 'IHDR' && length === 13, bad)
      size = dimensions(bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12))
    }
    requireThumbnail(crc32(bytes.subarray(at + 4, end - 4)) === bytes.readUInt32BE(end - 4), bad)
    if (at !== 8 && type === 'IHDR') {
      throw new ThumbnailError(bad)
    } else if (type === 'IDAT') {
      sawImageData ||= length > 0
    } else if (type === 'IEND') {
      requireThumbnail(length === 0 && sawImageData && end === bytes.length, bad)
      return size
    }
    at = end
  }
  throw new ThumbnailError(bad)
}

function readJpegDimensions(bytes) {
  const bad = 'invalid or truncated JPEG image'
  requireThumbnail(bytes[0] === 0xff && bytes[1] === 0xd8, bad)
  let size
  let inScan = false
  let sawScanData = false
  // Inside a scan, FF00 encodes an FF byte; restart markers do not end it.
  // Other markers end the scan and may introduce another scan (progressive JPEG).
  for (let at = 2; at < bytes.length;) {
    if (bytes[at++] !== 0xff) {
      requireThumbnail(inScan, bad)
      sawScanData = true
      continue
    }
    while (bytes[at] === 0xff) at += 1
    const marker = bytes[at++]
    if (inScan && marker === 0) {
      sawScanData = true
      continue
    }
    if (inScan && marker >= 0xd0 && marker <= 0xd7) continue
    inScan = false
    if (marker === 0xd9) {
      requireThumbnail(size && sawScanData && at === bytes.length, bad)
      return size
    }
    requireThumbnail(marker >= 0xc0 && marker !== 0xd8 && !(marker >= 0xd0 && marker <= 0xd7)
      && at + 2 <= bytes.length, bad)
    const length = bytes.readUInt16BE(at)
    requireThumbnail(length >= 2 && at + length <= bytes.length, bad)
    const frame = marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (frame) {
      const components = length >= 8 ? bytes[at + 7] : 0
      requireThumbnail(!size && components > 0 && length === 8 + 3 * components, bad)
      size = dimensions(bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 3))
    } else if (marker === 0xda) {
      const components = bytes[at + 2]
      requireThumbnail(size && components > 0 && length === 6 + 2 * components, bad)
      inScan = true
    }
    at += length
  }
  throw new ThumbnailError(bad)
}

function readThumbnail(dir, row, ordinal) {
  requireThumbnail(row && typeof row === 'object' && !Array.isArray(row), 'invalid manifest row')
  const get = (key) => typeof row[key] === 'string' ? row[key].trim() : ''
  const file = get('file')
  const credit = get('credit').replace(/\s+/g, ' ')
  requireThumbnail(file && !path.isAbsolute(file), 'a relative image file is required')
  requireThumbnail(get('permission'), 'a permission reference is required')
  const control = (char) => char.codePointAt(0) < 32 || char.codePointAt(0) === 127
  requireThumbnail(credit && credit.length <= 120 && !Array.from(row.credit).some(control),
    'credit must be 1–120 characters without control characters')
  const source = URL.parse(get('sourceUrl'))
  requireThumbnail(source?.protocol === 'https:' && !source.username && !source.password,
    'an HTTPS credit source without credentials is required')

  const extension = path.extname(file).toLowerCase()
  requireThumbnail(['.png', '.jpg', '.jpeg'].includes(extension), 'only PNG and JPEG files are accepted')
  const candidate = path.resolve(dir, file)
  requireThumbnail(containsFile(dir, candidate), 'image path is outside the manifest directory')
  const realFile = realpathSync(candidate)
  requireThumbnail(containsFile(dir, realFile), 'image path is outside the manifest directory')
  const bytes = readBoundedFile(realFile, MAX_IMAGE_BYTES, 'image exceeds 64 KiB')
  const isPng = extension === '.png'
  const size = isPng ? readPngDimensions(bytes) : readJpegDimensions(bytes)
  const cid = `sable-scout-thumb-${ordinal}`
  return {
    ...size,
    cid,
    filename: `${cid}.${isPng ? 'png' : 'jpg'}`,
    mimeType: isPng ? 'image/png' : 'image/jpeg',
    content: bytes.toString('base64'),
    credit,
    sourceUrl: source.href,
  }
}

// JSON.parse validates the document but collapses repeated property names.
// Preserve artist keys and their direct row fields, not nested metadata.
function* manifestProperties(json) {
  let depth = 0
  let stringToken
  for (const [token] of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:]/g)) {
    if (token === '{' || token === '[') depth += 1
    else if (token === '}' || token === ']') depth -= 1
    else if (token !== ':') stringToken = token
    else if (depth === 1 || depth === 2) yield { name: JSON.parse(stringToken), isField: depth === 2 }
  }
}

export function loadThumbnails(manifestPath, picks) {
  const byHandle = new Map()
  const warnings = []
  if (!manifestPath) return { byHandle, warnings }

  let dir
  let manifest
  let json
  try {
    dir = realpathSync(path.dirname(manifestPath))
    const file = path.join(dir, path.basename(manifestPath))
    json = readBoundedFile(file, MAX_MANIFEST_BYTES, 'manifest exceeds 256 KiB').toString('utf8')
    manifest = JSON.parse(json)
    requireThumbnail(manifest && typeof manifest === 'object' && !Array.isArray(manifest),
      'manifest must be a JSON object keyed by Instagram handle')
  } catch (error) {
    warnings.push(error instanceof ThumbnailError ? error.message : 'could not read a valid thumbnail manifest')
    return { byHandle, warnings }
  }

  const rows = new Map()
  const duplicates = new Set()
  const duplicateFields = new Set()
  const fields = new Set()
  let rowHandle = ''
  for (const { name, isField } of manifestProperties(json)) {
    if (isField) {
      if (rowHandle && fields.has(name)) duplicateFields.add(rowHandle)
      fields.add(name)
    } else {
      fields.clear()
      rowHandle = normalizeHandle(name)
      if (!rowHandle) continue
      if (rows.has(rowHandle)) duplicates.add(rowHandle)
      rows.set(rowHandle, manifest[name])
    }
  }

  picks.forEach(({ handle }, index) => {
    if (!rows.has(handle)) return
    try {
      requireThumbnail(!duplicates.has(handle), 'ambiguous duplicate manifest keys')
      requireThumbnail(!duplicateFields.has(handle), 'ambiguous duplicate approval fields')
      byHandle.set(handle, readThumbnail(dir, rows.get(handle), index + 1))
    } catch (error) {
      const reason = error instanceof ThumbnailError ? error.message : 'could not read the image file'
      warnings.push(`@${handle}: ${reason}`)
    }
  })
  return { byHandle, warnings }
}
