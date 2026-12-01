import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { isValidConfiguradorConfig, parseConfiguradorConfig } from '@/lib/engranaje5/map-config'
import { syncProyectoFromLead } from '@/lib/engranaje5/sync-proyecto'

/**
 * Alta de un proyecto desde el CRM (Proyectos → «Nuevo proyecto» o desde la ficha del lead).
 * Pasar a proyecto = el lead es cliente: el proyecto queda en Gestión de proyectos (en desarrollo),
 * el lead pasa a «activo» y su tarjeta del embudo global a EN DESARROLLO.
 */

import { PROJECT_SERVICE_TYPES } from '@/lib/gestion-proyecto/start-project.types'
export { PROJECT_SERVICE_TYPES }

const money = z
  .union([z.number(), z.string()])
  .nullable()
  .optional()
  .transform((v) => (v === '' || v == null ? null : Number(v)))
  .refine((v) => v == null || (Number.isFinite(v) && v >= 0), 'Importe inválido')

export const startProjectInput = z.object({
  lead_id: z.number().int().positive(),
  name: z.string().trim().max(200).optional(),
  service_type: z.enum(PROJECT_SERVICE_TYPES.map((s) => s.id) as unknown as ['voice_agent', ...string[]]),
  setup_fee_eur: money,
  monthly_fee_eur: money,
})

export type StartProjectInput = z.infer<typeof startProjectInput>

export async function startProjectForLead(input: StartProjectInput): Promise<{ id: string; created: boolean }> {
  const lead = await prisma.lead.findUnique({
    where: { id: input.lead_id },
    include: { contact: { select: { nombre: true, empresa: true } } },
  })
  if (!lead) throw new Error('Lead no encontrado')

  const name = input.name?.trim() || lead.contact?.empresa || lead.contact?.nombre || `Proyecto lead #${lead.id}`
  const setup = input.setup_fee_eur && input.setup_fee_eur > 0 ? input.setup_fee_eur : null
  const existing = await prisma.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM proyectos WHERE lead_id = ${lead.id} LIMIT 1`

  // Sin configuración del configurador: una mínima con lo que se ha rellenado aquí
  const current = parseConfiguradorConfig(lead.configuracion)
  const usable = isValidConfiguradorConfig(current, { fallbackName: name, setupFee: setup })
  const cfg = usable
    ? { ...current, ...(input.name ? { title: name } : {}), ...(current?.mode === 'custom' ? { service_type: input.service_type } : {}) }
    : {
        mode: 'custom',
        title: name,
        service_type: input.service_type,
        ...(setup ? { setup_total_eur: setup } : {}),
        project_context: 'Proyecto dado de alta desde el CRM.',
      }
  const configuracion = JSON.stringify(cfg)
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      configuracion,
      ...(setup != null && lead.valor == null ? { valor: setup } : {}),
      // Pasar a proyecto = cliente
      ...(lead.estado !== 'activo' && lead.estado !== 'cerrado' ? { estado: 'activo' } : {}),
    },
  })

  const sync = await syncProyectoFromLead({
    leadId: lead.id,
    configuracion,
    setupFee: setup,
    monthlyFee: input.monthly_fee_eur ?? null,
    leadEstado: 'nuevo', // en desarrollo (no «en producción»)
  })
  if (sync.skipped) throw new Error(`No se pudo crear el proyecto (${sync.reason})`)

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE proyectos SET
      es_buffalo = TRUE,
      name = ${name},
      service_type = ${input.service_type},
      status = CASE WHEN status IN ('churned', 'done') OR ${!existing[0]} THEN 'development' ELSE status END,
      launched_at = COALESCE(launched_at, CURRENT_DATE),
      fecha_inicio_real = COALESCE(fecha_inicio_real, CURRENT_DATE),
      updated_at = NOW()
    WHERE lead_id = ${lead.id}
    RETURNING id::text AS id
  `
  if (!rows[0]) throw new Error('No se pudo crear el proyecto')

  try {
    const { advanceLeadOnGlobalPipeline } = await import('@/lib/pipelines/onboarding-global')
    await advanceLeadOnGlobalPipeline(lead.id, 'onboarding_recibido', { amount: setup })
  } catch (e) {
    console.error('[start-project] embudo global', e)
  }
  try {
    const { logCrmActivity } = await import('@/lib/crm/activities')
    await logCrmActivity({ contactId: lead.contact_id, leadId: lead.id, kind: 'onboarding', title: 'Pasa a proyecto: ya es cliente', body: name, meta: { proyecto_id: rows[0].id, service_type: input.service_type } })
  } catch (e) {
    console.error('[start-project] actividad', e)
  }
  return { id: rows[0].id, created: !existing[0] }
}
