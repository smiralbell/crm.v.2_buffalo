import { getPool } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { logEmailActivity } from '@/lib/crm/activities'
import { sendFallbackMail } from '@/lib/alerts/lead-fallback'
import { notify } from '@/lib/notifications/notify'
import { opsLink } from '@/lib/ops-alerts'
import {
  estadoTrasRespuestaPositiva,
  formatPositiveReplyMail,
  type SavedReply,
  type WarmblyPositiveReply,
  type WebhookCallLog,
  type WebhookResultado,
} from '@/lib/marketing/warmbly-webhook'

/*
 * Base de datos del webhook de respuestas positivas de Warmbly.
 *   - warmbly_webhook_calls: una fila por llamada recibida (también las rechazadas). Tabla NUEVA.
 *     Mismo SQL en prisma/CREATE_WARMBLY_WEBHOOK_CALLS.sql. Idempotente.
 *   - El lead: contacts + leads (sin duplicar por email) e historial en crm_activities.
 */

/** Origen del lead. normalizeChannel() lo lleva al canal «email» (Marketing → Email outreach). */
export const WARMBLY_LEAD_ORIGIN = 'email_warmbly'

const SQL_CREATE = `
CREATE TABLE IF NOT EXISTS warmbly_webhook_calls (
  id            BIGSERIAL PRIMARY KEY,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_id      TEXT,
  event         TEXT,
  resultado     TEXT NOT NULL,
  http_status   INTEGER NOT NULL,
  detalle       TEXT,
  contact_email TEXT,
  intent        TEXT,
  lead_id       INTEGER,
  ip            TEXT,
  user_agent    TEXT
);
CREATE INDEX IF NOT EXISTS idx_warmbly_webhook_calls_event ON warmbly_webhook_calls (event_id);
CREATE INDEX IF NOT EXISTS idx_warmbly_webhook_calls_received ON warmbly_webhook_calls (received_at DESC);`

let ensured: Promise<void> | null = null
export function ensureWarmblyWebhookTable(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(SQL_CREATE)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

/** El evento ya se procesó (guardado o descartado a propósito). Los errores sí se reintentan. */
export async function warmblyEventAlreadyProcessed(eventId: string): Promise<boolean> {
  await ensureWarmblyWebhookTable()
  const { rows } = await getPool().query(
    `SELECT 1 FROM warmbly_webhook_calls WHERE event_id = $1 AND resultado IN ('ok', 'ignorado') LIMIT 1`,
    [eventId]
  )
  return rows.length > 0
}

export async function logWarmblyWebhookCall(row: WebhookCallLog): Promise<void> {
  await ensureWarmblyWebhookTable()
  await getPool().query(
    `INSERT INTO warmbly_webhook_calls (event_id, event, resultado, http_status, detalle, contact_email, intent, lead_id, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [row.event_id, row.event, row.resultado, row.http_status, row.detalle, row.contact_email, row.intent, row.lead_id, row.ip, row.user_agent]
  )
}

export interface WarmblyWebhookCall {
  id: string
  received_at: string
  event_id: string | null
  event: string | null
  resultado: WebhookResultado
  http_status: number
  detalle: string | null
  contact_email: string | null
  intent: string | null
  lead_id: number | null
}

/** Últimas llamadas recibidas (para Marketing → Email outreach). */
export async function listWarmblyWebhookCalls(limit = 20): Promise<WarmblyWebhookCall[]> {
  const { rows: ok } = await getPool().query<{ ok: boolean }>(`SELECT to_regclass('public.warmbly_webhook_calls') IS NOT NULL AS ok`)
  if (!ok[0]?.ok) return []
  const { rows } = await getPool().query<WarmblyWebhookCall>(
    `SELECT id::text AS id, received_at::text AS received_at, event_id, event, resultado, http_status, detalle, contact_email, intent, lead_id
       FROM warmbly_webhook_calls ORDER BY received_at DESC, id DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 100)]
  )
  return rows
}

// ——— Lead ———

function contactName(r: WarmblyPositiveReply): string {
  const full = [r.first_name, r.last_name].filter(Boolean).join(' ').trim()
  return r.contact_name || full || r.contact_email
}

async function findContactByEmail(email: string) {
  return prisma.contact.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, orderBy: { id: 'asc' } })
}

