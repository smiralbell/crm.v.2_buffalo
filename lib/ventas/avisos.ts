/**
 * «Lo que toca hoy» por WhatsApp (en vez de en el Panel).
 *  - Cada mañana (VENTAS_AVISO_HORA, por defecto 9 h, hora de Madrid): reuniones de hoy, tarjetas paradas
 *    y reuniones pendientes de confirmar.
 *  - Al momento: «¿se presentó a la R1?» cuando una reunión pasa sin grabación.
 * Usa el agente de WhatsApp que ya existe (Evolution). A quién: VENTAS_WHATSAPP_NUMBERS o, si no, los socios
 * de WHATSAPP_AGENT_NUMBERS. VENTAS_WHATSAPP=0 lo apaga. Cada aviso se manda una sola vez.
 */
import { getPool } from '@/lib/db'
import { allowedWhatsAppNumbers, isWhatsAppAgentEnabled, normalizePhone } from '@/lib/whatsapp-agent/config'
import { sendWhatsAppText } from '@/lib/whatsapp-agent/evolution-api'
import { ensureVentasTables, loadBoard } from '@/lib/ventas/board'
import { STAGE_LABEL } from '@/lib/ventas/config'
import type { VentasCard } from '@/lib/ventas/types'

function destinatarios(): string[] {
  const own = (process.env.VENTAS_WHATSAPP_NUMBERS || '')
    .split(/[,;\n]+/)
    .map((s) => normalizePhone(s.trim()))
    .filter((n) => n.length >= 8)
  return own.length ? own : Array.from(allowedWhatsAppNumbers())
}

function activo(): boolean {
  return process.env.VENTAS_WHATSAPP !== '0' && isWhatsAppAgentEnabled() && destinatarios().length > 0
}

/** Apunta la clave; devuelve false si ya se había mandado */
async function primeraVez(clave: string): Promise<boolean> {
  const r = await getPool().query(`INSERT INTO ventas_avisos (clave) VALUES ($1) ON CONFLICT (clave) DO NOTHING`, [clave])
  return (r.rowCount ?? 0) > 0
}

async function enviar(texto: string): Promise<void> {
  for (const n of destinatarios()) {
    try {
      await sendWhatsAppText(n, texto)
    } catch (e) {
      console.warn('[ventas/avisos] WhatsApp:', e instanceof Error ? e.message : e)
    }
  }
}

const madrid = (d: Date) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }))
const hoyMadrid = () => {
  const d = madrid(new Date())
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const hora = (d: Date) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })

function motivoParada(c: VentasCard): string {
  switch (c.stage) {
    case 'nuevo':
      return `lleva ${c.dias_en_etapa} días sin contactar`
    case 'contactado':
      return c.dias_ultimo_contacto != null ? `último contacto hace ${c.dias_ultimo_contacto} días` : 'sin contacto apuntado'
    case 'r1_hecha':
      return `R1 hecha hace ${c.dias_en_etapa} días y sin R2`
    case 'propuesta':
      return `propuesta presentada hace ${c.dias_en_etapa} días sin respuesta`
    case 'negociacion':
      return `${c.dias_en_etapa} días en negociación sin avance`
    default:
      return `${c.dias_en_etapa} días en ${STAGE_LABEL[c.stage]}`
  }
}

/** Texto del resumen de la mañana (vacío si no hay nada) */
export async function resumenDelDia(): Promise<string> {
  await ensureVentasTables()
  const board = await loadBoard()
  const pool = getPool()
  const hoy = hoyMadrid()
  const reuniones = await pool.query<{ tipo: string; start_at: Date; contact_id: number }>(
    `SELECT tipo, start_at, contact_id FROM ventas_meetings
     WHERE status <> 'cancelada' AND (start_at AT TIME ZONE 'Europe/Madrid')::date = $1::date ORDER BY start_at`,
    [hoy]
  )
  const byContact = new Map(board.cards.map((c) => [c.contact_id, c]))
  const paradas = board.cards.filter((c) => c.parada).slice(0, 12)
  const pendientes = await pool.query<{ title: string; body: string | null }>(
    `SELECT title, body FROM crm_activities WHERE kind = 'alert' AND resolved_at IS NULL AND meta->>'ventas_aviso' = 'presentado' ORDER BY created_at DESC LIMIT 8`
  )

  const l: string[] = []
  if (reuniones.rows.length) {
    l.push(`📅 *Reuniones de hoy*`)
    for (const r of reuniones.rows) {
      const c = byContact.get(r.contact_id)
      l.push(`• ${hora(r.start_at)} · ${r.tipo} con ${c ? `${c.nombre}${c.empresa ? ` (${c.empresa})` : ''}` : 'un contacto'}`)
    }
    l.push('')
  }
  if (paradas.length) {
    l.push(`⏳ *Toca moverlas*`)
    for (const c of paradas) l.push(`• ${c.nombre}${c.empresa ? ` (${c.empresa})` : ''}: ${motivoParada(c)}`)
    l.push('')
  }
  if (pendientes.rows.length) {
    l.push(`❓ *Por confirmar*`)
    for (const p of pendientes.rows) l.push(`• ${p.title}${p.body ? ` — ${p.body.split('.')[0]}` : ''}`)
  }
  if (!l.length) return ''
  return [`*Buenos días. Lo que toca hoy en ventas:*`, '', ...l].join('\n').trim()
}

/** Se llama cada 15 min: manda el resumen una vez al día y los «¿se presentó?» nuevos. */
export async function enviarAvisosVentas(): Promise<void> {
  if (!activo()) return
  await ensureVentasTables()
  const horaAviso = Number(process.env.VENTAS_AVISO_HORA || 9)
  const ahora = madrid(new Date())
  if (ahora.getHours() >= horaAviso && ahora.getHours() < horaAviso + 3 && (await primeraVez(`resumen:${hoyMadrid()}`))) {
    const texto = await resumenDelDia()
    if (texto) await enviar(texto)
  }
  const nuevos = await getPool().query<{ id: string; title: string; body: string | null }>(
    `SELECT id::text, title, body FROM crm_activities
     WHERE kind = 'alert' AND resolved_at IS NULL AND meta->>'ventas_aviso' = 'presentado' AND created_at > NOW() - INTERVAL '1 day'`
  )
  for (const a of nuevos.rows) {
    if (await primeraVez(`presentado:${a.id}`)) await enviar(`❓ ${a.title}\n${a.body || ''}`.trim())
  }
}
