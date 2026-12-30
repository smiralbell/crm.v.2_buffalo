/**
 * Traer tarjetas del pipeline anterior (BUFFALO LEADS-VENTA) al nuevo, SOLO las que apruebe el equipo.
 * El pipeline anterior no se toca: se crea una tarjeta nueva y se apunta de cuál viene.
 */
import { prisma } from '@/lib/prisma'
import { getPool } from '@/lib/db'
import { getGlobalPipelineId } from '@/lib/pipelines/global-funnel'
import { ensureCardForContact, ensureVentasPipeline, ensureVentasTables } from '@/lib/ventas/board'
import { STAGE_LABEL, type VentasStageKey } from '@/lib/ventas/config'

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim()

/** Etapa nueva que propondríamos para cada columna antigua (null = ya es cliente: por defecto no se trae) */
export function etapaPropuesta(oldStage: string): { to: VentasStageKey; yaCliente: boolean } {
  const s = norm(oldStage)
  if (s === 'LEAD' || s === 'NUEVO') return { to: 'nuevo', yaCliente: false }
  if (s.includes('CONTACT')) return { to: 'contactado', yaCliente: false }
  if (s.includes('REUNION')) return { to: 'r1_hecha', yaCliente: false }
  if (s.includes('PROPUESTA CREADA')) return { to: 'r1_hecha', yaCliente: false }
  if (s.includes('PROPUESTA')) return { to: 'propuesta', yaCliente: false }
  if (s.includes('CONTRATO ENVIADO') || s.includes('NEGOCI')) return { to: 'negociacion', yaCliente: false }
  if (s.includes('REMARKETING')) return { to: 'perdido', yaCliente: false }
  // Contrato firmado, facturas, onboarding, desarrollo, validación, producción, mensualidad: ya son clientes
  return { to: 'ganado', yaCliente: true }
}

export type PropuestaCopia = {
  card_id: string
  nombre: string
  empresa: string | null
  etapa_antigua: string
  etapa_nueva: VentasStageKey
  etapa_nueva_label: string
  importe: number
  dias_sin_mover: number
  ya_cliente: boolean
  /** Marcada por defecto: activas de venta movidas en los últimos 90 días */
  sugerida: boolean
  ya_copiada: boolean
}

export async function proponerCopia(): Promise<PropuestaCopia[]> {
  await ensureVentasTables()
  const oldId = await getGlobalPipelineId()
  const newId = await ensureVentasPipeline()
  if (!oldId || oldId === newId) return []
  const cards = await prisma.pipelineCard.findMany({
    where: { pipeline_id: oldId, deleted_at: null, entity_type: 'contact' },
    select: { id: true, entity_id: true, stage: true, amount: true, updated_at: true },
  })
  const ids = cards.map((c) => Number(c.entity_id)).filter((n) => Number.isInteger(n) && n > 0)
  const [contacts, enNuevo] = await Promise.all([
    prisma.contact.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true, empresa: true, email: true } }),
    prisma.pipelineCard.findMany({ where: { pipeline_id: newId, deleted_at: null, entity_id: { in: ids.map(String) } }, select: { entity_id: true } }),
  ])
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const yaEsta = new Set(enNuevo.map((c) => c.entity_id))
  const now = Date.now()
  return cards
    .map((c) => {
      const p = etapaPropuesta(c.stage)
      const contact = byId.get(Number(c.entity_id))
      const dias = Math.floor((now - c.updated_at.getTime()) / 86_400_000)
      return {
        card_id: c.id,
        nombre: contact?.nombre || contact?.email || 'Sin nombre',
        empresa: contact?.empresa || null,
        etapa_antigua: c.stage,
        etapa_nueva: p.to,
        etapa_nueva_label: STAGE_LABEL[p.to],
        importe: c.amount == null ? 0 : Number(c.amount),
        dias_sin_mover: dias,
        ya_cliente: p.yaCliente,
        sugerida: !p.yaCliente && p.to !== 'perdido' && dias <= 90 && !yaEsta.has(c.entity_id),
        ya_copiada: yaEsta.has(c.entity_id),
      }
    })
    .sort((a, b) => Number(b.sugerida) - Number(a.sugerida) || a.dias_sin_mover - b.dias_sin_mover)
}

/** Copia las tarjetas elegidas (con la etapa que diga el equipo). Devuelve cuántas se han creado. */
export async function copiarTarjetas(items: { card_id: string; to: VentasStageKey }[], by: string | null): Promise<number> {
  await ensureVentasTables()
  const oldId = await getGlobalPipelineId()
  if (!oldId) return 0
  let n = 0
  for (const it of items) {
    const old = await prisma.pipelineCard.findFirst({ where: { id: it.card_id, pipeline_id: oldId, deleted_at: null } })
    if (!old || old.entity_type !== 'contact') continue
    const { cardId, created } = await ensureCardForContact(Number(old.entity_id), it.to, { amount: old.amount == null ? null : Number(old.amount) })
    if (!created) continue
    await getPool().query(
      `INSERT INTO ventas_card_extra (card_id, copiada_de, updated_by) VALUES ($1,$2,$3)
       ON CONFLICT (card_id) DO UPDATE SET copiada_de = EXCLUDED.copiada_de, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [cardId, old.id, by]
    )
    n++
  }
  return n
}
