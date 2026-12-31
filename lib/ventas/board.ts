/**
 * Pipeline de ventas 2027 (servidor).
 *
 * Reglas de datos:
 *  - Solo AÑADE: crea el pipeline «VENTAS 2027» si no existe, sus tarjetas y filas en tablas nuevas.
 *  - Nunca borra ni modifica leads, contactos ni el pipeline viejo (BUFFALO LEADS-VENTA).
 *  - Lo único que cambia de un lead existente: «última interacción» al registrar un contacto,
 *    los datos que el equipo edita a mano en la ficha y el estado «perdido» (igual que ya hacía Marketing).
 */
import { prisma } from '@/lib/prisma'
import { getPool } from '@/lib/db'
import { normalizeChannel } from '@/lib/leads/channel-normalize'
import { CHANNEL_LABELS, type ChannelKey } from '@/lib/leads/analytics.types'
import { loadAttributionChannels } from '@/lib/marketing/attribution'
import { ensureSalesTables, saveOutcome } from '@/lib/marketing/sales'
import { createActivity, logCrmActivity } from '@/lib/crm/activities'
import {
  STAGE_BY_KEY,
  TAG_PRUEBA,
  VENTAS_DESDE,
  VENTAS_PIPELINE_NAME,
  VENTAS_STAGES,
  diasDesde,
  esCerrada,
  estaParada,
  RESPONSABLE_DEFECTO,
  herramientaEmail,
  stageName,
  stageOfName,
  sumaConceptos,
  tagHerramienta,
  tarjetaDelContacto,
  ventasCanalOf,
  type MedioContacto,
  type VentasCanal,
  type VentasStageKey,
} from '@/lib/ventas/config'
import type { Concepto, VentasBoard, VentasCard } from '@/lib/ventas/types'

export class VentasError extends Error {}

// ——— Tablas nuevas (idempotente; no tocan nada existente) ———
export const SQL_CREATE_VENTAS = `
CREATE TABLE IF NOT EXISTS ventas_card_extra (
  card_id      TEXT PRIMARY KEY,
  mensualidad  NUMERIC(10,2),
  es_prueba    BOOLEAN NOT NULL DEFAULT FALSE,
  copiada_de   TEXT,
  updated_by   TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS proximo_paso TEXT;
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS proximo_fecha TIMESTAMPTZ;
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS responsable TEXT;
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS tocada_at TIMESTAMPTZ;
-- Cliente que repite (ampliación): va en el mismo pipeline pero no cuenta como captación
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS repite BOOLEAN NOT NULL DEFAULT FALSE;
-- Si se pierde una ampliación, el motivo va en la tarjeta: el cliente sigue siendo cliente, no es un lead perdido
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS perdido_motivo TEXT;
ALTER TABLE ventas_card_extra ADD COLUMN IF NOT EXISTS perdido_nota TEXT;
-- Desglose de una tarjeta (p. ej. dos agentes para dos empresas del mismo cliente). Importe = suma de conceptos.
CREATE TABLE IF NOT EXISTS ventas_card_conceptos (
  id          SERIAL PRIMARY KEY,
  card_id     TEXT NOT NULL,
  nombre      TEXT NOT NULL,
  setup       NUMERIC(12,2) NOT NULL DEFAULT 0,
  mensual     NUMERIC(10,2) NOT NULL DEFAULT 0,
  position    INTEGER NOT NULL DEFAULT 0,
  updated_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ventas_card_conceptos_card ON ventas_card_conceptos (card_id);
CREATE TABLE IF NOT EXISTS ventas_meetings (
  event_id      TEXT PRIMARY KEY,
  calendar_id   TEXT,
  contact_id    INTEGER,
  lead_id       INTEGER,
  card_id       TEXT,
  tipo          TEXT NOT NULL,
  title         TEXT,
  attendee      TEXT,
  start_at      TIMESTAMPTZ NOT NULL,
  end_at        TIMESTAMPTZ,
  status        TEXT NOT NULL DEFAULT 'confirmada',
  grabacion     TEXT,
  preguntado    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ventas_meetings_contact ON ventas_meetings (contact_id);
CREATE INDEX IF NOT EXISTS idx_ventas_meetings_start ON ventas_meetings (start_at);
CREATE TABLE IF NOT EXISTS ventas_objetivos (
  period      TEXT NOT NULL,
  clave       TEXT NOT NULL,
  valor       NUMERIC(12,2) NOT NULL,
  updated_by  TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (period, clave)
);
CREATE TABLE IF NOT EXISTS ventas_avisos (
  clave    TEXT PRIMARY KEY,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`

let ensured: Promise<void> | null = null
export function ensureVentasTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await ensureSalesTables()
      await getPool().query(SQL_CREATE_VENTAS)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

// ——— El pipeline ———
const STAGE_COLOR = '#9CA3AF'
let pipelineIdCache: string | null = null

