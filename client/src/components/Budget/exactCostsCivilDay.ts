/** A saved civil day has no time zone. Presentation never changes filter/CSV values. */
export function exactCostsCivilDay(day: string | null, locale: string, undated: string): string {
  if (day === null || day === 'undated') return undated;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const instant = new Date(day + 'T12:00:00Z');
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== day) return day;
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
      calendar: 'gregory',
    }).format(instant);
  } catch {
    return day;
  }
}
