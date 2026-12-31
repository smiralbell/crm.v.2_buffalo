/**
 * Tarjetas que se mueven solas.
 *  - Calendario de Buffalo (VENTAS_CALENDAR_EMAIL): una reunión R1/R2 con un invitado de fuera
 *    → «R1 agendada» / «R2 agendada» (si no existía el contacto, se crea; nunca se borra nada).
 *    R3 (kick-off) → Ganado. Cancelada → vuelve a Contactado si estaba agendada por esa reunión.
 *  - Pasada la reunión, si llega la grabación de Fireflies → «R1 hecha» / «Propuesta presentada».
 *    Sin grabación 2 h después: se deja un aviso «¿se presentó?» (lo manda el asistente de WhatsApp).
 *  - Primer cobro de una factura del lead (enlazada al banco) → Ganado.
 * Los automatismos solo AVANZAN: nunca sacan una tarjeta de Ganado o Perdido ni la hacen retroceder
 * (salvo la cancelación de su propia reunión).
 */
import { prisma } from '@/lib/prisma'
import { getPool } from '@/lib/db'
import { listPrimaryCalendarEvents, type CalendarEventDTO } from '@/lib/integrations/google/calendar-client'
import { createActivity } from '@/lib/crm/activities'
import { ensureCardForContact, ensureVentasPipeline, ensureVentasTables, moveCard } from '@/lib/ventas/board'
import { herramientaEmail, stageOfName, tagHerramienta, type VentasStageKey } from '@/lib/ventas/config'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Dominios propios: sus invitados no son clientes */
function internos(): string[] {
  const extra = (process.env.VENTAS_DOMINIOS_INTERNOS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)
  return ['buffaloia.com', 'agenciabuffalo.es', 'cavviar.com', ...extra]
}

/**
 * ¿La ha agendado Cavviar? Sin poner nada en la descripción (el cliente no lo ve):
 * el organizador o algún invitado es de cavviar.com, o es uno de los emails de VENTAS_CAVVIAR_EMAILS.
 */
export function esDeCavviar(ev: Pick<CalendarEventDTO, 'attendees' | 'organizerEmail'>): boolean {
  const extra = (process.env.VENTAS_CAVVIAR_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  const emails = [ev.organizerEmail || '', ...ev.attendees.map((a) => a.email)].map((e) => e.toLowerCase())
  return emails.some((e) => e.endsWith('@cavviar.com') || extra.includes(e))
}

export type TipoReunion = 'R1' | 'R2' | 'R3'

/** R1/R2/R3 por el título (o, si no, por la descripción de Cal.com). null = no es una reunión de ventas. */
export function tipoReunion(title: string, description: string | null): TipoReunion | null {
  const t = `${title}`.toUpperCase()
  const m = t.match(/(^|[^A-Z0-9])R\s?([123])([^0-9]|$)/)
  if (m) return `R${m[2]}` as TipoReunion
  const d = `${description || ''}`.toUpperCase()
  const md = d.match(/(^|[^A-Z0-9])R\s?([123])\s*[·\-:]?\s*(DISCOVERY|PRESENTACI|KICK)/)
  if (md) return `R${md[2]}` as TipoReunion
  if (/DISCOVERY/.test(t + d)) return 'R1'
  if (/PRESENTACI[OÓ]N DE LA SOLUCI/.test(t + d)) return 'R2'
  if (/KICK-?OFF/.test(t + d)) return 'R3'
  // Reservas de Cal.com: el título es siempre «BUFFALO AI X <nombre> // PROYECTO IA» en los dos tipos,
  // así que se distinguen por el texto de la descripción. La de la R2 es la que presenta la solución.
  if (/CAL\.COM\/BOOKING/.test(d)) {
    return /TE ENSEÑAMOS LA SOLUCI|SOLUCI[OÓ]N QUE HEMOS PREPARADO/.test(d) ? 'R2' : 'R1'
  }
  return null
}

/** El invitado de fuera (el cliente) */
export function invitadoExterno(ev: Pick<CalendarEventDTO, 'attendees' | 'organizerEmail'>, calendarEmail: string): { email: string; name: string | null } | null {
  const dom = internos()
  const own = calendarEmail.toLowerCase()
  for (const a of ev.attendees) {
    const e = a.email.toLowerCase()
    if (a.self || e === own || e === (ev.organizerEmail || '').toLowerCase()) continue
    if (dom.some((d) => e.endsWith(`@${d}`))) continue
    if (e.endsWith('calendar.google.com') || e.includes('resource.calendar')) continue
    return { email: e, name: a.displayName }
  }
  return null
}

/** «Canal: email Cavviar» en la descripción (lo pone James/Muse) */
export function canalDeDescripcion(description: string | null): string | null {
  const m = (description || '').match(/canal\s*:\s*([^\n<]+)/i)
  return m ? m[1].trim().slice(0, 120) : null
}

async function calendarOwnerKey(): Promise<{ ownerKey: string; email: string } | null> {
  const email = process.env.VENTAS_CALENDAR_EMAIL?.trim().toLowerCase()
  if (!email) return null
  const rows = await prisma.$queryRaw<{ owner_key: string }[]>`
    SELECT owner_key FROM google_calendar_connections
    WHERE LOWER(google_email) = ${email} AND refresh_token_enc IS NOT NULL AND needs_reauth = FALSE
    LIMIT 1`
  return rows[0] ? { ownerKey: rows[0].owner_key, email } : null
}

/** Contacto por email; si no existe se crea con su lead (no toca ningún contacto existente). */
async function contactoPorEmail(email: string, name: string | null, origen: string | null): Promise<{ contactId: number; creado: boolean }> {
  const found = await prisma.contact.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, leads: { select: { id: true } } } })
  if (found) {
    if (!found.leads.length) await prisma.lead.create({ data: { contact_id: found.id, estado: 'frio', origen_principal: origen } })
    return { contactId: found.id, creado: false }
  }
  const c = await prisma.contact.create({ data: { email, nombre: name || email.split('@')[0] }, select: { id: true } })
  await prisma.lead.create({ data: { contact_id: c.id, estado: 'frio', origen_principal: origen } })
  return { contactId: c.id, creado: true }
}