/** Id del pipeline «VENTAS 2027». Lo crea (con sus columnas) la primera vez. */
export async function ensureVentasPipeline(): Promise<string> {
  if (pipelineIdCache) return pipelineIdCache
  const fromEnv = process.env.VENTAS_PIPELINE_ID?.trim()
  let pipeline = fromEnv
    ? await prisma.pipelineKanban.findUnique({ where: { id: fromEnv }, select: { id: true } })
    : await prisma.pipelineKanban.findFirst({ where: { name: VENTAS_PIPELINE_NAME }, select: { id: true } })
  if (!pipeline) {
    pipeline = await prisma.pipelineKanban.create({ data: { name: VENTAS_PIPELINE_NAME, entity_type: 'contact' }, select: { id: true } })
  }
  // Columnas que falten (no toca ni reordena las que ya hay)
  const have = await prisma.pipelineStage.findMany({ where: { pipeline_id: pipeline.id }, select: { name: true } })
  const names = new Set(have.map((s) => s.name))
  for (let i = 0; i < VENTAS_STAGES.length; i++) {
    const s = VENTAS_STAGES[i]
    if (!names.has(s.name)) {
      await prisma.pipelineStage.create({ data: { pipeline_id: pipeline.id, name: s.name, color: STAGE_COLOR, position: i } })
    }
  }
  pipelineIdCache = pipeline.id
  return pipeline.id
}

async function nextPosition(pipelineId: string, stage: string): Promise<number> {
  const last = await prisma.pipelineCard.findFirst({
    where: { pipeline_id: pipelineId, stage, deleted_at: null },
    orderBy: { position: 'desc' },
    select: { position: true },
  })
  return (last?.position ?? -1) + 1
}

async function logStageChange(cardId: string, contactId: number, from: string | null, to: string): Promise<void> {
  const pool = getPool()
  await pool.query(`INSERT INTO marketing_stage_events (card_id, contact_id, from_stage, to_stage) VALUES ($1,$2,$3,$4)`, [cardId, contactId, from, to])
  await pool.query(
    `INSERT INTO marketing_card_stage (card_id, contact_id, stage, prev_stage, since, exact) VALUES ($1,$2,$3,$4,NOW(),TRUE)
     ON CONFLICT (card_id) DO UPDATE SET prev_stage = EXCLUDED.prev_stage, stage = EXCLUDED.stage, since = NOW(), exact = TRUE`,
    [cardId, contactId, to, from]
  )
}

// ——— Leer el tablero ———
type CardRow = {
  id: string
  entity_id: string
  stage: string
  tags: string[]
  amount: unknown
  notes: string | null
  created_at: Date
  updated_at: Date
}

export async function loadBoard(opts: { incluirPruebas?: boolean } = {}): Promise<VentasBoard> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const cards = (await prisma.pipelineCard.findMany({
    where: { pipeline_id: pipelineId, deleted_at: null, entity_type: 'contact' },
    orderBy: [{ position: 'asc' }],
    select: { id: true, entity_id: true, stage: true, tags: true, amount: true, notes: true, created_at: true, updated_at: true },
  })) as CardRow[]
  const out = await enrichCards(cards)
  return {
    pipeline_id: pipelineId,
    stages: VENTAS_STAGES.map((s) => ({ key: s.key, name: s.name, avisoDias: s.avisoDias, como: s.como, manual: s.manual })),
    cards: opts.incluirPruebas ? out : out.filter((c) => !c.es_prueba),
    pruebas: out.filter((c) => c.es_prueba).length,
  }
}

export async function loadCard(cardId: string): Promise<VentasCard | null> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = (await prisma.pipelineCard.findFirst({
    where: { id: cardId, pipeline_id: pipelineId, deleted_at: null },
    select: { id: true, entity_id: true, stage: true, tags: true, amount: true, notes: true, created_at: true, updated_at: true },
  })) as CardRow | null
  if (!card) return null
  return (await enrichCards([card]))[0] ?? null
}

