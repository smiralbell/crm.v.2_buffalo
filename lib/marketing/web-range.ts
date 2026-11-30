import { query } from '@/lib/db'
import { daysInRange, normalizeRange, type DateRange } from '@/lib/marketing/date-range'
import { isWebFormSubmissionsTableAvailable } from '@/lib/marketing/web-form-submissions'
import { isCalBookingsReady } from '@/lib/marketing/cal-bookings'

/**
 * Lo que entra por la web en unas fechas: formularios (de la web principal, academy o creative) y reservas de Cal.com.
 * Las reservas no dicen desde qué web vienen: cuentan en «Toda la web» y en la principal.
 */
export type WebRangeData = {
  range: { since: string; until: string }
  form_available: boolean
  cal_available: boolean
  forms: number
  forms_pending: number
  cal: number
  cal_upcoming: number
  cal_counts_for_site: boolean
  forms_by_site: { site: string; n: number }[]
  daily: { date: string; form: number; cal: number }[]
}

const madridDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })

export async function getWebRange(rangeIn: DateRange, host: string | null): Promise<WebRangeData> {
  const range = normalizeRange(rangeIn)
  const [ys, ms, ds] = range.since.split('-').map(Number)
  const [yu, mu, du] = range.until.split('-').map(Number)
  const start = new Date(ys, ms - 1, ds)
  const end = new Date(yu, mu - 1, du + 1)
  const [formOk, calOk] = await Promise.all([isWebFormSubmissionsTableAvailable().catch(() => false), isCalBookingsReady().catch(() => false)])

  const forms = formOk
    ? (
        await query<{ site: string | null; estado: string; created_at: Date }>(
          `SELECT LOWER(COALESCE(payload->>'site', '')) AS site, estado, created_at FROM web_form_submissions WHERE created_at >= $1 AND created_at < $2`,
          [start, end]
        )
      ).rows
    : []
  const norm = (s: string | null) => (s || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')
  const isMain = (s: string) => s === '' || s === 'buffaloia.com'
  const formsSite = host ? forms.filter((f) => (host === 'buffaloia.com' ? isMain(norm(f.site)) : norm(f.site) === host.replace(/^www\./, ''))) : forms

  // Reservas: solo cuentan en «Toda la web» y en la principal (Cal.com no dice de qué web vienen)
  const calCounts = !host || host.replace(/^www\./, '') === 'buffaloia.com'
  const cal =
    calOk && calCounts
      ? (
          await query<{ booked_at: Date }>(
            `SELECT booked_at FROM cal_bookings WHERE booked_at >= $1 AND booked_at < $2 AND status NOT IN ('cancelled','rejected')`,
            [start, end]
          )
        ).rows
      : []
  const upcoming =
    calOk && calCounts
      ? Number((await query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM cal_bookings WHERE start_time > NOW() AND status IN ('accepted','pending')`)).rows[0]?.n || 0)
      : 0

  const daily = new Map(daysInRange(range).map((d) => [d, { date: d, form: 0, cal: 0 }]))
  for (const f of formsSite) {
    const p = daily.get(madridDay(new Date(f.created_at)))
    if (p) p.form += 1
  }
  for (const c of cal) {
    const p = daily.get(madridDay(new Date(c.booked_at)))
    if (p) p.cal += 1
  }
  const bySite = new Map<string, number>()
  for (const f of forms) {
    const s = norm(f.site) || 'buffaloia.com'
    bySite.set(s, (bySite.get(s) ?? 0) + 1)
  }

  return {
    range,
    form_available: formOk,
    cal_available: calOk,
    forms: formsSite.length,
    forms_pending: formsSite.filter((f) => f.estado === 'pendiente').length,
    cal: cal.length,
    cal_upcoming: upcoming,
    cal_counts_for_site: calCounts,
    forms_by_site: Array.from(bySite.entries())
      .map(([site, n]) => ({ site, n }))
      .sort((a, b) => b.n - a.n),
    daily: Array.from(daily.values()),
  }
}