const AGENDADA: Record<TipoReunion, VentasStageKey> = { R1: 'r1_agendada', R2: 'r2_agendada', R3: 'ganado' }
const HECHA: Record<'R1' | 'R2', VentasStageKey> = { R1: 'r1_hecha', R2: 'propuesta' }

export type SyncResultado = { eventos: number; movidas: number; creados: number; avisos: number; motivo?: string }

let running = false
export async function syncCalendarioVentas(): Promise<SyncResultado> {
  const out: SyncResultado = { eventos: 0, movidas: 0, creados: 0, avisos: 0 }
  if (running) return { ...out, motivo: 'ya en marcha' }
  running = true
  try {
    await ensureVentasTables()
    const owner = await calendarOwnerKey()
    if (!owner) return { ...out, motivo: 'VENTAS_CALENDAR_EMAIL sin conectar en Google' }
    const now = Date.now()
    const events = await listPrimaryCalendarEvents({
      ownerKey: owner.ownerKey,
      timeMin: new Date(now - 14 * DAY).toISOString(),
      timeMax: new Date(now + 60 * DAY).toISOString(),
    })
    const pool = getPool()
    const pipelineId = await ensureVentasPipeline()

    for (const ev of events) {
      if (ev.allDay) continue
      const cavviar = esDeCavviar(ev)
      // Cavviar solo agenda primeras reuniones: si el título no dice R1/R2/R3, es una R1
      const tipo = tipoReunion(ev.title, ev.description) ?? (cavviar ? 'R1' : null)
      if (!tipo) continue
      const inv = invitadoExterno(ev, owner.email)
      if (!inv) continue
      out.eventos++
      const cancelada = ev.status === 'cancelled'
      const canalTxt = canalDeDescripcion(ev.description) ?? (cavviar ? 'email cavviar' : null)
      const { contactId, creado } = await contactoPorEmail(inv.email, inv.name, canalTxt)
      if (creado) out.creados++
      const lead = await prisma.lead.findUnique({ where: { contact_id: contactId }, select: { id: true } })
      const start = new Date(ev.start)
      const end = ev.end ? new Date(ev.end) : new Date(start.getTime() + HOUR)

      const prev = await pool.query<{ status: string; grabacion: string | null; preguntado: boolean }>(`SELECT status, grabacion, preguntado FROM ventas_meetings WHERE event_id = $1`, [ev.id])
      await pool.query(
        `INSERT INTO ventas_meetings (event_id, calendar_id, contact_id, lead_id, tipo, title, attendee, start_at, end_at, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (event_id) DO UPDATE SET contact_id = EXCLUDED.contact_id, lead_id = EXCLUDED.lead_id, tipo = EXCLUDED.tipo, title = EXCLUDED.title,
           attendee = EXCLUDED.attendee, start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at, status = EXCLUDED.status, updated_at = NOW()`,
        [ev.id, owner.email, contactId, lead?.id ?? null, tipo, ev.title, inv.email, start, end, cancelada ? 'cancelada' : 'confirmada']
      )

      const h = herramientaEmail(canalTxt)
      const { cardId, created } = await ensureCardForContact(contactId, cancelada ? 'contactado' : AGENDADA[tipo], { tags: h ? [tagHerramienta(h)] : [] })
      if (created) out.movidas++
      await pool.query(`UPDATE ventas_meetings SET card_id = $2 WHERE event_id = $1`, [ev.id, cardId])
      const card = await prisma.pipelineCard.findFirst({ where: { id: cardId, pipeline_id: pipelineId }, select: { stage: true } })
      const stage = stageOfName(card?.stage)

      if (cancelada) {
        // Solo deshace lo que hizo esta reunión: si seguía agendada por ella, vuelve a Contactado
        if (prev.rows[0]?.status !== 'cancelada' && stage?.key === AGENDADA[tipo] && tipo !== 'R3') {
          const r = await moveCard({ cardId, to: 'contactado', by: 'calendario', razon: `${tipo} cancelada en el calendario` })
          if (r.moved) out.movidas++
        }
        continue
      }

      if (!created) {
        const r = await moveCard({ cardId, to: AGENDADA[tipo], by: 'calendario', soloAvanzar: true, razon: `${tipo} en el calendario: ${ev.title}` })
        if (r.moved) out.movidas++
      }

      // Ya pasó: ¿hay grabación?
      if (tipo !== 'R3' && end.getTime() < now) {
        const rec = await prisma.$queryRaw<{ fireflies_id: string }[]>`
          SELECT fireflies_id FROM meeting_recordings
          WHERE started_at BETWEEN ${new Date(start.getTime() - 2 * HOUR)} AND ${new Date(end.getTime() + 3 * HOUR)}
            AND (contact_id = ${contactId} OR participants::text ILIKE ${'%' + inv.email + '%'})
          ORDER BY started_at DESC LIMIT 1`
        if (rec[0]) {
          if (!prev.rows[0]?.grabacion) await pool.query(`UPDATE ventas_meetings SET grabacion = $2 WHERE event_id = $1`, [ev.id, rec[0].fireflies_id])
          const r = await moveCard({ cardId, to: HECHA[tipo], by: 'fireflies', soloAvanzar: true, razon: `${tipo} celebrada (grabación de Fireflies)` })
          if (r.moved) out.movidas++
        } else if (end.getTime() < now - 2 * HOUR && !prev.rows[0]?.preguntado && stage?.key === AGENDADA[tipo]) {
          await createActivity({
            contactId,
            leadId: lead?.id ?? null,
            kind: 'alert',
            title: `¿Se presentó a la ${tipo}? No ha llegado grabación`,
            body: `${ev.title} · ${start.toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}. Si se hizo, pasa la tarjeta a «${tipo === 'R1' ? 'R1 hecha' : 'Propuesta presentada'}»; si no vino, a «Contactado».`,
            createdBy: 'calendario',
            meta: { ventas_aviso: 'presentado', card_id: cardId, event_id: ev.id },
          })
          await pool.query(`UPDATE ventas_meetings SET preguntado = TRUE WHERE event_id = $1`, [ev.id])
          out.avisos++
        }
      }
    }
    return out
  } finally {
    running = false
  }
}

