import type { FamilyImportItem } from './types'

/** Source facts, not a timezone conversion or permission to save. */
export function importDateTime(
  value: unknown
): { value: string; date: string; time: string | null; offset: string | null } | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) value = (value as Record<string, unknown>)['@value']
  if (typeof value !== 'string') return null
  const text = value.trim()
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?)([Zz]|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.exec(
      text
    )
  if (!match) return null
  const year = Number(match[1]),
    month = Number(match[2]),
    day = Number(match[3])
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (!year || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null
  const date = `${match[1]}-${match[2]}-${match[3]}`,
    time = match[4] ?? null
  const rawOffset = match[5]
  const offset = rawOffset
    ? /^[Zz]$/.test(rawOffset)
      ? 'Z'
      : rawOffset.includes(':')
        ? rawOffset
        : `${rawOffset.slice(0, 3)}:${rawOffset.slice(3)}`
    : null
  return { value: time ? `${date}T${time}${offset ?? ''}` : date, date, time, offset }
}

function text(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : null
}

/** Keep quoted text, including a quote that still needs a currency or correction. */
export function importPrice(node: Record<string, unknown>): FamilyImportItem['price'] {
  const total = node.totalPrice
  const object = total && typeof total === 'object' && !Array.isArray(total) ? (total as Record<string, unknown>) : null
  const amount = text(object ? object.price : total)
  if (amount === null) return undefined
  return { amount, currency: text(node.priceCurrency) ?? text(object?.priceCurrency) }
}

export function importReviewWarnings(item: FamilyImportItem): string[] {
  const messages: string[] = []
  for (const [label, value] of [
    ['Start', item.startsAt],
    ['End', item.endsAt],
  ] as const) {
    const clock = importDateTime(value)
    if (clock?.time && (!clock.offset || clock.offset === '-00:00'))
      messages.push(
        `${item.sourceFileName}: ${label} time has no confirmed UTC offset; review its time zone before saving.`
      )
  }
  if (item.price) {
    if (!/^\d+(?:\.\d+)?$/.test(item.price.amount))
      messages.push(`${item.sourceFileName}: Review the quoted price format before saving.`)
    if (!item.price.currency || !/^[A-Z]{3}$/i.test(item.price.currency))
      messages.push(`${item.sourceFileName}: Choose the quoted price currency before saving.`)
  }
  return messages
}