/**
 * Crea o actualiza el contacto y el lead por email (en minúsculas, sin duplicar) y apunta la
 * respuesta en el historial. Lanza si algo falla: el webhook responde 500 y Warmbly reintenta.
 */
export async function saveWarmblyPositiveReply(reply: WarmblyPositiveReply): Promise<SavedReply> {
  const email = reply.contact_email.trim().toLowerCase()

  let contact = await findContactByEmail(email)
  if (!contact) {
    try {
      contact = await prisma.contact.create({
        data: { nombre: contactName(reply), email, empresa: reply.company || undefined },
      })
    } catch (e) {
      // Otra llamada lo ha creado a la vez (email único): se reutiliza
      contact = await findContactByEmail(email)
      if (!contact) throw e
    }
  } else {
    const updates: { nombre?: string; empresa?: string } = {}
    const name = contactName(reply)
    if ((!contact.nombre || contact.nombre === contact.email) && name !== email) updates.nombre = name
    if (!contact.empresa && reply.company) updates.empresa = reply.company
    if (Object.keys(updates).length) contact = await prisma.contact.update({ where: { id: contact.id }, data: updates })
  }

  const now = new Date()
  let lead = await prisma.lead.findUnique({ where: { contact_id: contact.id } })
  let leadCreated = false
  const estadoAntes = lead?.estado ?? null
  if (!lead) {
    try {
      lead = await prisma.lead.create({
        data: { contact_id: contact.id, estado: 'caliente', origen_principal: WARMBLY_LEAD_ORIGIN, ultima_interaccion: now },
      })
      leadCreated = true
    } catch (e) {
      lead = await prisma.lead.findUnique({ where: { contact_id: contact.id } })
      if (!lead) throw e
    }
  }
  const estadoDespues = leadCreated ? 'caliente' : estadoTrasRespuestaPositiva(lead.estado)
  if (!leadCreated) {
    lead = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        ultima_interaccion: now,
        ...(estadoDespues !== lead.estado ? { estado: estadoDespues } : {}),
        // El origen es el primer contacto: solo se rellena si no lo tenía
        ...(!lead.origen_principal ? { origen_principal: WARMBLY_LEAD_ORIGIN } : {}),
      },
    })
  }

  const cambio = !leadCreated && estadoDespues !== estadoAntes ? ` · estado ${estadoAntes || 'sin estado'} → ${estadoDespues}` : ''
  await logEmailActivity({
    contactId: contact.id,
    leadId: lead.id,
    // Idempotente: el mismo evento no se apunta dos veces aunque Warmbly lo reintente
    messageId: `warmbly:${reply.event_id || reply.thread_id || `${email}:${reply.received_at.toISOString()}`}`,
    title: `Respuesta positiva a cold email · ${reply.subject || '(sin asunto)'}${cambio}`.slice(0, 300),
    body: reply.snippet,
    sentAt: reply.received_at,
    createdBy: 'warmbly',
    meta: {
      source: 'warmbly',
      direction: 'in',
      intent: 'positive',
      subject: reply.subject,
      from: email,
      campaign_id: reply.campaign_id,
      thread_id: reply.thread_id,
      warmbly_contact_id: reply.contact_id,
      warmbly_event_id: reply.event_id,
      confidence: reply.confidence,
      lead_created: leadCreated,
      estado_antes: estadoAntes,
      estado_despues: estadoDespues,
    },
  })

  return { contactId: contact.id, leadId: lead.id, leadCreated, estadoAntes, estadoDespues }
}

// ——— Aviso ———

/** Correo al equipo (mismo buzón que los avisos urgentes de leads) y aviso de lead a los socios. Nunca escribe al prospecto. */
export async function notifyWarmblyPositiveReply(reply: WarmblyPositiveReply, saved: SavedReply): Promise<void> {
  const ficha = opsLink(`/leads/${saved.leadId}`)
  const mail = formatPositiveReplyMail(reply, saved, ficha)
  await sendFallbackMail(mail)
  await notify({
    event: 'lead_nuevo',
    subject: mail.subject,
    text: mail.text,
    telegramHtml: mail.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    url: `/leads/${saved.leadId}`,
    data: { origen: 'email' },
    dedupeKey: reply.event_id ? `warmbly:${reply.event_id}` : undefined,
  })
}