async function enrichCards(cards: CardRow[]): Promise<VentasCard[]> {
  const contactIds = Array.from(new Set(cards.map((c) => Number(c.entity_id)).filter((n) => Number.isInteger(n) && n > 0)))
  const cardIds = cards.map((c) => c.id)
  if (!cards.length) return []
  const pool = getPool()
  const [contacts, attributed, since, extra, followups, contactsLog, meetings, outcomes, attrRows, conceptosRows] = await Promise.all([
    prisma.contact.findMany({
      where: { id: { in: contactIds } },
      select: { id: true, nombre: true, empresa: true, email: true, telefono: true, leads: { select: { id: true, origen_principal: true, ultima_interaccion: true, created_at: true, notas: true } } },
    }),
    loadAttributionChannels(),
    pool.query<{ card_id: string; since: Date }>(`SELECT card_id, since FROM marketing_card_stage WHERE card_id = ANY($1::text[])`, [cardIds]),
    pool.query<{ card_id: string; mensualidad: string | null; es_prueba: boolean; proximo_paso: string | null; proximo_fecha: Date | null; responsable: string | null; tocada_at: Date | null; repite: boolean; perdido_motivo: string | null; perdido_nota: string | null }>(
      `SELECT card_id, mensualidad::text, es_prueba, proximo_paso, proximo_fecha, responsable, tocada_at, repite, perdido_motivo, perdido_nota FROM ventas_card_extra WHERE card_id = ANY($1::text[])`,
      [cardIds]
    ),
    pool.query<{ lead_id: number; contacted_at: Date | null; updated_by: string | null }>(
      `SELECT lead_id, contacted_at, updated_by FROM marketing_lead_followups WHERE lead_id IN (SELECT id FROM leads WHERE contact_id = ANY($1::int[]))`,
      [contactIds]
    ),
    // Todo lo que se apunta en el lead cuenta, venga de la ficha de ventas o de la página del lead:
    // llamadas, emails, reuniones y notas (las alertas y los cambios automáticos de etapa, no)
    prisma.crmActivity.findMany({
      where: {
        contact_id: { in: contactIds },
        OR: [{ kind: { in: ['call', 'email', 'meeting', 'note'] } }, { meta: { path: ['ventas_contacto'], equals: true } }],
      },
      orderBy: { created_at: 'desc' },
      take: 2000,
      select: { contact_id: true, kind: true, created_at: true, created_by: true, meta: true },
    }),
    pool.query<{ contact_id: number; tipo: string; start_at: Date; status: string }>(
      `SELECT DISTINCT ON (contact_id, tipo) contact_id, tipo, start_at, status FROM ventas_meetings
       WHERE contact_id = ANY($1::int[]) AND status <> 'cancelada' ORDER BY contact_id, tipo, start_at DESC`,
      [contactIds]
    ),
    pool.query<{ lead_id: number; motivo: string | null; nota: string | null; perdido: boolean }>(
      `SELECT lead_id, motivo, nota, perdido FROM marketing_lead_outcomes WHERE lead_id IN (SELECT id FROM leads WHERE contact_id = ANY($1::int[]))`,
      [contactIds]
    ),
    (async () => {
      try {
        const r = await pool.query<{ lead_id: number; via: string | null }>(
          `SELECT lead_id, via FROM marketing_lead_attribution WHERE lead_id IN (SELECT id FROM leads WHERE contact_id = ANY($1::int[]))`,
          [contactIds]
        )
        return r.rows
      } catch {
        return []
      }
    })(),
    pool.query<{ card_id: string; nombre: string; setup: string; mensual: string }>(
      `SELECT card_id, nombre, setup::text, mensual::text FROM ventas_card_conceptos WHERE card_id = ANY($1::text[]) ORDER BY card_id, position, id`,
      [cardIds]
    ),
  ])
  const conceptosBy = new Map<string, Concepto[]>()
  for (const r of conceptosRows.rows) {
    conceptosBy.set(r.card_id, [...(conceptosBy.get(r.card_id) ?? []), { nombre: r.nombre, setup: Number(r.setup), mensual: Number(r.mensual) }])
  }

  const byContact = new Map(contacts.map((c) => [c.id, c]))
  const sinceBy = new Map(since.rows.map((r) => [r.card_id, r.since]))
  const extraBy = new Map(extra.rows.map((r) => [r.card_id, r]))
  const followBy = new Map(followups.rows.map((r) => [r.lead_id, r]))
  const outcomeBy = new Map(outcomes.rows.map((r) => [r.lead_id, r]))
  const viaBy = new Map(attrRows.map((r) => [r.lead_id, r.via]))
  // Último contacto = última llamada, email, reunión o contacto apuntado. Última actividad = eso o una nota.
  const MEDIO_DE: Record<string, string> = { call: 'llamada', email: 'email', meeting: 'reunión' }
  const lastContactBy = new Map<number, { at: Date; by: string | null; medio: string | null }>()
  const lastActivityBy = new Map<number, Date>()
  for (const a of contactsLog) {
    if (!lastActivityBy.has(a.contact_id)) lastActivityBy.set(a.contact_id, a.created_at)
    const meta = (a.meta || {}) as Record<string, unknown>
    const esContacto = meta.ventas_contacto === true || a.kind === 'call' || a.kind === 'email' || a.kind === 'meeting'
    if (esContacto && !lastContactBy.has(a.contact_id)) {
      lastContactBy.set(a.contact_id, { at: a.created_at, by: a.created_by, medio: typeof meta.medio === 'string' ? meta.medio : MEDIO_DE[a.kind] ?? null })
    }
  }
  const meetingBy = new Map<string, { tipo: string; start_at: Date }>()
  for (const m of meetings.rows) meetingBy.set(`${m.contact_id}:${m.tipo}`, m)

  const now = new Date()
  return cards.map((card) => {
    const contactId = Number(card.entity_id)
    const contact = byContact.get(contactId)
    const lead = contact?.leads?.[0] ?? null
    const st = stageOfName(card.stage)
    const auto: ChannelKey = normalizeChannel(lead?.origen_principal)
    const detalle: ChannelKey = (lead && attributed.get(lead.id)) || auto
    const canal: VentasCanal = ventasCanalOf(detalle)
    const follow = lead ? followBy.get(lead.id) : undefined
    const logged = lastContactBy.get(contactId)
    // Último contacto: lo más reciente entre lo registrado en ventas y el «contactado» de Marketing
    const candidates = [
      logged ? { at: logged.at, by: logged.by, medio: logged.medio } : null,
      follow?.contacted_at ? { at: follow.contacted_at, by: follow.updated_by, medio: null } : null,
      lead?.ultima_interaccion ? { at: lead.ultima_interaccion, by: null, medio: null } : null,
    ].filter(Boolean) as { at: Date; by: string | null; medio: string | null }[]
    const ultimo = candidates.sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null
    const stageSince = sinceBy.get(card.id) ?? card.updated_at
    const diasEtapa = diasDesde(stageSince.toISOString(), now)
    const diasContacto = ultimo ? diasDesde(ultimo.at.toISOString(), now) : null
    const tipoReunion = st?.key === 'r2_agendada' ? 'R2' : st?.key === 'r1_agendada' ? 'R1' : null
    const reunion = tipoReunion ? meetingBy.get(`${contactId}:${tipoReunion}`) : undefined
    const ex = extraBy.get(card.id)
    // Días sin tocar: lo más reciente entre moverla, apuntar un contacto o editarla
    const tocada = [stageSince, ultimo?.at ?? null, ex?.tocada_at ?? null, lastActivityBy.get(contactId) ?? null].filter(Boolean) as Date[]
    const diasSinTocar = diasDesde(new Date(Math.max(...tocada.map((d) => d.getTime()))).toISOString(), now)
    const proximoFecha = ex?.proximo_fecha ?? null
    const vencido = !!proximoFecha && proximoFecha.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const outcome = lead ? outcomeBy.get(lead.id) : undefined
    const tags = card.tags || []
    return {
      id: card.id,
      contact_id: contactId,
      lead_id: lead?.id ?? null,
      nombre: contact?.nombre || contact?.email || 'Sin nombre',
      empresa: contact?.empresa || null,
      email: contact?.email || null,
      telefono: contact?.telefono || null,
      stage: (st?.key ?? 'nuevo') as VentasStageKey,
      stage_name: card.stage,
      amount: card.amount == null ? 0 : Number(card.amount),
      mensualidad: ex?.mensualidad ? Number(ex.mensualidad) : null,
      conceptos: conceptosBy.get(card.id) ?? [],
      notas: card.notes,
      created_at: card.created_at.toISOString(),
      dias_en_etapa: diasEtapa,
      ultimo_contacto: ultimo ? { at: ultimo.at.toISOString(), by: ultimo.by, medio: ultimo.medio } : null,
      dias_ultimo_contacto: diasContacto,
      reunion: reunion ? { tipo: tipoReunion!, start: reunion.start_at.toISOString() } : null,
      canal,
      canal_detalle: detalle,
      canal_detalle_label: CHANNEL_LABELS[detalle],
      origen: lead?.origen_principal ?? null,
      via: lead ? viaBy.get(lead.id) ?? null : null,
      herramienta: canal === 'email' ? herramientaEmail(lead?.origen_principal, tags) : null,
      es_prueba: !!ex?.es_prueba || tags.includes(TAG_PRUEBA),
      repite: !!ex?.repite,
      // Una ampliación perdida guarda su motivo en la tarjeta; un lead, en su resultado de Marketing
      motivo: ex?.repite ? (st?.key === 'perdido' ? ex.perdido_motivo : null) : outcome?.perdido ? outcome.motivo : null,
      motivo_nota: ex?.repite ? (st?.key === 'perdido' ? ex.perdido_nota : null) : outcome?.perdido ? outcome.nota : null,
      parada: estaParada(st, diasSinTocar),
      dias_sin_tocar: diasSinTocar,
      proximo_paso: ex?.proximo_paso ?? null,
      proximo_fecha: proximoFecha ? proximoFecha.toISOString() : null,
      vencido: vencido && st?.key !== 'ganado' && st?.key !== 'perdido',
      responsable: ex?.responsable || RESPONSABLE_DEFECTO,
      tags,
    }
  })
}

