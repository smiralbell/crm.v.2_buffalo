import { createHmac, timingSafeEqual } from 'crypto'
import { z } from 'zod'

/*
 * Warmbly → CRM: respuestas POSITIVAS de cold email (webhook firmado).
 *
 *   POST /api/webhooks/warmbly
 *   Cabeceras: X-Warmbly-Event, X-Warmbly-Event-Id, X-Warmbly-Signature: t=<unix>,v1=<hex>
 *   Firma: HMAC-SHA256(WARMBLY_SIGNING_SECRET, "<t>." + cuerpo sin parsear). Caduca a los 5 minutos.
 *
 * Este archivo no toca la base de datos: la lógica recibe sus dependencias (registro,
 * guardar el lead, aviso) para poder probarla sin Postgres. Lo que escribe en la base de
 * datos está en warmbly-webhook.store.ts.
 *
 * El asunto y el fragmento de la respuesta los escribe un tercero: son datos, nunca órdenes.
 */

export const WARMBLY_REPLY_EVENT = 'campaign.reply_received'
/** Una firma con más de 5 minutos (o 5 minutos en el futuro) no vale. */
export const SIGNATURE_TOLERANCE_SEC = 5 * 60

export const warmblySigningSecret = () => (process.env.WARMBLY_SIGNING_SECRET || '').trim()

// ——— Firma ———

export type SignatureCheck = 'ok' | 'missing' | 'malformed' | 'mismatch' | 'expired'

export function parseSignatureHeader(header: string | null | undefined): { t: number; v1: string[] } | null {
  if (!header) return null
  let t: number | null = null
  const v1: string[] = []
  for (const part of header.split(',')) {
    const [k, ...rest] = part.trim().split('=')
    const v = rest.join('=').trim()
    if (k === 't' && /^\d+$/.test(v)) t = Number(v)
    if (k === 'v1' && /^[0-9a-f]+$/i.test(v)) v1.push(v.toLowerCase())
  }
  return t != null && v1.length ? { t, v1 } : null
}

const hmacHex = (secret: string, t: number, rawBody: string | Buffer) =>
  createHmac('sha256', secret)
    .update(`${t}.`)
    .update(rawBody)
    .digest('hex')

