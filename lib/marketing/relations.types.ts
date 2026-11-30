/** Relaciones (referidos, partners, eventos y ponencias): tipos y cálculos puros. */

export type RelationKind = 'referido' | 'partner' | 'evento' | 'ponencia'

export const RELATION_KINDS: { id: RelationKind; label: string; color: string }[] = [
  { id: 'referido', label: 'Referidos', color: '#D97706' },
  { id: 'partner', label: 'Partners', color: '#7c3aed' },
  { id: 'evento', label: 'Eventos', color: '#0891b2' },
  { id: 'ponencia', label: 'Ponencias', color: '#0f766e' },
]

/** Tipo de relación a partir del origen del lead (texto libre) y su canal. */
export function relationKind(origen: string | null | undefined, channel: 'referral' | 'event'): RelationKind {
  const o = (origen || '').toLowerCase()
  if (o.includes('partner') || o.includes('socio') || o.includes('alianza')) return 'partner'
  if (o.includes('ponencia') || o.includes('charla') || o.includes('webinar')) return 'ponencia'
  if (channel === 'event' || o.includes('evento') || o.includes('feria')) return 'evento'
  return 'referido'
}

export type RelationStage = 'nuevo' | 'reunion' | 'propuesta' | 'ganado' | 'perdido'

export const RELATION_STAGES: { id: RelationStage; label: string; color: string }[] = [
  { id: 'nuevo', label: 'Sin reunión todavía', color: '#9CA3AF' },
  { id: 'reunion', label: 'En reunión', color: '#7c3aed' },
  { id: 'propuesta', label: 'Propuesta / negociando', color: '#2563eb' },
  { id: 'ganado', label: 'Cliente', color: '#059669' },
  { id: 'perdido', label: 'Perdido', color: '#dc2626' },
]

/** En qué punto está un lead, con su estado y si su tarjeta está en la columna de reunión. */
export function relationStage(estado: string | null | undefined, enReunion: boolean): RelationStage {
  if (estado === 'cerrado' || estado === 'activo') return 'ganado'
  if (estado === 'perdido') return 'perdido'
  if (estado === 'propuesta' || estado === 'negociando') return 'propuesta'
  if (enReunion || estado === 'reunion') return 'reunion'
  return 'nuevo'
}

export type RelationLead = {
  id: number
  name: string
  empresa: string | null
  origen: string | null
  kind: RelationKind
  stage: RelationStage
  estado: string | null
  channel: 'referral' | 'event'
  channel_label: string
  created_at: string
}

export type RelationsSummary = { leads: number; reuniones: number; avanzados: number; ganados: number; conversion_pct: number | null }

export function summarize(leads: RelationLead[]): RelationsSummary {
  const reuniones = leads.filter((l) => l.stage === 'reunion' || l.stage === 'propuesta' || l.stage === 'ganado').length
  const avanzados = leads.filter((l) => l.stage === 'propuesta' || l.stage === 'ganado').length
  const ganados = leads.filter((l) => l.stage === 'ganado').length
  return { leads: leads.length, reuniones, avanzados, ganados, conversion_pct: leads.length ? Math.round((ganados / leads.length) * 1000) / 10 : null }
}

export type RelationsData = {
  range: { since: string; until: string }
  summary: RelationsSummary
  prev: RelationsSummary
  leads: RelationLead[]
  by_kind: { id: RelationKind; label: string; color: string; leads: number; ganados: number }[]
  by_stage: { id: RelationStage; label: string; color: string; leads: number }[]
}

export function buildRelations(range: { since: string; until: string }, leads: RelationLead[], prevLeads: RelationLead[]): RelationsData {
  return {
    range,
    summary: summarize(leads),
    prev: summarize(prevLeads),
    leads: leads.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)),
    by_kind: RELATION_KINDS.map((k) => ({ ...k, leads: leads.filter((l) => l.kind === k.id).length, ganados: leads.filter((l) => l.kind === k.id && l.stage === 'ganado').length })),
    by_stage: RELATION_STAGES.map((s) => ({ ...s, leads: leads.filter((l) => l.stage === s.id).length })),
  }
}
