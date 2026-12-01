import { prisma } from '@/lib/prisma'
import { loadClientStarts } from '@/lib/clients/client-starts'
import { loadScheduledLeadIds } from '@/lib/leads/analytics'
import { CHANNEL_LABELS, type ChannelKey } from '@/lib/leads/analytics.types'
import { normalizeChannel } from '@/lib/leads/channel-normalize'
import { loadAttributionChannels } from '@/lib/marketing/attribution'
import { normalizeRange, type DateRange } from '@/lib/marketing/date-range'
import { buildRelations, relationKind, relationStage, type RelationLead, type RelationsData } from '@/lib/marketing/relations.types'

/** Relaciones en unas fechas: leads con canal referido/partner o evento/ponencia, y el mismo número de días justo antes para comparar. */
export async function getRelations(rangeIn: DateRange): Promise<RelationsData> {
  const range = normalizeRange(rangeIn)
  const [ys, ms, ds] = range.since.split('-').map(Number)
  const [yu, mu, du] = range.until.split('-').map(Number)
  const start = new Date(ys, ms - 1, ds)
  const end = new Date(yu, mu - 1, du + 1)
  const prevStart = new Date(start.getTime() - (end.getTime() - start.getTime()))

  const [rows, attributed, scheduled, clients] = await Promise.all([
    prisma.lead.findMany({
      where: { created_at: { gte: prevStart, lt: end } },
      select: { id: true, origen_principal: true, estado: true, created_at: true, contact: { select: { nombre: true, email: true, empresa: true } } },
    }),
    loadAttributionChannels().catch(() => new Map<number, ChannelKey>()),
    loadScheduledLeadIds().catch(() => new Set<number>()),
    // Con proyecto en marcha o firmado ya es cliente
    loadClientStarts().catch(() => new Map<number, number>()),
  ])

  const cur: RelationLead[] = []
  const prev: RelationLead[] = []
  for (const l of rows) {
    const ch = attributed.get(l.id) ?? normalizeChannel(l.origen_principal)
    if (ch !== 'referral' && ch !== 'event') continue
    const created = l.created_at ?? new Date()
    const item: RelationLead = {
      id: l.id,
      name: l.contact?.nombre || l.contact?.email || `Lead #${l.id}`,
      empresa: l.contact?.empresa || null,
      origen: l.origen_principal ?? null,
      kind: relationKind(l.origen_principal, ch),
      stage: clients.has(l.id) ? 'ganado' : relationStage(l.estado, scheduled.has(l.id)),
      estado: l.estado ?? null,
      channel: ch,
      channel_label: CHANNEL_LABELS[ch],
      created_at: created.toISOString(),
    }
    ;(created >= start ? cur : prev).push(item)
  }
  return buildRelations(range, cur, prev)
}