// ——— Mover ———
export async function moveCard(input: {
  cardId: string
  to: VentasStageKey
  by: string | null
  motivo?: string | null
  nota?: string | null
  /** Automatismos: solo hacia delante (nunca retrocede ni saca de Ganado/Perdido) */
  soloAvanzar?: boolean
  razon?: string
}): Promise<{ moved: boolean }> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = await prisma.pipelineCard.findFirst({ where: { id: input.cardId, pipeline_id: pipelineId, deleted_at: null } })
  if (!card) throw new VentasError('Tarjeta no encontrada')
  const from = stageOfName(card.stage)
  const to = STAGE_BY_KEY.get(input.to)!
  if (from?.key === to.key) return { moved: false }
  if (input.soloAvanzar) {
    if (from && (from.key === 'ganado' || from.key === 'perdido')) return { moved: false }
    if (from && to.key !== 'perdido' && to.rank <= from.rank) return { moved: false }
  }
  const contactId = Number(card.entity_id)
  const lead = await prisma.lead.findUnique({ where: { contact_id: contactId }, select: { id: true } })
  const ex = await getPool().query<{ repite: boolean }>(`SELECT repite FROM ventas_card_extra WHERE card_id = $1`, [card.id])
  const repite = !!ex.rows[0]?.repite

  if (to.key === 'perdido' && !input.motivo) throw new VentasError('Elige el motivo')
  if (repite) {
    // Ampliación: el cliente sigue siendo cliente. El motivo se guarda en la tarjeta y el lead no se toca.
    await setExtra(card.id, input.by, {
      perdido_motivo: to.key === 'perdido' ? input.motivo : null,
      perdido_nota: to.key === 'perdido' ? input.nota ?? null : null,
    })
  } else if (to.key === 'perdido') {
    if (lead) await saveOutcome({ lead_id: lead.id, perdido: true, motivo: input.motivo as never, nota: input.nota ?? null }, input.by)
  } else if (from?.key === 'perdido' && lead) {
    // Se reabre: deja de contar como perdido y el lead vuelve a su estado anterior
    await saveOutcome({ lead_id: lead.id, perdido: false, motivo: null, nota: null }, input.by)
  }

  await prisma.pipelineCard.update({
    where: { id: card.id },
    data: { stage: to.name, stage_color: STAGE_COLOR, position: await nextPosition(pipelineId, to.name) },
  })
  await logStageChange(card.id, contactId, card.stage, to.name)
  await logCrmActivity({
    contactId,
    leadId: lead?.id ?? null,
    kind: 'status',
    title: `Ventas: ${from?.name ?? card.stage} → ${to.name}`,
    body: input.razon ?? (input.motivo ? `Motivo: ${input.motivo}${input.nota ? ` · ${input.nota}` : ''}` : null),
    createdBy: input.by ?? 'sistema',
    meta: { ventas_etapa: true, from: card.stage, to: to.name, auto: !!input.soloAvanzar },
  })
  return { moved: true }
}