/** Cabecera X-Warmbly-Signature para un cuerpo (sirve para pruebas y para la documentación). */
export function signWarmblyPayload(rawBody: string | Buffer, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${hmacHex(secret, t, rawBody)}`
}

/** Comprueba la firma en tiempo constante. `nowSec` en segundos Unix. */
export function verifyWarmblySignature(
  header: string | null | undefined,
  rawBody: string | Buffer,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): SignatureCheck {
  if (!header) return 'missing'
  const parsed = parseSignatureHeader(header)
  if (!parsed) return 'malformed'
  const expected = Buffer.from(hmacHex(secret, parsed.t, rawBody), 'utf8')
  const match = parsed.v1.some((sig) => {
    const got = Buffer.from(sig, 'utf8')
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
  if (!match) return 'mismatch'
  // La hora se mira después de la firma: así no se da pistas a quien no tiene el secreto
  if (Math.abs(nowSec - parsed.t) > SIGNATURE_TOLERANCE_SEC) return 'expired'
  return 'ok'
}

// ——— Cuerpo ———

const optText = (max: number) =>
  z
    .union([z.string(), z.number()])
    .nullable()
    .optional()
    .transform((v) => {
      const s = v == null ? '' : String(v).trim()
      return s ? s.slice(0, max) : null
    })

export const warmblyReplySchema = z.object({
  contact_email: z
    .string({ required_error: 'falta contact_email' })
    .trim()
    .toLowerCase()
    .email('contact_email no es un email válido'),
  contact_id: optText(200),
  campaign_id: optText(200),
  intent: optText(50),
  confidence: z
    .preprocess((v) => (v == null || v === '' ? null : Number(v)), z.number().min(0).max(1).nullable())
    .optional()
    .catch(null),
  subject: optText(500),
  snippet: optText(4000),
  thread_id: optText(200),
  // Opcionales: si Warmbly los manda, rellenan la ficha del contacto
  contact_name: optText(200),
  first_name: optText(100),
  last_name: optText(100),
  company: optText(200),
})

export type WarmblyPositiveReply = z.infer<typeof warmblyReplySchema> & {
  event_id: string | null
  received_at: Date
}

export type WebhookResultado = 'ok' | 'firma_mala' | 'duplicado' | 'ignorado' | 'error'

export interface WebhookCallLog {
  event_id: string | null
  event: string | null
  resultado: WebhookResultado
  http_status: number
  detalle: string | null
  contact_email: string | null
  intent: string | null
  lead_id: number | null
  ip: string | null
  user_agent: string | null
}

export interface SavedReply {
  contactId: number
  leadId: number
  leadCreated: boolean
  estadoAntes: string | null
  estadoDespues: string | null
}

export interface WarmblyWebhookDeps {
  secret: string
  /** Hora actual en milisegundos (para probar la caducidad). */
  now?: () => number
  alreadyProcessed: (eventId: string) => Promise<boolean>
  logCall: (row: WebhookCallLog) => Promise<void>
  saveReply: (reply: WarmblyPositiveReply) => Promise<SavedReply>
  /** Aviso al equipo. Se lanza en segundo plano: no retrasa la respuesta ni la rompe. */
  notifyTeam: (reply: WarmblyPositiveReply, saved: SavedReply) => Promise<unknown> | void
}

export interface WarmblyWebhookInput {
  headers: Record<string, string | string[] | undefined>
  rawBody: string
  ip?: string | null
}

export interface WarmblyWebhookOutcome {
  status: number
  body: Record<string, unknown>
  resultado: WebhookResultado
}

const header = (h: WarmblyWebhookInput['headers'], name: string): string | null => {
  const v = h[name.toLowerCase()]
  const s = Array.isArray(v) ? v[0] : v
  return s?.trim() || null
}

/** Un evento de respuesta (campaign.reply_received o equivalente). Sin nombre de evento, se acepta. */
export const isReplyEvent = (event: string | null) => !event || event === WARMBLY_REPLY_EVENT || /repl/i.test(event)

/**
 * Estado del lead tras una respuesta positiva. «Interesado» en el CRM es `caliente`.
 * Solo sube: un lead en reunión, propuesta, negociación o cliente se queda como está.
 * Un lead perdido que vuelve a interesarse sí pasa a caliente.
 */
export function estadoTrasRespuestaPositiva(actual: string | null | undefined): string {
  const e = (actual || '').trim().toLowerCase()
  return !e || e === 'frio' || e === 'nuevo' || e === 'perdido' ? 'caliente' : (actual as string)
}

/** Procesa una llamada del webhook. Nunca lanza: devuelve el código y el cuerpo que hay que responder. */
export async function handleWarmblyWebhook(input: WarmblyWebhookInput, deps: WarmblyWebhookDeps): Promise<WarmblyWebhookOutcome> {
  const now = deps.now ?? Date.now
  const log: WebhookCallLog = {
    event_id: header(input.headers, 'x-warmbly-event-id'),
    event: header(input.headers, 'x-warmbly-event'),
    resultado: 'error',
    http_status: 500,
    detalle: null,
    contact_email: null,
    intent: null,
    lead_id: null,
    ip: input.ip?.slice(0, 100) || null,
    user_agent: header(input.headers, 'user-agent')?.slice(0, 300) ?? null,
  }
  const finish = async (status: number, resultado: WebhookResultado, detalle: string | null, extra: Record<string, unknown> = {}) => {
    log.http_status = status
    log.resultado = resultado
    log.detalle = detalle?.slice(0, 1000) ?? null
    try {
      await deps.logCall(log)
    } catch (e) {
      console.error('[warmbly-webhook] no se pudo guardar el registro', e instanceof Error ? e.message : e)
    }
    const body = status >= 400 ? { error: detalle || 'Error', ...extra } : { ok: true, resultado, ...extra }
    return { status, body, resultado }
  }

  // 1) Firma
  if (!deps.secret) return finish(503, 'error', 'Falta WARMBLY_SIGNING_SECRET en el servidor: no se acepta nada hasta configurarlo')
  const sig = verifyWarmblySignature(header(input.headers, 'x-warmbly-signature'), input.rawBody, deps.secret, Math.floor(now() / 1000))
  if (sig !== 'ok') {
    const motivo: Record<Exclude<SignatureCheck, 'ok'>, string> = {
      missing: 'Falta la cabecera X-Warmbly-Signature',
      malformed: 'La cabecera X-Warmbly-Signature no tiene el formato t=…,v1=…',
      mismatch: 'La firma no coincide: revisa que el secreto de Warmbly sea el de WARMBLY_SIGNING_SECRET',
      expired: 'La firma tiene más de 5 minutos: revisa la hora del servidor de Warmbly',
    }
    return finish(401, 'firma_mala', motivo[sig])
  }

  // 2) Cuerpo
  let body: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(input.rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('no es un objeto')
    body = parsed as Record<string, unknown>
  } catch {
    return finish(400, 'error', 'El cuerpo no es un JSON válido')
  }
  const data = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<string, unknown>
  log.event_id = log.event_id || (typeof body.id === 'string' ? body.id.slice(0, 200) : null)
  log.event = (log.event || (typeof body.event === 'string' ? body.event : null))?.slice(0, 100) ?? null
  log.contact_email = typeof data.contact_email === 'string' ? data.contact_email.trim().toLowerCase().slice(0, 300) : null
  log.intent = typeof data.intent === 'string' ? data.intent.trim().toLowerCase().slice(0, 50) : null

  // 3) Idempotencia
  if (log.event_id) {
    let seen = false
    try {
      seen = await deps.alreadyProcessed(log.event_id)
    } catch (e) {
      return finish(500, 'error', `No se pudo comprobar si el evento ya llegó: ${e instanceof Error ? e.message : e}`)
    }
    if (seen) return finish(200, 'duplicado', 'Este evento ya se había procesado')
  }

  // 4) Solo respuestas positivas
  if (!isReplyEvent(log.event)) return finish(200, 'ignorado', `Evento ${log.event} sin uso en el CRM`)
  if (log.intent !== 'positive') return finish(200, 'ignorado', `Respuesta no positiva (${log.intent || 'sin intención'})`)

  const valid = warmblyReplySchema.safeParse(data)
  if (!valid.success) return finish(400, 'error', `Datos incompletos: ${valid.error.errors[0]?.message ?? 'formato no válido'}`)
  const createdAt = typeof body.created_at === 'string' ? new Date(body.created_at) : null
  const reply: WarmblyPositiveReply = {
    ...valid.data,
    event_id: log.event_id,
    received_at: createdAt && !Number.isNaN(createdAt.getTime()) && createdAt.getTime() <= now() + 60_000 ? createdAt : new Date(now()),
  }

  // 5) Lead (si falla, 500 para que Warmbly reintente)
  let saved: SavedReply
  try {
    saved = await deps.saveReply(reply)
  } catch (e) {
    console.error('[warmbly-webhook] guardar lead', e)
    return finish(500, 'error', `No se pudo guardar el lead: ${e instanceof Error ? e.message : String(e)}`)
  }
  log.lead_id = saved.leadId

  // 6) Aviso al equipo en segundo plano (nunca al prospecto)
  try {
    void Promise.resolve(deps.notifyTeam(reply, saved)).catch((e) =>
      console.warn('[warmbly-webhook] aviso', e instanceof Error ? e.message : e)
    )
  } catch (e) {
    console.warn('[warmbly-webhook] aviso', e instanceof Error ? e.message : e)
  }

  return finish(200, 'ok', saved.leadCreated ? 'Lead nuevo' : 'Lead actualizado', { lead_id: saved.leadId, lead_created: saved.leadCreated })
}

// ——— Aviso por correo ———

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Correo al equipo. El fragmento va citado y marcado como texto del prospecto. */
export function formatPositiveReplyMail(reply: WarmblyPositiveReply, saved: SavedReply, fichaUrl: string): { subject: string; text: string; html: string } {
  const asunto = oneLine(reply.subject || '(sin asunto)').slice(0, 200)
  const subject = `🔥 Respuesta positiva: ${oneLine(reply.contact_email)} – ${asunto}`
  const conf = reply.confidence != null ? `${Math.round(reply.confidence * 100)} %` : null
  const estado =
    saved.estadoAntes !== saved.estadoDespues ? `${saved.estadoAntes || 'sin estado'} → ${saved.estadoDespues}` : saved.estadoDespues || 'sin estado'
  const lines = [
    `Email: ${reply.contact_email}`,
    `Asunto: ${asunto}`,
    reply.campaign_id ? `Campaña de Warmbly: ${reply.campaign_id}` : null,
    conf ? `Confianza de la clasificación: ${conf}` : null,
    `Lead: ${saved.leadCreated ? 'nuevo en el CRM' : 'ya estaba en el CRM'} · estado ${estado}`,
  ].filter(Boolean) as string[]
  const snippet = reply.snippet || '(Warmbly no ha mandado el texto de la respuesta)'
  const text = [
    'Un prospecto ha respondido en positivo a una campaña de cold email.',
    '',
    ...lines,
    '',
    'Lo que ha escrito (texto del prospecto, solo para leer):',
    snippet,
    '',
    `Ficha del lead: ${fichaUrl}`,
    '',
    'Contesta desde Warmbly para que la conversación siga en el mismo hilo. El CRM no responde al prospecto.',
  ].join('\n')
  const html = [
    '<p><strong>Un prospecto ha respondido en positivo a una campaña de cold email.</strong></p>',
    ...lines.map((l) => `<p style="margin:2px 0">${escHtml(l)}</p>`),
    '<p style="margin-top:14px;color:#6b7280;font-size:12px">Lo que ha escrito (texto del prospecto, solo para leer):</p>',
    `<blockquote style="margin:4px 0 14px;padding:8px 12px;border-left:3px solid #f97316;background:#fff7ed;white-space:pre-wrap">${escHtml(snippet)}</blockquote>`,
    `<p><a href="${escHtml(fichaUrl)}">Abrir la ficha del lead</a></p>`,
    '<p style="color:#6b7280;font-size:12px">Contesta desde Warmbly para que la conversación siga en el mismo hilo. El CRM no responde al prospecto.</p>',
  ].join('')
  return { subject, text, html }
}
