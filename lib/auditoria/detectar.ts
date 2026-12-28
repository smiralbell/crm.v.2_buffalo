import { query } from '@/lib/db'
import { AGENCY_GOOGLE_EMAIL, AGENCY_GOOGLE_OWNER_KEY } from '@/lib/agency-google'
import { listPrimaryCalendarEvents } from '@/lib/integrations/google/calendar-client'
import { attachCrmMeetingsToEvents, collectEventEmails } from '@/lib/integrations/google/match-crm-meetings'
import { leadsByExtraEmails } from '@/lib/leads/lead-extras'
import { cancelarDesaparecidas, guardarDetectadas } from './store'
import { enlaceDeVideo, juntarCandidatas, type Candidata } from './reuniones'

/**
 * Busca en Google Calendar, Cal.com y cold calling las reuniones con leads y las apunta en
 * auditoria_reuniones. Un lead con proyecto ya es cliente: sus reuniones no se registran solas
 * (se pueden crear a mano desde su ficha).
 */

const DIAS = 30

type Lectura = { cands: Candidata[]; bien: boolean }

const noExiste = (e: unknown) => /does not exist/.test(e instanceof Error ? e.message : '')

async function correosPropios(): Promise<Set<string>> {
  const set = new Set([AGENCY_GOOGLE_EMAIL.toLowerCase()])
  const { rows } = await query<{ email: string | null }>(`SELECT email FROM crm_users`).catch(() => ({ rows: [] as { email: string | null }[] }))
  for (const r of rows) if (r.email) set.add(r.email.trim().toLowerCase())
  return set
}

async function deGoogle(desde: Date, hasta: Date, propios: Set<string>): Promise<Lectura> {
  try {
    const rango = { timeMin: desde.toISOString(), timeMax: hasta.toISOString() }
    const eventos = (await listPrimaryCalendarEvents({ ownerKey: AGENCY_GOOGLE_OWNER_KEY, ...rango })).filter(
      (e) => !e.allDay && e.status !== 'cancelled'
    )
    const cands: Candidata[] = []
    for (const e of await attachCrmMeetingsToEvents(eventos, rango)) {
      // Solo por correo: coincidir en la hora no basta para saber que es ese lead
      let leadId = e.crm?.match === 'high' && !propios.has((e.crm.email || '').toLowerCase()) ? e.crm.lead_id : null
      if (!leadId) {
        const correos = collectEventEmails(e).filter((c) => !propios.has(c))
        leadId = (await leadsByExtraEmails(correos))[0]?.leadId ?? null
      }
      const inicio = new Date(e.start)
      if (!leadId || Number.isNaN(inicio.getTime())) continue
      const fin = new Date(e.end)
      cands.push({
        fuente: 'google',
        ref: `g:${e.id}`,
        lead_id: leadId,
        titulo: e.title,
        inicio,
        fin: Number.isNaN(fin.getTime()) ? null : fin,
        enlace: e.meetLink || enlaceDeVideo(e.location, e.description),
        lugar: e.location,
      })
    }
    return { cands, bien: true }
  } catch (e) {
    console.warn('[auditorias] Google Calendar', e instanceof Error ? e.message : e)
    return { cands: [], bien: false }
  }
}

async function deCal(desde: Date, hasta: Date): Promise<Lectura> {
  try {
    const { rows } = await query<{
      uid: string
      title: string | null
      start_time: Date
      end_time: Date | null
      location: string | null
      video: string | null
      lead_id: number
    }>(
      `SELECT DISTINCT ON (b.uid) b.uid, b.title, b.start_time, b.end_time, b.location,
              b.payload #>> '{metadata,videoCallUrl}' AS video, l.id AS lead_id
         FROM cal_bookings b
         JOIN contacts c ON LOWER(TRIM(c.email)) = LOWER(TRIM(b.attendee_email))
         JOIN leads l ON l.contact_id = c.id
        WHERE b.status = 'accepted' AND b.start_time >= $1 AND b.start_time <= $2
        ORDER BY b.uid, l.updated_at DESC`,
      [desde, hasta]
    )
    return {
      bien: true,
      cands: rows.map((r) => ({
        fuente: 'cal' as const,
        ref: `cal:${r.uid}`,
        lead_id: r.lead_id,
        titulo: r.title || 'Reunión de Cal.com',
        inicio: new Date(r.start_time),
        fin: r.end_time ? new Date(r.end_time) : null,
        enlace: r.video || enlaceDeVideo(r.location),
        lugar: r.location,
      })),
    }
  } catch (e) {
    return { cands: [], bien: noExiste(e) }
  }
}

async function deColdcall(desde: Date, hasta: Date): Promise<Lectura> {
  try {
    const { rows } = await query<{ prospect_id: number; nombre: string | null; empresa: string | null; at: Date; lead_id: number }>(
      `SELECT DISTINCT ON (p.id) p.id AS prospect_id, p.nombre, p.empresa, k.reunion_fecha AS at, l.id AS lead_id
         FROM coldcall_prospects p
         JOIN LATERAL (SELECT reunion_fecha FROM coldcall_calls WHERE prospect_id = p.id AND resultado = 'reunion_agendada' ORDER BY fecha DESC LIMIT 1) k ON TRUE
         JOIN contacts c ON LOWER(TRIM(c.email)) = LOWER(TRIM(p.email))
         JOIN leads l ON l.contact_id = c.id
        WHERE p.deleted_at IS NULL AND k.reunion_fecha >= $1 AND k.reunion_fecha <= $2
        ORDER BY p.id, l.updated_at DESC`,
      [desde, hasta]
    )
    return {
      bien: true,
      cands: rows.map((r) => ({
        fuente: 'coldcall' as const,
        ref: `cc:${r.prospect_id}`,
        lead_id: r.lead_id,
        titulo: `Reunión con ${r.empresa || r.nombre || 'un contacto'}`,
        inicio: new Date(r.at),
        fin: null,
        enlace: null,
        lugar: null,
      })),
    }
  } catch (e) {
    return { cands: [], bien: noExiste(e) }
  }
}

async function sinProyecto(ids: number[]): Promise<Set<number>> {
  const { rows } = await query<{ lead_id: number }>(`SELECT DISTINCT lead_id FROM proyectos WHERE lead_id = ANY($1::int[])`, [ids])
  const clientes = new Set(rows.map((r) => Number(r.lead_id)))
  return new Set(ids.filter((id) => !clientes.has(id)))
}

export async function detectarReuniones(ahora = new Date()): Promise<{ vistas: number; nuevas: number }> {
  const desde = new Date(ahora.getTime() - 60 * 60_000)
  const hasta = new Date(ahora.getTime() + DIAS * 86_400_000)
  const propios = await correosPropios()
  const [g, c, k] = await Promise.all([deGoogle(desde, hasta, propios), deCal(desde, hasta), deColdcall(desde, hasta)])
  const todas = [...g.cands, ...c.cands, ...k.cands]
  const validos = todas.length ? await sinProyecto(Array.from(new Set(todas.map((x) => x.lead_id)))) : new Set<number>()
  const detectadas = juntarCandidatas(todas.filter((x) => validos.has(x.lead_id)))
  const { nuevas } = await guardarDetectadas(detectadas)
  // Si un calendario no se ha podido leer, que falte una reunión no quiere decir que se anulara
  if (g.bien && c.bien && k.bien) await cancelarDesaparecidas(todas.map((x) => x.ref), hasta)
  return { vistas: detectadas.length, nuevas }
}
