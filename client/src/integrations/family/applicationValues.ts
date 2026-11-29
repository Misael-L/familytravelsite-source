type Body = Record<string, unknown>;
export function object(value: unknown): Body {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Body;
  return {};
}
export function text(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}
export function optionalText(value: unknown) {
  return typeof value === 'string' && value !== '' ? value : null;
}
export function number(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
export function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