/** Primer cobro (factura enlazada a un movimiento del banco) → Ganado. No aplica a clientes que repiten. */
export async function syncCobrosVentas(): Promise<number> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const rows = await getPool().query<{ card_id: string; stage: string }>(
    `SELECT c.id::text AS card_id, c.stage
     FROM pipeline_cards c
     JOIN leads l ON l.contact_id::text = c.entity_id
     WHERE c.pipeline_id = $1::uuid AND c.deleted_at IS NULL AND c.entity_type = 'contact'
       AND c.stage NOT IN ('GANADO','PERDIDO')
       -- Un cliente que repite ya tiene facturas (mensualidades): su ampliación se gana a mano, no por un cobro
       AND NOT EXISTS (SELECT 1 FROM ventas_card_extra x WHERE x.card_id = c.id::text AND x.repite)
       AND EXISTS (
         SELECT 1 FROM invoices i
         WHERE i.lead_id = l.id AND i.bank_transaction_id IS NOT NULL AND i.status <> 'cancelled'
           AND i.issue_date >= (c.created_at::date - 30)
       )`,
    [pipelineId]
  )
  let n = 0
  for (const r of rows.rows) {
    const m = await moveCard({ cardId: r.card_id, to: 'ganado', by: 'finanzas', soloAvanzar: true, razon: 'Primer cobro recibido' })
    if (m.moved) n++
  }
  return n
}

declare global {
  // eslint-disable-next-line no-var
  var __buffaloVentasAuto: boolean | undefined
}

/** Cada 15 minutos. VENTAS_AUTO=0 lo apaga. */
export function startVentasScheduler(): void {
  if (globalThis.__buffaloVentasAuto || process.env.VENTAS_AUTO === '0') return
  globalThis.__buffaloVentasAuto = true
  const tick = async () => {
    try {
      const { syncNuevosLeads } = await import('@/lib/ventas/board')
      await syncNuevosLeads(true)
      await syncCalendarioVentas()
      await syncCobrosVentas()
      const { enviarAvisosVentas } = await import('@/lib/ventas/avisos')
      await enviarAvisosVentas()
    } catch (e) {
      console.warn('[ventas] automático:', e instanceof Error ? e.message : e)
    }
  }
  setTimeout(() => void tick(), 90_000)
  setInterval(() => void tick(), 15 * 60_000)
}
