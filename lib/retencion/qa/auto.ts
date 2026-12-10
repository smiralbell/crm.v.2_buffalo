import { query } from '@/lib/db'
import { startSpider } from './spider'
import { listAutoCandidates, noteAutoAttempt } from './store'

/**
 * Rastreo automático diario del cerebro. Cada día, a la hora elegida (por defecto las 04:00, hora de Madrid), mira
 * si ha cambiado algo desde la última versión (commits nuevos del repositorio y bloques del CRM o del MCP con otro
 * contenido) y, si hay cambios, lee solo lo nuevo. Si no hay nada nuevo, solo repite el examen del cerebro. Nunca hace una
 * primera lectura (eso se lanza a mano) ni lee todo de nuevo salvo que la vez anterior quedara a medias.
 */

const TZ = 'Europe/Madrid'

/** Hora y día (Madrid) de un instante. */
export function madridParts(d: Date): { hora: number; dia: string } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { hora: Number(get('hour')), dia: `${get('year')}-${get('month')}-${get('day')}` }
}

/** ¿Toca rastrear? Ya es la hora (o pasó) y hoy todavía no se ha intentado. */
export function tocaRastrear(now: Date, hora: number, ultimoIntento: Date | null): boolean {
  const ahora = madridParts(now)
  if (ahora.hora < hora) return false
  if (ultimoIntento && madridParts(ultimoIntento).dia === ahora.dia) return false
  return true
}

/** Lo llama el planificador cada minuto. Va de uno en uno para no saturar GitHub, los MCP ni la IA. */
export async function runDueSpiders(now = new Date()): Promise<void> {
  const candidatos = await listAutoCandidates()
  if (!candidatos.length) return
  const { rows } = await query(`SELECT 1 FROM retencion_qa_brain WHERE status = 'running' AND updated_at > NOW() - INTERVAL '10 minutes' LIMIT 1`)
  if (rows.length) return
  for (const c of candidatos) {
    if (!tocaRastrear(now, c.auto_hour, c.auto_last_at)) continue
    // Si ya había uno en marcha no se anota nada y se vuelve a intentar en el siguiente minuto.
    if (!(await startSpider(c.proyecto_id, 'auto', 'auto'))) continue
    await noteAutoAttempt(c.proyecto_id)
    return
  }
}
