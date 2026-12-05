import type { FamilyImportItem } from './types'
import { importDateTime } from './sourceValues'

const CONFIRM_RE = /\b(?:confirmation(?:\s*(?:no\.?|num(?:ber)?|#|code))?|booking\s*(?:ref(?:erence)?|code)|(?:conf|pnr)[:\s#]+)[:\s#]*([A-Z0-9]{4,12})\b/i
// Match a complete ISO-like source value first; validation must not fall back to
// a valid date prefix when a timestamp's clock or offset is invalid.
const SOURCE_DATE = String.raw`(20\d{2}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?)(?![\dA-Za-z:+-])`
const ISO_DATE_RE = new RegExp(String.raw`\b${SOURCE_DATE}`, 'g')
const CHECK_IN_RE = new RegExp(String.raw`check[-\s]?in[^0-9]{0,24}${SOURCE_DATE}`, 'i')
const CHECK_OUT_RE = new RegExp(String.raw`check[-\s]?out[^0-9]{0,24}${SOURCE_DATE}`, 'i')

function stemTitle(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
  return base || fileName
}

function guessTitle(text: string, fileName: string): string {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  for (const line of lines.slice(0, 12)) {
    if (line.length < 3 || line.length > 80) continue
    if (/^(confirmation|itinerary|booking|reservation|dear|hello)\b/i.test(line)) continue
    if (/^https?:/i.test(line)) continue
    if (/^\d+$/.test(line)) continue
    return line
  }
  return stemTitle(fileName)
}

function guessType(text: string): FamilyImportItem['type'] {
  if (/hotel|check[-\s]?in|lodging|accommodation/i.test(text)) return 'hotel'
  if (/restaurant|dinner|table for/i.test(text)) return 'restaurant'
  if (/ticket|concert|museum|event\b/i.test(text)) return 'event'
  if (/tour|excursion/i.test(text)) return 'tour'
  return 'other'
}

export function extractFromPlainText(text: string, fileName: string): FamilyImportItem[] {
  const trimmed = text.replace(/\u0000/g, ' ').trim()
  if (trimmed.length < 8) return []

  const confirm = trimmed.match(CONFIRM_RE)?.[1] ?? null
  const checkIn = trimmed.match(CHECK_IN_RE)?.[1] ?? null
  const checkOut = trimmed.match(CHECK_OUT_RE)?.[1] ?? null
  const isoDates = [...trimmed.matchAll(ISO_DATE_RE)].map(m => m[1])
  const startCivil = checkIn ?? isoDates[0] ?? null
  const endCivil = checkOut ?? (isoDates.length > 1 ? isoDates[1] : null)
  const title = guessTitle(trimmed, fileName)
  const type = guessType(trimmed)

  return [{
    kind: 'booking',
    type,
    title,
    confirmationCode: confirm,
    startsAt: importDateTime(startCivil)?.value ?? null,
    endsAt: importDateTime(endCivil)?.value ?? null,
    location: null,
    url: null,
    venueName: type === 'hotel' || type === 'restaurant' ? title : null,
    sourceFileName: fileName,
    needsReview: true,
  }]
}
