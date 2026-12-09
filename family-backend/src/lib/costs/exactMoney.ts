/** Exact PostgreSQL bigint money. Decimal input is never rounded or coerced from a number. */
const min = -9223372036854775808n;
const max = 9223372036854775807n;
export function boundedMinor(value: unknown): bigint {
  if (typeof value !== 'string' || !/^-?(0|[1-9][0-9]*)$/.test(value) || value.length > 20)
    throw new Error('Exact minor-unit string required');
  const n = BigInt(value);
  if (n < min || n > max || n.toString() !== value) throw new Error('Canonical bigint money required');
  return n;
}
export function currencyUnit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 4)
    throw new Error('Qualified currency precision required');
  return value;
}
function scaled(value: unknown, scale: number): bigint {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 64 ||
    !/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)
  )
    throw new Error('Plain decimal money string required');
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  if (/[1-9]/.test(fraction.slice(scale))) throw new Error('Amount exceeds precision; no rounding performed');
  const result = BigInt(whole + fraction.slice(0, scale).padEnd(scale, '0')) * (negative ? -1n : 1n);
  if (result < min || result > max) throw new Error('Money exceeds bigint bounds');
  return result;
}
export function decimalToMinor(value: unknown, unit: unknown): bigint {
  return scaled(value, currencyUnit(unit));
}
export function minorToDecimal(value: unknown, unit: unknown): string {
  const n = boundedMinor(value),
    scale = currencyUnit(unit);
  const digits = (n < 0n ? -n : n).toString().padStart(scale + 1, '0');
  return (n < 0n ? '-' : '') + (scale ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits);
}
/** Recorded rate validation only; FX provenance and conversions are separate contracts. */
export function recordedRate(value: unknown): string {
  const rate = scaled(value, 8);
  if (rate <= 0n || rate >= 1000000000000000000n || typeof value !== 'string' || value.startsWith('-'))
    throw new Error('Exact positive recorded rate required');
  return value;
}
