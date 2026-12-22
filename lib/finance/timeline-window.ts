import { normalizeRange, type DateRange } from '@/lib/marketing/date-range'

/** Con menos meses que estos, una gráfica mensual no dice nada: se enseña el último año. */
const MIN_MONTHS = 6
const MAX_MONTHS = 36

/**
 * Meses (YYYY-MM) de la gráfica mensual para un rango de días.
 * Rango largo: sus propios meses. Rango corto: los 12 meses que acaban en él.
 */
export function timelineWindow(range: DateRange): string[] {
  const { since, until } = normalizeRange(range)
  const index = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1
  const last = index(until)
  const span = last - index(since) + 1
  const count = span < MIN_MONTHS ? 12 : Math.min(span, MAX_MONTHS)
  return Array.from({ length: count }, (_, i) => {
    const n = last - count + 1 + i
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
  })
}
