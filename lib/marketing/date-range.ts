/**
 * Rangos de fechas de Marketing (Paid): atajos tipo «Últimos 7 días» y rango personalizado.
 * Fechas en formato YYYY-MM-DD y en hora local, igual que el resto de Meta Ads.
 */

export type RangePreset = 'hoy' | '12m' | '7d' | '30d' | '90d' | 'mes' | 'mes_anterior' | 'mes_entero' | 'mes_siguiente' | 'prox_30d' | 'ano' | 'ano_anterior' | 'custom'

export type DateRange = { since: string; until: string }

export const RANGE_PRESETS: { id: Exclude<RangePreset, 'custom'>; label: string }[] = [
  { id: '7d', label: 'Últimos 7 días' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: '90d', label: 'Últimos 90 días' },
  { id: 'mes', label: 'Este mes' },
  { id: 'mes_anterior', label: 'Mes anterior' },
]

/** Dashboard: los mismos atajos y, además, años enteros */
export const DASHBOARD_PRESETS: { id: Exclude<RangePreset, 'custom'>; label: string }[] = [
  ...RANGE_PRESETS,
  { id: 'ano', label: 'Este año' },
  { id: 'ano_anterior', label: 'Año anterior' },
]

/** Planificación mira hacia delante: mes entero, el siguiente o los próximos 30 días */
export const PLAN_PRESETS: { id: Exclude<RangePreset, 'custom'>; label: string }[] = [
  { id: 'mes_entero', label: 'Este mes' },
  { id: 'mes_siguiente', label: 'Mes siguiente' },
  { id: 'prox_30d', label: 'Próximos 30 días' },
  { id: 'mes_anterior', label: 'Mes anterior' },
]

/** Marketing y ventas (Panel y Canales): hoy, 30 días, 3 meses, 12 meses y personalizado */
export const VENTAS_PRESETS: { id: Exclude<RangePreset, 'custom'>; label: string }[] = [
  { id: 'hoy', label: 'Hoy' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: '90d', label: 'Últimos 3 meses' },
  { id: '12m', label: 'Últimos 12 meses' },
]

export const DEFAULT_PRESET: RangePreset = '30d'

const ISO = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDay(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

export function toIsoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function shift(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return toIsoDay(new Date(y, m - 1, d + days))
}

/** Rango de un atajo. «Últimos N días» incluye hoy. */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today = new Date()): DateRange {
  const t = toIsoDay(today)
  switch (preset) {
    case 'hoy':
      return { since: t, until: t }
    case '12m':
      return { since: toIsoDay(new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1)), until: t }
    case '7d':
      return { since: shift(t, -6), until: t }
    case '30d':
      return { since: shift(t, -29), until: t }
    case '90d':
      return { since: shift(t, -89), until: t }
    case 'mes':
      return { since: toIsoDay(new Date(today.getFullYear(), today.getMonth(), 1)), until: t }
    case 'mes_entero':
      return { since: toIsoDay(new Date(today.getFullYear(), today.getMonth(), 1)), until: toIsoDay(new Date(today.getFullYear(), today.getMonth() + 1, 0)) }
    case 'mes_siguiente':
      return { since: toIsoDay(new Date(today.getFullYear(), today.getMonth() + 1, 1)), until: toIsoDay(new Date(today.getFullYear(), today.getMonth() + 2, 0)) }
    case 'prox_30d':
      return { since: t, until: shift(t, 29) }
    case 'ano':
      return { since: `${today.getFullYear()}-01-01`, until: t }
    case 'ano_anterior':
      return { since: `${today.getFullYear() - 1}-01-01`, until: `${today.getFullYear() - 1}-12-31` }
    case 'mes_anterior':
      return {
        since: toIsoDay(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        until: toIsoDay(new Date(today.getFullYear(), today.getMonth(), 0)),
      }
  }
}

/** Ordena el rango si viene al revés. */
export function normalizeRange(r: DateRange): DateRange {
  return r.since <= r.until ? r : { since: r.until, until: r.since }
}

/** Todos los días del rango (ambos incluidos). Máximo ~2 años para no colgar la gráfica. */
export function daysInRange(r: DateRange): string[] {
  const { since, until } = normalizeRange(r)
  const out: string[] = []
  let cur = since
  while (cur <= until && out.length < 800) {
    out.push(cur)
    cur = shift(cur, 1)
  }
  return out
}

/** Mes (YYYY-MM) al que pertenece el final del rango: lo usan Costes y otras piezas mensuales. */
export function periodOfRange(r: DateRange): string {
  return normalizeRange(r).until.slice(0, 7)
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** «3 nov – 2 dic 2026» */
export function rangeLabel(r: DateRange): string {
  const { since, until } = normalizeRange(r)
  const [ys, ms, ds] = since.split('-').map(Number)
  const [yu, mu, du] = until.split('-').map(Number)
  const a = `${ds} ${MONTHS[ms - 1]}${ys !== yu ? ` ${ys}` : ''}`
  const b = `${du} ${MONTHS[mu - 1]} ${yu}`
  return since === until ? b : `${a} – ${b}`
}

/** Lee el rango de la URL (?rango=30d o ?desde=…&hasta=…). */
export function rangeFromQuery(
  q: { rango?: string | string[]; desde?: string | string[]; hasta?: string | string[] },
  today = new Date()
): { preset: RangePreset; range: DateRange } {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  const rango = one(q.rango)
  const desde = one(q.desde)
  const hasta = one(q.hasta)
  if (rango === 'custom' && isIsoDay(desde) && isIsoDay(hasta)) {
    return { preset: 'custom', range: normalizeRange({ since: desde, until: hasta }) }
  }
  const preset = [...RANGE_PRESETS, ...PLAN_PRESETS, ...VENTAS_PRESETS].some((p) => p.id === rango) ? (rango as Exclude<RangePreset, 'custom'>) : (DEFAULT_PRESET as Exclude<RangePreset, 'custom'>)
  return { preset, range: presetRange(preset, today) }
}

/** Rango de ?since=YYYY-MM-DD&until=YYYY-MM-DD de una petición; null si no viene o no es válido. */
export function rangeFromParams(since: unknown, until: unknown): DateRange | null {
  return isIsoDay(since) && isIsoDay(until) ? normalizeRange({ since, until }) : null
}

/** Los mismos días justo antes (para comparar). */
export function previousRange(r: DateRange): DateRange {
  const { since, until } = normalizeRange(r)
  const len = daysInRange({ since, until }).length
  return { since: shift(since, -len), until: shift(since, -1) }
}