// ——— Quitar del pipeline ———
/** Saca la tarjeta del tablero (la marca como quitada, no la borra). El lead, el contacto y su historial no se tocan;
 *  se puede volver a añadir desde «Añadir lead». */
export async function quitarDelPipeline(cardId: string, by: string | null): Promise<void> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = await prisma.pipelineCard.findFirst({ where: { id: cardId, pipeline_id: pipelineId, deleted_at: null } })
  if (!card) throw new VentasError('Tarjeta no encontrada')
  await prisma.pipelineCard.update({ where: { id: card.id }, data: { deleted_at: new Date() } })
  const contactId = Number(card.entity_id)
  const lead = await prisma.lead.findUnique({ where: { contact_id: contactId }, select: { id: true } })
  await logCrmActivity({
    contactId,
    leadId: lead?.id ?? null,
    kind: 'status',
    title: `Ventas: quitado del pipeline (estaba en ${card.stage})`,
    body: null,
    createdBy: by ?? 'sistema',
    meta: { ventas_quitado: true, from: card.stage },
  })
}

// ——— Editar ficha ———
export async function updateCard(input: {
  cardId: string
  by: string | null
  nombre?: string | null
  empresa?: string | null
  email?: string | null
  telefono?: string | null
  amount?: number | null
  mensualidad?: number | null
  notas?: string | null
  herramienta?: 'cavviar' | 'warmbly' | null
  proximo_paso?: string | null
  proximo_fecha?: string | null
  responsable?: string | null
  /** Cliente que repite (ampliación) */
  repite?: boolean
}): Promise<void> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = await prisma.pipelineCard.findFirst({ where: { id: input.cardId, pipeline_id: pipelineId, deleted_at: null } })
  if (!card) throw new VentasError('Tarjeta no encontrada')
  const contactId = Number(card.entity_id)

  const contactData: Record<string, string | null> = {}
  for (const k of ['nombre', 'empresa', 'email', 'telefono'] as const) {
    if (input[k] !== undefined) contactData[k] = input[k]?.trim() || null
  }
  if (contactData.email) {
    const other = await prisma.contact.findFirst({ where: { email: contactData.email, NOT: { id: contactId } }, select: { id: true } })
    if (other) throw new VentasError('Ese email ya es de otro contacto')
  }
  if (Object.keys(contactData).length) await prisma.contact.update({ where: { id: contactId }, data: contactData })

  const cardData: Record<string, unknown> = {}
  if (input.amount !== undefined) cardData.amount = input.amount
  if (input.notas !== undefined) cardData.notes = input.notas?.trim() || null
  if (input.herramienta !== undefined) {
    const rest = (card.tags || []).filter((t) => !t.startsWith('herramienta:'))
    cardData.tags = input.herramienta ? [...rest, tagHerramienta(input.herramienta)] : rest
  }
  if (Object.keys(cardData).length) await prisma.pipelineCard.update({ where: { id: card.id }, data: cardData })

  await setExtra(card.id, input.by, {
    ...(input.mensualidad !== undefined ? { mensualidad: input.mensualidad } : {}),
    ...(input.proximo_paso !== undefined ? { proximo_paso: input.proximo_paso?.trim() || null } : {}),
    ...(input.proximo_fecha !== undefined ? { proximo_fecha: input.proximo_fecha ? new Date(input.proximo_fecha) : null } : {}),
    ...(input.responsable !== undefined ? { responsable: input.responsable?.trim() || null } : {}),
    ...(input.repite !== undefined ? { repite: input.repite } : {}),
  })
}

const EXTRA_COLS = new Set(['mensualidad', 'proximo_paso', 'proximo_fecha', 'responsable', 'copiada_de', 'repite', 'perdido_motivo', 'perdido_nota'])

