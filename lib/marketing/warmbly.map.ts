/**
 * Warmbly (API https://api.warmbly.com/v1) → tablas email_outreach_*. Traducción pura, sin red.
 * Un día de una campaña sale de GET /analytics/campaigns/:id?from=día&to=día: los correos enviados ese día
 * con todo lo que han traído (respuestas, rebotes, bajas…), y el paso 1 = personas contactadas por primera vez.
 */
import { REPLY_TYPES } from '@/lib/marketing/email-outreach.types'

type Obj = Record<string, unknown>
const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(x) && x > 0 ? Math.round(x) : 0
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
export const listOf = (json: unknown): Obj[] => {
  if (Array.isArray(json)) return json.filter((x): x is Obj => !!x && typeof x === 'object')
  const o = obj(json)
  for (const k of ['data', 'campaigns', 'items', 'results', 'mailboxes', 'accounts', 'threads', 'contacts']) if (Array.isArray(o[k])) return listOf(o[k])
  return []
}

export type WarmblyDaily = {
  fecha: string
  campaign_id: string
  campaign_name: string
  enviados: number
  contactos_nuevos: number
  respuestas: number
  positivas: number
  ahora_no: number
  negativas: number
  fuera_oficina: number
  bajas: number
  rebotes: number
  quejas: number
}

/** Resumen de los correos de un día de una campaña → fila de email_outreach_daily. */
export function dailyFromCohort(stats: unknown, fecha: string, campaign: { id: string; name: string }): WarmblyDaily {
  const s = obj(stats)
  const rb = obj(s.reply_breakdown)
  const steps = Array.isArray(s.steps) ? (s.steps as Obj[]) : []
  const first = steps.find((x) => Number(x.position) === 1) ?? steps.slice().sort((a, b) => Number(a.position) - Number(b.position))[0]
  return {
    fecha,
    campaign_id: campaign.id,
    campaign_name: str(s.name) || campaign.name,
    enviados: num(s.emails_sent),
    contactos_nuevos: first ? num(first.emails_sent) : 0,
    respuestas: num(s.replies),
    positivas: num(s.positive_replies ?? rb.positive),
    ahora_no: num(rb.neutral),
    negativas: num(rb.negative),
    fuera_oficina: num(rb.out_of_office) + num(rb.auto_reply),
    bajas: num(s.unsubscribes ?? rb.unsubscribe),
    rebotes: num(s.bounces),
    quejas: 0,
  }
}

/** Resumen de toda la campaña → filas por paso (variante A; el asunto, si se sabe). */
export function stepsFromStats(stats: unknown, campaignId: string, subjects: Record<string, string> = {}) {
  const steps = Array.isArray(obj(stats).steps) ? (obj(stats).steps as Obj[]) : []
  return steps
    .filter((x) => Number(x.position) >= 1)
    .map((x) => ({
      campaign_id: campaignId,
      paso: Math.min(50, Number(x.position)),
      variante: 'A',
      asunto: (str(x.step_id) && subjects[str(x.step_id)!]) || str(x.subject) || null,
      enviados: num(x.emails_sent),
      respuestas: num(x.replies),
      positivas: num(x.positive_replies),
      rebotes: num(x.bounces),
    }))
}

/** Buzón: health.status / health_status → sano, aviso o mal. */
export function mailboxFrom(row: unknown) {
  const r = obj(row)
  const health = obj(r.health)
  const usage = obj(r.daily_usage ?? r.sent_today)
  const email = str(r.email) || str(obj(r.email_account).email)
  if (!email) return null
  const st = (str(health.status) || str(r.health_status) || str(r.status) || '').toLowerCase()
  const errors = Array.isArray(r.errors) ? r.errors.length : 0
  const estado: 'sano' | 'aviso' | 'mal' =
    /block|quarant|revok|error|disconn|critical|unhealthy|bad|inactive/.test(st) || r.status === 'revoked'
      ? 'mal'
      : errors > 0 || /warn|watch|throttl|degrad|attention/.test(st)
        ? 'aviso'
        : 'sano'
  return { email: email.toLowerCase(), estado, enviados_hoy: num(usage.campaign_sent), limite_dia: num(usage.campaign_limit ?? r.campaign_limit) }
}

const REPLY_IDS = REPLY_TYPES.map((t) => t.id)
/** Tipo de respuesta a partir de la intención o las etiquetas de Warmbly. */
export function replyTypeFrom(intent: string | null, labels: string[] = []): (typeof REPLY_IDS)[number] {
  const t = `${intent || ''} ${labels.join(' ')}`.toLowerCase()
  if (/unsub|baja|remove me/.test(t)) return 'baja'
  if (/out.?of.?office|ooo|fuera de oficina|auto.?reply|automat|vacaciones/.test(t)) return 'fuera_oficina'
  if (/not.?interest|no interesa|negativ|reject/.test(t)) return 'negativa'
  if (/positiv|interes|meeting|reuni|schedul|demo|llamada/.test(t)) return 'positiva'
  if (/not.?now|later|ahora no|neutral|más adelante|mas adelante/.test(t)) return 'ahora_no'
  return 'otra'
}

/** Hilo de la bandeja de Warmbly de una campaña → respuesta (solo si quien escribe es el contacto, no nuestros buzones). */
export function replyFromThread(row: unknown, ourMailboxes: Set<string>, awaitingReplyIds: Set<string>) {
  const r = obj(row)
  const id = str(r.thread_id) || str(r.id)
  const campaignId = str(r.campaign_id)
  const date = str(r.internal_date) || str(r.date)
  if (!id || !campaignId || !date) return null
  const addrs = (Array.isArray(r.from_addr) ? (r.from_addr as unknown[]) : [r.from_addr ?? r.from])
    .map((a) => (typeof a === 'string' ? a : str(obj(a).address) || str(obj(a).email) || ''))
    .map((a) => (a.match(/<([^>]+)>/)?.[1] ?? a).trim().toLowerCase())
    .filter(Boolean)
  const to = (Array.isArray(r.to_addr) ? (r.to_addr as unknown[]) : [])
    .map((a) => (typeof a === 'string' ? a : str(obj(a).address) || str(obj(a).email) || ''))
    .map((a) => (a.match(/<([^>]+)>/)?.[1] ?? a).trim().toLowerCase())
    .filter(Boolean)
  // El contacto: quien no es uno de nuestros buzones (en «de» o en «para»)
  const contact = [...addrs, ...to].find((a) => !ourMailboxes.has(a))
  if (!contact || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) return null
  const messageCount = Number(r.message_count) || 1
  const weLast = awaitingReplyIds.has(id)
  // Un hilo con un solo mensaje nuestro es un envío sin respuesta: no cuenta
  if (messageCount <= 1 && !addrs.some((a) => !ourMailboxes.has(a))) return null
  const labels = (Array.isArray(r.labels) ? (r.labels as unknown[]) : []).map((l) => str(obj(l).title) || str(l) || '').filter(Boolean)
  const iso = new Date(date).toISOString()
  return {
    id,
    email: contact,
    campaign_id: campaignId,
    tipo: replyTypeFrom(str(r.intent) || str(r.ai_intent), labels),
    recibida_at: iso,
    contestada_at: weLast ? iso : null,
    nombre: null,
    empresa: null,
  }
}
