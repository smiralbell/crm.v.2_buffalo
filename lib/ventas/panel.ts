/**
 * Números del Panel de ventas. Solo LEE (salvo guardar objetivos).
 * Definiciones únicas:
 *  - Lead nuevo  = tarjeta creada en el pipeline de ventas en esas fechas (sin pruebas ni copiadas del pipeline viejo)
 *  - R1 hecha    = tarjeta que cruza «R1 hecha» en esas fechas
 *  - R2 hecha    = cruza «Propuesta presentada»
 *  - Ganado      = cruza «Ganado» (contrato firmado o primer cobro, lo primero)
 *  - Tasa de cierre = ganados ÷ R1 hechas
 *  - Clientes que repiten (ampliaciones): no cuentan en nada de lo anterior; sus ganados van aparte (kpis.repite)
 *    y sí suman en el objetivo de € del mes, que es todo lo que se factura de setup.
 */
import { getPool } from '@/lib/db'
import { costsDetailForRange } from '@/lib/leads/channel-costs'
import { LOST_REASONS } from '@/lib/marketing/sales.types'
import { ensureVentasPipeline, ensureVentasTables, loadBoard } from '@/lib/ventas/board'
import { STAGE_BY_KEY, VENTAS_CANALES, canalLabel, stageRankOfName, type VentasCanal } from '@/lib/ventas/config'
import type { CanalFila, VentasCard, VentasPanel } from '@/lib/ventas/types'

const DAY = 86_400_000
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const start = (day: string) => new Date(`${day}T00:00:00`)
const endOf = (day: string) => new Date(`${day}T23:59:59.999`)

export function defaultRange(now = new Date()): { since: string; until: string } {
  return { since: toDay(new Date(now.getFullYear(), now.getMonth(), 1)), until: toDay(now) }
}

type Ev = { card_id: string; from_stage: string | null; to_stage: string; at: Date }

async function loadEvents(pipelineId: string, from: Date, to: Date): Promise<Ev[]> {
  const { rows } = await getPool().query<Ev>(
    `SELECT e.card_id, e.from_stage, e.to_stage, e.at
     FROM marketing_stage_events e
     JOIN pipeline_cards c ON c.id::text = e.card_id
     WHERE c.pipeline_id = $1::uuid AND c.deleted_at IS NULL AND e.at >= $2 AND e.at <= $3`,
    [pipelineId, from, to]
  )
  return rows
}

/** Tarjetas que cruzan un hito (una vez por tarjeta) */
function crossed(events: Ev[], rank: number): Set<string> {
  const out = new Set<string>()
  for (const e of events) {
    if (stageRankOfName(e.to_stage) >= rank && stageRankOfName(e.from_stage) < rank) out.add(e.card_id)
  }
  return out
}

type Counts = { leads: Set<string>; r1: Set<string>; r2: Set<string>; ganados: Set<string>; ganadosRepite: Set<string> }

async function counts(pipelineId: string, cards: Map<string, VentasCard>, copiadas: Set<string>, from: Date, to: Date): Promise<Counts> {
  // Una tarjeta traída del pipeline viejo «nace» ya en su etapa (p. ej. Propuesta o Ganado). Ese primer paso
  // no es un avance de este periodo: si contara, el mes de la copia saldría con R1, propuestas y ganados de más.
  const ev = (await loadEvents(pipelineId, from, to)).filter((e) => cards.has(e.card_id) && !(copiadas.has(e.card_id) && e.from_stage == null))
  // Los clientes que repiten no son captación: fuera de leads, R1, propuestas y ganados
  const nuevos = ev.filter((e) => !cards.get(e.card_id)!.repite)
  const leads = new Set<string>()
  for (const c of Array.from(cards.values())) {
    const t = new Date(c.created_at).getTime()
    if (t >= from.getTime() && t <= to.getTime() && !copiadas.has(c.id) && !c.repite) leads.add(c.id)
  }
  const ganado = STAGE_BY_KEY.get('ganado')!.rank
  return {
    leads,
    r1: crossed(nuevos, STAGE_BY_KEY.get('r1_hecha')!.rank),
    r2: crossed(nuevos, STAGE_BY_KEY.get('propuesta')!.rank),
    ganados: crossed(nuevos, ganado),
    ganadosRepite: crossed(ev.filter((e) => cards.get(e.card_id)!.repite), ganado),
  }
}

const sum = (ids: Set<string>, cards: Map<string, VentasCard>, f: (c: VentasCard) => number) =>
  Array.from(ids).reduce((s, id) => s + (cards.has(id) ? f(cards.get(id)!) : 0), 0)

const OBJETIVOS = [
  { clave: 'leads', label: 'Leads nuevos' },
  { clave: 'r1', label: 'R1 hechas' },
  { clave: 'ganados', label: 'Clientes ganados' },
  { clave: 'euros', label: '€ ganados (setup, también clientes que repiten)' },
] as const

export type ObjetivoClave = (typeof OBJETIVOS)[number]['clave']
export const OBJETIVO_CLAVES = OBJETIVOS.map((o) => o.clave)