/** Guarda datos de ventas de la tarjeta (tabla propia) y la marca como «tocada» ahora. */
export async function setExtra(cardId: string, by: string | null, fields: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(fields).filter((c) => EXTRA_COLS.has(c))
  const params: unknown[] = [cardId, by, ...cols.map((c) => fields[c])]
  const insertCols = ['card_id', 'updated_by', 'tocada_at', ...cols]
  const values = ['$1', '$2', 'NOW()', ...cols.map((_, i) => '$' + (i + 3))]
  const updates = [...cols.map((c) => c + ' = EXCLUDED.' + c), 'updated_by = EXCLUDED.updated_by', 'tocada_at = NOW()', 'updated_at = NOW()']
  await getPool().query(
    'INSERT INTO ventas_card_extra (' + insertCols.join(', ') + ') VALUES (' + values.join(', ') + ') ON CONFLICT (card_id) DO UPDATE SET ' + updates.join(', '),
    params
  )
}

/**
 * Guarda el desglose de la tarjeta (sustituye la lista entera, que es lo que se edita en la ficha).
 * Con conceptos, el importe y la mensualidad de la tarjeta pasan a ser su suma. Con la lista vacía,
 * se quita el desglose y el importe se queda como estaba, para editarlo a mano.
 */
export async function setConceptos(cardId: string, conceptos: Concepto[], by: string | null): Promise<void> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = await prisma.pipelineCard.findFirst({ where: { id: cardId, pipeline_id: pipelineId, deleted_at: null }, select: { id: true } })
  if (!card) throw new VentasError('Tarjeta no encontrada')
  const limpios = conceptos.map((c) => ({ nombre: c.nombre.trim(), setup: Number(c.setup) || 0, mensual: Number(c.mensual) || 0 })).filter((c) => c.nombre)
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await client.query(`DELETE FROM ventas_card_conceptos WHERE card_id = $1`, [card.id])
    for (let i = 0; i < limpios.length; i++) {
      const c = limpios[i]
      await client.query(
        `INSERT INTO ventas_card_conceptos (card_id, nombre, setup, mensual, position, updated_by) VALUES ($1,$2,$3,$4,$5,$6)`,
        [card.id, c.nombre, c.setup, c.mensual, i, by]
      )
    }
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
  if (limpios.length) {
    const t = sumaConceptos(limpios)
    await prisma.pipelineCard.update({ where: { id: card.id }, data: { amount: t.setup } })
    await setExtra(card.id, by, { mensualidad: t.mensual || null })
  } else {
    await setExtra(card.id, by, {})
  }
}

/** Marca o desmarca como prueba: no cuenta en métricas ni sale en el tablero. No borra nada. */
export async function setPrueba(cardId: string, esPrueba: boolean, by: string | null): Promise<void> {
  await ensureVentasTables()
  await getPool().query(
    `INSERT INTO ventas_card_extra (card_id, es_prueba, updated_by) VALUES ($1,$2,$3)
     ON CONFLICT (card_id) DO UPDATE SET es_prueba = EXCLUDED.es_prueba, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [cardId, esPrueba, by]
  )
}

// ——— Registrar contacto ———
export async function registrarContacto(input: {
  cardId: string
  medio: MedioContacto
  nota?: string | null
  by: string | null
  byName?: string | null
  proximo_paso?: string | null
  proximo_fecha?: string | null
}): Promise<void> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const card = await prisma.pipelineCard.findFirst({ where: { id: input.cardId, pipeline_id: pipelineId, deleted_at: null } })
  if (!card) throw new VentasError('Tarjeta no encontrada')
  const contactId = Number(card.entity_id)
  const lead = await prisma.lead.findUnique({ where: { contact_id: contactId }, select: { id: true } })
  await createActivity({
    contactId,
    leadId: lead?.id ?? null,
    kind: input.medio === 'llamada' ? 'call' : 'note',
    title: `Contacto por ${input.medio}${input.byName ? ` · ${input.byName}` : ''}`,
    body: input.nota?.trim() || null,
    createdBy: input.by,
    meta: { ventas_contacto: true, medio: input.medio },
  })
  if (lead) {
    await prisma.lead.update({ where: { id: lead.id }, data: { ultima_interaccion: new Date() } })
    await getPool().query(
      `INSERT INTO marketing_lead_followups (lead_id, contacted_at, updated_by) VALUES ($1,NOW(),$2)
       ON CONFLICT (lead_id) DO UPDATE SET contacted_at = NOW(), snooze_until = NULL, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [lead.id, input.by]
    )
  }
  // El siguiente paso que se apunta junto al contacto
  if (input.proximo_paso !== undefined || input.proximo_fecha !== undefined) {
    await setExtra(card.id, input.by, {
      proximo_paso: input.proximo_paso?.trim() || null,
      proximo_fecha: input.proximo_fecha ? new Date(input.proximo_fecha) : null,
    })
  }
  // Un lead nuevo que ya se ha contactado pasa solo a Contactado
  if (stageOfName(card.stage)?.key === 'nuevo') {
    await moveCard({ cardId: card.id, to: 'contactado', by: input.by, soloAvanzar: true, razon: 'Contacto registrado' })
  }
}

// ——— Entrada de leads ———

/**
 * Tarjeta de ventas de un contacto (la crea en la etapa indicada si no tiene).
 * Un contacto puede tener varias: la de cuando era lead y, si vuelve a comprar, otra de «cliente que repite».
 * Siempre se usa la que está abierta (ni Ganado ni Perdido); si no hay ninguna abierta, la más reciente.
 * Con `repite`, solo vale una abierta: si las que tiene están cerradas, se crea una nueva.
 */
