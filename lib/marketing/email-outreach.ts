import { createHash, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { getPool } from '@/lib/db'
import { prisma } from '@/lib/prisma'
import { getFunnel } from '@/lib/marketing/sales'
import { resolveChannelSpend } from '@/lib/leads/channel-costs'
import { loadAttributionChannels } from '@/lib/marketing/attribution'
import { normalizeChannel } from '@/lib/leads/channel-normalize'
import type { ChannelKey } from '@/lib/leads/analytics.types'
import {
  REPLY_TYPES,
  buildEmailData,
  isPersonalEmail,
  type ContactRow,
  type DailyRow,
  type EmailOutreachData,
  type MailboxRow,
  type ReplyRow,
  type StepRow,
} from '@/lib/marketing/email-outreach.types'

/*
 * Email outreach con datos de Warmbly. Tablas NUEVAS, solo las rellena Warmbly por
 * /api/webhooks/warmbly (ver docs/EMAIL_OUTREACH_WARMBLY.md). Mismo SQL en
 * prisma/CREATE_EMAIL_OUTREACH.sql. Idempotente.
 */
export const SQL_CREATE_EMAIL = `
CREATE TABLE IF NOT EXISTS email_outreach_daily (
  fecha             DATE NOT NULL,
  campaign_id       TEXT NOT NULL,
  campaign_name     TEXT NOT NULL,
  nicho             TEXT,
  enviados          INTEGER NOT NULL DEFAULT 0,
  contactos_nuevos  INTEGER NOT NULL DEFAULT 0,
  respuestas        INTEGER NOT NULL DEFAULT 0,
  positivas         INTEGER NOT NULL DEFAULT 0,
  ahora_no          INTEGER NOT NULL DEFAULT 0,
  negativas         INTEGER NOT NULL DEFAULT 0,
  fuera_oficina     INTEGER NOT NULL DEFAULT 0,
  bajas             INTEGER NOT NULL DEFAULT 0,
  rebotes           INTEGER NOT NULL DEFAULT 0,
  quejas            INTEGER NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (fecha, campaign_id)
);
CREATE TABLE IF NOT EXISTS email_outreach_steps (
  campaign_id  TEXT NOT NULL,
  paso         INTEGER NOT NULL,
  variante     TEXT NOT NULL DEFAULT 'A',
  asunto       TEXT,
  enviados     INTEGER NOT NULL DEFAULT 0,
  respuestas   INTEGER NOT NULL DEFAULT 0,
  positivas    INTEGER NOT NULL DEFAULT 0,
  rebotes      INTEGER NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (campaign_id, paso, variante)
);
CREATE TABLE IF NOT EXISTS email_outreach_mailboxes (
  email              TEXT PRIMARY KEY,
  estado             TEXT NOT NULL DEFAULT 'sano',
  enviados_hoy       INTEGER NOT NULL DEFAULT 0,
  limite_dia         INTEGER NOT NULL DEFAULT 0,
  warmup_reply_rate  NUMERIC,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS email_outreach_contacts (
  email        TEXT PRIMARY KEY,
  campaign_id  TEXT NOT NULL,
  nicho        TEXT,
  personal     BOOLEAN,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_outreach_contacts_added ON email_outreach_contacts (added_at);
CREATE TABLE IF NOT EXISTS email_outreach_replies (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL,
  campaign_id    TEXT NOT NULL,
  tipo           TEXT NOT NULL,
  recibida_at    TIMESTAMPTZ NOT NULL,
  contestada_at  TIMESTAMPTZ,
  nombre         TEXT,
  empresa        TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_outreach_replies_recibida ON email_outreach_replies (recibida_at);
CREATE TABLE IF NOT EXISTS email_outreach_sync (
  id         INTEGER PRIMARY KEY DEFAULT 1,
  last_sync  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS email_outreach_goals (
  period              TEXT PRIMARY KEY,
  reuniones_objetivo  INTEGER,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`

let ensured: Promise<void> | null = null
export function ensureEmailTables(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(SQL_CREATE_EMAIL)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}
async function ready(): Promise<boolean> {
  const { rows } = await getPool().query<{ ok: boolean }>(`SELECT to_regclass('public.email_outreach_daily') IS NOT NULL AS ok`)
  return !!rows[0]?.ok
}

// ——— Entrada de datos (Warmbly) ———
const n = z.coerce.number().int().min(0).max(10_000_000).default(0)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida')
const txt = (max: number) => z.string().trim().min(1).max(max)
export const ingestInput = z.object({
  daily: z
    .array(
      z.object({
        fecha: day,
        campaign_id: txt(120),
        campaign_name: txt(300),
        nicho: z.string().trim().max(120).nullish(),
        enviados: n,
        contactos_nuevos: n,
        respuestas: n,
        positivas: n,
        ahora_no: n,
        negativas: n,
        fuera_oficina: n,
        bajas: n,
        rebotes: n,
        quejas: n,
      })
    )
    .max(5000)
    .default([]),
  steps: z
    .array(z.object({ campaign_id: txt(120), paso: z.coerce.number().int().min(1).max(50), variante: z.string().trim().max(20).default('A'), asunto: z.string().max(500).nullish(), enviados: n, respuestas: n, positivas: n, rebotes: n }))
    .max(2000)
    .default([]),
  mailboxes: z
    .array(z.object({ email: txt(320), estado: z.enum(['sano', 'aviso', 'mal']), enviados_hoy: n, limite_dia: n, warmup_reply_rate: z.coerce.number().min(0).max(100).nullish() }))
    .max(500)
    .default([]),
  contacts: z
    .array(z.object({ email: z.string().trim().toLowerCase().email().max(320), campaign_id: txt(120), nicho: z.string().trim().max(120).nullish(), personal: z.boolean().nullish(), added_at: iso.nullish() }))
    .max(20000)
    .default([]),
  replies: z
    .array(
      z.object({
        id: txt(200),
        email: z.string().trim().toLowerCase().email().max(320),
        campaign_id: txt(120),
        tipo: z.enum(REPLY_TYPES.map((t) => t.id) as [string, ...string[]]),
        recibida_at: iso,
        contestada_at: iso.nullish(),
        nombre: z.string().trim().max(200).nullish(),
        empresa: z.string().trim().max(200).nullish(),
      })
    )
    .max(5000)
    .default([]),
})
export type IngestInput = z.infer<typeof ingestInput>

/** Clave de Warmbly → CRM (cabecera Authorization: Bearer …). Sin clave configurada, cerrado. */
export function checkIngestSecret(header: string | undefined): 'ok' | 'off' | 'bad' {
  const secret = (process.env.WARMBLY_INGEST_SECRET || '').trim()
  if (secret.length < 24) return 'off'
  const got = (header || '').replace(/^Bearer\s+/i, '').trim()
  const h = (s: string) => createHash('sha256').update(s).digest()
  return got && timingSafeEqual(h(got), h(secret)) ? 'ok' : 'bad'
}

/** Guarda lo que manda Warmbly. Upsert: reenviar el mismo día o la misma respuesta no duplica. */
export async function ingest(data: IngestInput): Promise<Record<string, number>> {
  await ensureEmailTables()
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    for (const d of data.daily)
      await client.query(
        `INSERT INTO email_outreach_daily (fecha, campaign_id, campaign_name, nicho, enviados, contactos_nuevos, respuestas, positivas, ahora_no, negativas, fuera_oficina, bajas, rebotes, quejas)
         VALUES ($1::date,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (fecha, campaign_id) DO UPDATE SET campaign_name=EXCLUDED.campaign_name, nicho=EXCLUDED.nicho, enviados=EXCLUDED.enviados,
           contactos_nuevos=EXCLUDED.contactos_nuevos, respuestas=EXCLUDED.respuestas, positivas=EXCLUDED.positivas, ahora_no=EXCLUDED.ahora_no,
           negativas=EXCLUDED.negativas, fuera_oficina=EXCLUDED.fuera_oficina, bajas=EXCLUDED.bajas, rebotes=EXCLUDED.rebotes, quejas=EXCLUDED.quejas, updated_at=NOW()`,
        [d.fecha, d.campaign_id, d.campaign_name, d.nicho ?? null, d.enviados, d.contactos_nuevos, d.respuestas, d.positivas, d.ahora_no, d.negativas, d.fuera_oficina, d.bajas, d.rebotes, d.quejas]
      )
    for (const s of data.steps)
      await client.query(
        `INSERT INTO email_outreach_steps (campaign_id, paso, variante, asunto, enviados, respuestas, positivas, rebotes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (campaign_id, paso, variante) DO UPDATE SET asunto=EXCLUDED.asunto, enviados=EXCLUDED.enviados, respuestas=EXCLUDED.respuestas,
           positivas=EXCLUDED.positivas, rebotes=EXCLUDED.rebotes, updated_at=NOW()`,
        [s.campaign_id, s.paso, s.variante, s.asunto ?? null, s.enviados, s.respuestas, s.positivas, s.rebotes]
      )
    for (const m of data.mailboxes)
      await client.query(
        `INSERT INTO email_outreach_mailboxes (email, estado, enviados_hoy, limite_dia, warmup_reply_rate) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (email) DO UPDATE SET estado=EXCLUDED.estado, enviados_hoy=EXCLUDED.enviados_hoy, limite_dia=EXCLUDED.limite_dia,
           warmup_reply_rate=EXCLUDED.warmup_reply_rate, updated_at=NOW()`,
        [m.email, m.estado, m.enviados_hoy, m.limite_dia, m.warmup_reply_rate ?? null]
      )
    for (const c of data.contacts)
      await client.query(
        `INSERT INTO email_outreach_contacts (email, campaign_id, nicho, personal, added_at) VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz, NOW()))
         ON CONFLICT (email) DO UPDATE SET campaign_id=EXCLUDED.campaign_id, nicho=EXCLUDED.nicho, personal=EXCLUDED.personal`,
        [c.email, c.campaign_id, c.nicho ?? null, c.personal ?? isPersonalEmail(c.email), c.added_at ?? null]
      )
    for (const r of data.replies)
      await client.query(
        `INSERT INTO email_outreach_replies (id, email, campaign_id, tipo, recibida_at, contestada_at, nombre, empresa) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET tipo=EXCLUDED.tipo, contestada_at=COALESCE(EXCLUDED.contestada_at, email_outreach_replies.contestada_at),
           nombre=COALESCE(EXCLUDED.nombre, email_outreach_replies.nombre), empresa=COALESCE(EXCLUDED.empresa, email_outreach_replies.empresa), updated_at=NOW()`,
        [r.id, r.email, r.campaign_id, r.tipo, r.recibida_at, r.contestada_at ?? null, r.nombre ?? null, r.empresa ?? null]
      )
    await client.query(`INSERT INTO email_outreach_sync (id, last_sync) VALUES (1, NOW()) ON CONFLICT (id) DO UPDATE SET last_sync = NOW()`)
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
  return { daily: data.daily.length, steps: data.steps.length, mailboxes: data.mailboxes.length, contacts: data.contacts.length, replies: data.replies.length }
}

// ——— Lectura para la pantalla ———
const bounds = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1), y, m }
}
const prevPeriod = (p: string) => {
  const [y, m] = p.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Reuniones del canal email en el mes: reservas de Cal de alguien de una campaña (se atribuyen solas)
 * y reuniones de leads con canal email confirmado o detectado.
 */
async function emailMeetings(win: { start: Date; end: Date }, hasContacts: boolean) {
  const { start, end } = win
  const pool = getPool()
  const out = new Map<string, { lead_id: number | null; campaign_id: string | null; auto: boolean }>()
  const calOk = (await pool.query<{ ok: boolean }>(`SELECT to_regclass('public.cal_bookings') IS NOT NULL AS ok`)).rows[0]?.ok
  if (!calOk) return Array.from(out.values())
  const { rows } = await pool.query<{ uid: string; email: string; lead_id: number | null; origen: string | null; campaign_id: string | null }>(
    `SELECT b.uid, LOWER(TRIM(b.attendee_email)) AS email, l.id AS lead_id, l.origen_principal AS origen,
            ${hasContacts ? 'ec.campaign_id' : 'NULL::text AS campaign_id'}
     FROM cal_bookings b
     LEFT JOIN contacts c ON c.email IS NOT NULL AND LOWER(TRIM(c.email)) = LOWER(TRIM(b.attendee_email))
     LEFT JOIN leads l ON l.contact_id = c.id
     ${hasContacts ? 'LEFT JOIN email_outreach_contacts ec ON ec.email = LOWER(TRIM(b.attendee_email))' : ''}
     WHERE b.attendee_email IS NOT NULL AND b.start_time >= $1 AND b.start_time < $2
       AND COALESCE(b.status, '') NOT IN ('cancelled', 'canceled', 'rejected')`,
    [start, end]
  )
  const attributed = await loadAttributionChannels()
  for (const r of rows) {
    const manual = r.lead_id != null ? attributed.get(r.lead_id) : undefined
    const isEmail = manual ? manual === 'email' : r.campaign_id != null || normalizeChannel(r.origen) === 'email'
    if (!isEmail) continue
    out.set(r.uid, { lead_id: r.lead_id, campaign_id: r.campaign_id, auto: r.campaign_id != null && manual !== 'email' && normalizeChannel(r.origen) !== 'email' })
  }
  return Array.from(out.values())
}

/** Email outreach de un mes o, si llega, de un rango de días (YYYY-MM-DD, ambos incluidos). Compara con el mismo número de días justo antes. */
export async function getEmailOutreach(period: string, nicho: string | null, range?: { since: string; until: string } | null): Promise<EmailOutreachData> {
  const day = (iso: string, plus = 0) => {
    const [a, b, c] = iso.split('-').map(Number)
    return new Date(a, b - 1, c + plus)
  }
  const { start, end } = range ? { start: day(range.since), end: day(range.until, 1) } : bounds(period)
  const prevWin = range ? { start: new Date(start.getTime() - (end.getTime() - start.getTime())), end: start } : bounds(prevPeriod(period))
  const pool = getPool()
  const has = await ready()
  const q = <T,>(sql: string, args: unknown[] = []) => (has ? pool.query(sql, args).then((r) => r.rows as T[]) : Promise.resolve([] as T[]))
  const [daily, steps, mailboxes, contacts, replies, sync, goal] = await Promise.all([
    q<DailyRow>(
      `SELECT to_char(fecha,'YYYY-MM-DD') AS fecha, campaign_id, campaign_name, nicho, enviados, contactos_nuevos, respuestas, positivas,
              ahora_no, negativas, fuera_oficina, bajas, rebotes, quejas
       FROM email_outreach_daily WHERE fecha >= $1::date AND fecha < $2::date`,
      [start, end]
    ),
    q<StepRow>(`SELECT campaign_id, paso, variante, asunto, enviados, respuestas, positivas, rebotes FROM email_outreach_steps`),
    q<MailboxRow>(`SELECT email, estado, enviados_hoy, limite_dia, warmup_reply_rate::float8 AS warmup_reply_rate FROM email_outreach_mailboxes ORDER BY email`),
    q<ContactRow>(`SELECT email, campaign_id, nicho, personal FROM email_outreach_contacts WHERE added_at >= $1 AND added_at < $2`, [start, end]),
    q<ReplyRow>(
      `SELECT id, email, campaign_id, tipo, recibida_at::text AS recibida_at, contestada_at::text AS contestada_at, nombre, empresa
       FROM email_outreach_replies WHERE recibida_at >= $1 AND recibida_at < $2`,
      [start, end]
    ),
    q<{ last_sync: Date }>(`SELECT last_sync FROM email_outreach_sync WHERE id = 1`),
    q<{ reuniones_objetivo: number | null }>(`SELECT reuniones_objetivo FROM email_outreach_goals WHERE period = $1`, [period]),
  ])
  const [meetings, prevMeetings, funnel, spend] = await Promise.all([
    emailMeetings({ start, end }, has),
    emailMeetings(prevWin, has),
    getFunnel(period, 1, range).catch(() => null),
    resolveChannelSpend({ period, start, end: new Date(end.getTime() - 1), channelsWithLeads: new Set<ChannelKey>(['email']) }),
  ])
  const row = funnel?.rows.find((r) => r.canal === 'email')
  return buildEmailData({
    period,
    nicho,
    last_sync: sync[0]?.last_sync ? new Date(sync[0].last_sync).toISOString() : null,
    daily,
    steps,
    mailboxes: mailboxes.map((x) => ({ ...x, estado: (['sano', 'aviso', 'mal'].includes(x.estado) ? x.estado : 'aviso') as MailboxRow['estado'] })),
    contacts,
    replies: replies.map((r) => ({ ...r, recibida_at: new Date(r.recibida_at).toISOString(), contestada_at: r.contestada_at ? new Date(r.contestada_at).toISOString() : null })),
    meetings,
    reuniones_prev: prevMeetings.length,
    objetivo_reuniones: goal[0]?.reuniones_objetivo ?? null,
    propuestas: row?.propuesta ?? 0,
    clientes: row?.firmado ?? 0,
    gasto: spend.get('email')?.spend ?? 0,
  })
}

export const goalInput = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), reuniones_objetivo: z.number().int().min(0).max(1000).nullable() })
export async function saveGoal(input: z.infer<typeof goalInput>): Promise<void> {
  await ensureEmailTables()
  await getPool().query(
    `INSERT INTO email_outreach_goals (period, reuniones_objetivo) VALUES ($1,$2)
     ON CONFLICT (period) DO UPDATE SET reuniones_objetivo = EXCLUDED.reuniones_objetivo, updated_at = NOW()`,
    [input.period, input.reuniones_objetivo]
  )
}