export async function getPanel(range: { since: string; until: string }): Promise<VentasPanel> {
  await ensureVentasTables()
  const pipelineId = await ensureVentasPipeline()
  const board = await loadBoard({ incluirPruebas: true })
  const cards = new Map(board.cards.filter((c) => !c.es_prueba).map((c) => [c.id, c]))
  const pool = getPool()
  const cop = await pool.query<{ card_id: string }>(`SELECT card_id FROM ventas_card_extra WHERE copiada_de IS NOT NULL`)
  const copiadas = new Set(cop.rows.map((r) => r.card_id))

  const from = start(range.since)
  const to = endOf(range.until)
  const len = to.getTime() - from.getTime()
  const prevTo = new Date(from.getTime() - 1)
  const prevFrom = new Date(prevTo.getTime() - len)
  const q90from = new Date(to.getTime() - 90 * DAY)

  // Los objetivos son del mes (el del final del rango), elijas el rango que elijas
  const mesFrom = start(`${range.until.slice(0, 7)}-01`)
  const mesTo = new Date(mesFrom.getFullYear(), mesFrom.getMonth() + 1, 1, 0, 0, 0, -1)
  const [cur, prev, trimestre, mes] = await Promise.all([
    counts(pipelineId, cards, copiadas, from, to),
    counts(pipelineId, cards, copiadas, prevFrom, prevTo),
    counts(pipelineId, cards, copiadas, q90from, to),
    counts(pipelineId, cards, copiadas, mesFrom, mesTo),
  ])

  // Coste por canal en los últimos 90 días (los que tienen coste apuntado en Costes o en el banco)
  const coste = new Map<VentasCanal, number>()
  try {
    const period = range.until.slice(0, 7)
    const detail = await costsDetailForRange(period, q90from, to)
    for (const d of detail) {
      const canal: VentasCanal = d.channel === 'email' ? 'email' : d.channel === 'meta' || d.channel === 'google' ? 'paid' : 'otros'
      if (canal === 'otros') continue
      coste.set(canal, (coste.get(canal) || 0) + d.total_eur)
    }
  } catch (e) {
    console.warn('[ventas/panel] costes:', e instanceof Error ? e.message : e)
  }

  const byCanal = (ids: Set<string>, canal: VentasCanal) => Array.from(ids).filter((id) => cards.get(id)?.canal === canal)
  const canales: CanalFila[] = VENTAS_CANALES.filter((c) => c.activo)
    .map((c) => {
      const ganados = byCanal(cur.ganados, c.id)
      return {
        canal: c.id,
        label: canalLabel(c.id),
        leads: byCanal(cur.leads, c.id).length,
        r1: byCanal(cur.r1, c.id).length,
        r2: byCanal(cur.r2, c.id).length,
        ganados: ganados.length,
        euros: ganados.reduce((s, id) => s + (cards.get(id)?.amount || 0), 0),
        coste_trimestre: coste.has(c.id) ? Math.round(coste.get(c.id)!) : c.id === 'red' || c.id === 'ia' || c.id === 'redes' ? 0 : null,
        clientes_trimestre: byCanal(trimestre.ganados, c.id).length,
      }
    })
    .filter((f) => f.canal !== 'otros' || f.leads + f.r1 + f.ganados > 0)

  // Motivos de pérdida, últimos 90 días, de leads que están en ventas
  const leadIds = Array.from(cards.values()).flatMap((c) => (c.lead_id ? [c.lead_id] : []))
  const mot = leadIds.length
    ? await pool.query<{ motivo: string; n: number }>(
        `SELECT COALESCE(motivo,'otro') AS motivo, COUNT(*)::int AS n FROM marketing_lead_outcomes
         WHERE perdido AND updated_at >= $1 AND lead_id = ANY($2::int[]) GROUP BY 1`,
        [q90from, leadIds]
      )
    : { rows: [] as { motivo: string; n: number }[] }
  const motivos = LOST_REASONS.map((r) => ({ id: r.id, label: r.label, n: mot.rows.find((m) => m.motivo === r.id)?.n ?? 0 }))
    .filter((m) => m.n > 0)
    .sort((a, b) => b.n - a.n)

  const period = range.until.slice(0, 7)
  const obj = await pool.query<{ clave: string; valor: string }>(`SELECT clave, valor::text FROM ventas_objetivos WHERE period = $1`, [period])
  const objBy = new Map(obj.rows.map((r) => [r.clave, Number(r.valor)]))
  const setup = sum(cur.ganados, cards, (c) => c.amount)
  const valores: Record<ObjetivoClave, number> = {
    leads: mes.leads.size,
    r1: mes.r1.size,
    ganados: mes.ganados.size,
    euros: sum(mes.ganados, cards, (c) => c.amount) + sum(mes.ganadosRepite, cards, (c) => c.amount),
  }

  return {
    desde: range.since,
    hasta: range.until,
    period,
    kpis: {
      leads: { valor: cur.leads.size, antes: prev.leads.size },
      r1: { valor: cur.r1.size, antes: prev.r1.size },
      ganados: { valor: cur.ganados.size, antes: prev.ganados.size },
      euros: { setup, mrr: sum(cur.ganados, cards, (c) => c.mensualidad || 0), antes: sum(prev.ganados, cards, (c) => c.amount) },
      repite: {
        ganados: cur.ganadosRepite.size,
        setup: sum(cur.ganadosRepite, cards, (c) => c.amount),
        mrr: sum(cur.ganadosRepite, cards, (c) => c.mensualidad || 0),
      },
    },
    embudo: { leads: cur.leads.size, r1: cur.r1.size, r2: cur.r2.size, ganados: cur.ganados.size },
    canales,
    motivos,
    objetivos: OBJETIVOS.map((o) => ({ clave: o.clave, label: o.label, objetivo: objBy.get(o.clave) ?? null, valor: valores[o.clave] })),
  }
}

export async function saveObjetivo(period: string, clave: ObjetivoClave, valor: number | null, by: string | null): Promise<void> {
  await ensureVentasTables()
  if (valor == null) {
    await getPool().query(`DELETE FROM ventas_objetivos WHERE period = $1 AND clave = $2`, [period, clave])
    return
  }
  await getPool().query(
    `INSERT INTO ventas_objetivos (period, clave, valor, updated_by) VALUES ($1,$2,$3,$4)
     ON CONFLICT (period, clave) DO UPDATE SET valor = EXCLUDED.valor, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [period, clave, valor, by]
  )
}