export async function ensureCardForContact(
  contactId: number,
  stage: VentasStageKey,
  opts: { tags?: string[]; amount?: number | null; repite?: boolean } = {}
): Promise<{ cardId: string; created: boolean }> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const existing = await prisma.pipelineCard.findMany({
    where: { pipeline_id: pipelineId, entity_type: 'contact', entity_id: String(contactId), deleted_at: null },
    orderBy: { created_at: 'desc' },
    select: { id: true, stage: true },
  })
  const elegida = tarjetaDelContacto(existing)
  if (elegida && (!opts.repite || !esCerrada(elegida.stage))) return { cardId: elegida.id, created: false }
  const name = stageName(stage)
  const card = await prisma.pipelineCard.create({
    data: {
      pipeline_id: pipelineId,
      entity_type: 'contact',
      entity_id: String(contactId),
      stage: name,
      stage_color: STAGE_COLOR,
      position: await nextPosition(pipelineId, name),
      tags: opts.tags ?? [],
      capture_date: new Date(),
      amount: opts.amount ?? null,
    },
    select: { id: true },
  })
  await logStageChange(card.id, contactId, null, name)
  return { cardId: card.id, created: true }
}

/**
 * Desde cuándo entran solos los leads: VENTAS_DESDE si está puesta; si no, desde el momento en que se creó
 * el pipeline de ventas (al subirlo). Así lo de antes no se cuela y lo nuevo entra desde el primer minuto.
 */
async function desde(pipelineId: string): Promise<Date> {
  const env = process.env.VENTAS_DESDE?.trim()
  if (env && /^\d{4}-\d{2}-\d{2}$/.test(env)) return new Date(`${env}T00:00:00`)
  const p = await prisma.pipelineKanban.findUnique({ where: { id: pipelineId }, select: { created_at: true } })
  return p?.created_at ?? new Date(`${VENTAS_DESDE}T00:00:00`)
}

let lastSync = 0
/**
 * Leads nuevos → Nuevo. Solo los creados desde que se subió el pipeline (o VENTAS_DESDE), sin tarjeta todavía
 * y que no sean de cold calling (ese canal está parado y sus contactos no son leads aún).
 */
export async function syncNuevosLeads(force = false): Promise<number> {
  if (!force && Date.now() - lastSync < 2 * 60_000) return 0
  lastSync = Date.now()
  const pipelineId = await ensureVentasPipeline()
  // Los formularios de la web se guardan primero aparte: los convertimos en lead (lo mismo que hace la pantalla Web)
  try {
    const { syncAllWebSourcesToPipeline } = await import('@/lib/pipelines/web')
    await syncAllWebSourcesToPipeline()
  } catch (e) {
    console.warn('[ventas] formularios web:', e instanceof Error ? e.message : e)
  }
  const leads = await prisma.lead.findMany({
    where: { created_at: { gte: await desde(pipelineId) } },
    select: { contact_id: true, origen_principal: true },
    orderBy: { created_at: 'asc' },
    take: 500,
  })
  if (!leads.length) return 0
  const withCard = await prisma.pipelineCard.findMany({
    where: { pipeline_id: pipelineId, entity_type: 'contact', entity_id: { in: leads.map((l) => String(l.contact_id)) } },
    select: { entity_id: true },
  })
  const has = new Set(withCard.map((c) => c.entity_id))
  let n = 0
  for (const l of leads) {
    if (has.has(String(l.contact_id))) continue
    if (normalizeChannel(l.origen_principal) === 'cold_calling') continue
    const h = herramientaEmail(l.origen_principal)
    await ensureCardForContact(l.contact_id, 'nuevo', { tags: h ? [tagHerramienta(h)] : [] })
    n++
  }
  return n
}

// ——— Crear un lead a mano desde el pipeline ———
export async function crearLead(input: {
  nombre: string
  empresa?: string | null
  email?: string | null
  telefono?: string | null
  /** «Cómo nos conoció» (id de ATTRIBUTION_CHANNELS) */
  canal: string
  etapa?: VentasStageKey
  responsable?: string | null
  amount?: number | null
  proximo_paso?: string | null
  proximo_fecha?: string | null
  by: string | null
}): Promise<{ cardId: string; yaExistia: boolean }> {
  await ensureVentasTables()
  const { ATTRIBUTION_CHANNELS } = await import('@/lib/marketing/attribution.types')
  const { saveAttribution } = await import('@/lib/marketing/attribution')
  const canal = ATTRIBUTION_CHANNELS.find((c) => c.id === input.canal)
  if (!canal) throw new VentasError('Elige el canal')
  const email = input.email?.trim().toLowerCase() || null

  // Si el email ya existe se usa ese contacto tal cual (no se cambia ningún dato suyo)
  let contactId: number | null = null
  if (email) {
    const found = await prisma.contact.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })
    contactId = found?.id ?? null
  }
  if (!contactId) {
    const c = await prisma.contact.create({
      data: { nombre: input.nombre.trim(), empresa: input.empresa?.trim() || null, email, telefono: input.telefono?.trim() || null },
      select: { id: true },
    })
    contactId = c.id
  }
  let lead = await prisma.lead.findUnique({ where: { contact_id: contactId }, select: { id: true } })
  if (!lead) lead = await prisma.lead.create({ data: { contact_id: contactId, estado: 'frio', origen_principal: canal.origen }, select: { id: true } })
  await saveAttribution({ lead_id: lead.id, canal: canal.id as never, via: null, nota: null }, input.by).catch(() => undefined)

  const { cardId, created } = await ensureCardForContact(contactId, input.etapa ?? 'nuevo', { amount: input.amount ?? null })
  await setExtra(cardId, input.by, {
    responsable: input.responsable?.trim() || RESPONSABLE_DEFECTO,
    ...(input.proximo_paso !== undefined ? { proximo_paso: input.proximo_paso?.trim() || null } : {}),
    ...(input.proximo_fecha ? { proximo_fecha: new Date(input.proximo_fecha) } : {}),
  })
  return { cardId, yaExistia: !created }
}

/** Un lead que ya está en la base, para el buscador de «Nuevo lead». */
export interface LeadEncontrado {
  lead_id: number
  contact_id: number
  nombre: string
  empresa: string | null
  email: string | null
  telefono: string | null
  estado: string
  /** Etapa en VENTAS 2027 si tiene una tarjeta abierta (entonces se abre esa en vez de añadir otra) */
  etapa: string | null
  card_id: string | null
  /** Ya es cliente (lead cerrado/activo o una tarjeta en Ganado): si se añade, entra como «cliente que repite» */
  cliente: boolean
}

/** Busca en la base de leads por nombre, empresa, email o teléfono. Solo lee. */
/** Sin texto devuelve los últimos leads tocados, para poder elegir sin buscar. */
export async function buscarLeads(q: string, limite = 30): Promise<LeadEncontrado[]> {
  const texto = q.trim()
  const contiene = { contains: texto, mode: 'insensitive' as const }
  const leads = await prisma.lead.findMany({
    where: texto ? { contact: { OR: [{ nombre: contiene }, { empresa: contiene }, { email: contiene }, { telefono: contiene }] } } : {},
    orderBy: { updated_at: 'desc' },
    take: limite,
    select: { id: true, estado: true, contact: { select: { id: true, nombre: true, empresa: true, email: true, telefono: true } } },
  })
  if (!leads.length) return []
  const pipelineId = await ensureVentasPipeline()
  const cards = await prisma.pipelineCard.findMany({
    where: { pipeline_id: pipelineId, entity_type: 'contact', deleted_at: null, entity_id: { in: leads.map((l) => String(l.contact.id)) } },
    orderBy: { created_at: 'desc' },
    select: { id: true, entity_id: true, stage: true },
  })
  const porContacto = new Map<string, { id: string; stage: string }[]>()
  for (const c of cards) porContacto.set(c.entity_id, [...(porContacto.get(c.entity_id) ?? []), c])
  return leads.map((l) => {
    const suyas = porContacto.get(String(l.contact.id)) ?? []
    const abierta = suyas.find((c) => !esCerrada(c.stage))
    const ganada = suyas.some((c) => stageOfName(c.stage)?.key === 'ganado')
    const card = abierta
    return {
      lead_id: l.id,
      contact_id: l.contact.id,
      nombre: l.contact.nombre || l.contact.email || 'Sin nombre',
      empresa: l.contact.empresa,
      email: l.contact.email,
      telefono: l.contact.telefono,
      estado: String(l.estado),
      etapa: card?.stage ?? null,
      card_id: card?.id ?? null,
      cliente: ganada || ['cerrado', 'activo'].includes(String(l.estado)),
    }
  })
}

/**
 * Pone en el pipeline un lead que ya existe. No cambia ningún dato del lead ni del contacto:
 * solo crea su tarjeta (si ya la tiene, devuelve esa) y guarda responsable / próximo paso en la tarjeta.
 */
export async function anadirLeadExistente(input: {
  leadId: number
  etapa?: VentasStageKey
  responsable?: string | null
  amount?: number | null
  proximo_paso?: string | null
  proximo_fecha?: string | null
  /** Cliente que repite: se le abre una tarjeta nueva aunque la anterior esté en Ganado o Perdido */
  repite?: boolean
  by: string | null
}): Promise<{ cardId: string; yaExistia: boolean }> {
  await ensureVentasTables()
  const lead = await prisma.lead.findUnique({ where: { id: input.leadId }, select: { contact_id: true } })
  if (!lead) throw new VentasError('Ese lead ya no existe')
  const { cardId, created } = await ensureCardForContact(lead.contact_id, input.etapa ?? 'nuevo', { amount: input.amount ?? null, repite: !!input.repite })
  if (created) {
    await setExtra(cardId, input.by, {
      ...(input.repite ? { repite: true } : {}),
      responsable: input.responsable?.trim() || RESPONSABLE_DEFECTO,
      ...(input.proximo_paso ? { proximo_paso: input.proximo_paso.trim() } : {}),
      ...(input.proximo_fecha ? { proximo_fecha: new Date(input.proximo_fecha) } : {}),
    })
  }
  return { cardId, yaExistia: !created }
}
