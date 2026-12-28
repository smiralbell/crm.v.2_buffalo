import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { prisma } from '@/lib/prisma'
import { getAccessibleProjectIds, getDevelopersByProjectIds } from '@/lib/project-access'
import { INTERNAL_PROJECT_ID } from '@/lib/gestion-proyecto/internal-project'
import { getInternalProjectSummary } from '@/lib/gestion-proyecto/internal-project-db'
import { z } from 'zod'
import { startProjectForLead, startProjectInput } from '@/lib/gestion-proyecto/start-project'

type ProyectoRow = {
  id: string
  name: string
  status: string
  service_type: string
  config_ref: string | null
  lead_id: number | null
  contact_id: number | null
  updated_at: Date
  setup_fee_eur: number | null
  monthly_fee_eur: number | null
}

/**
 * Solo proyectos Buffalo en marcha: vienen de Onboarding (lead_id)
 * y marcados con es_buffalo = true. El proyecto interno de la empresa va aparte, en `interno`.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // POST { lead_id, name?, service_type, setup_fee_eur?, monthly_fee_eur? } → pasa el lead a proyecto (ya es cliente)
  if (req.method === 'POST') {
    try {
      const user = await requireAuthAPI(req, res)
      if (!canSeeClientPrices(user.role)) return res.status(403).json({ error: 'Solo administración puede crear proyectos' })
    } catch {
      return
    }
    try {
      return res.status(201).json(await startProjectForLead(startProjectInput.parse(req.body)))
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
      console.error('[api/gestion-proyecto/proyectos POST]', err)
      return res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo crear el proyecto' })
    }
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const user = await requireAuthAPI(req, res)
    const accessibleIds = await getAccessibleProjectIds(user)

    // Solo los que Onboarding tiene configurados y puestos en marcha
    let proyectos: ProyectoRow[]
    if (accessibleIds === null) {
      proyectos = await prisma.$queryRaw<ProyectoRow[]>`
        SELECT p.id, p.name, p.status, p.service_type, p.config_ref,
               p.lead_id, p.contact_id, p.updated_at,
               p.setup_fee_eur::float8 AS setup_fee_eur,
               p.monthly_fee_eur::float8 AS monthly_fee_eur
        FROM proyectos p
        INNER JOIN leads l ON l.id = p.lead_id
        WHERE p.es_buffalo = TRUE
          AND p.status IN ('development', 'active', 'paused', 'done')
          AND l.configuracion IS NOT NULL
          AND l.configuracion <> ''
        ORDER BY p.updated_at DESC
      `
    } else if (accessibleIds.length === 0) {
      proyectos = []
    } else {
      proyectos = await prisma.$queryRaw<ProyectoRow[]>`
        SELECT p.id, p.name, p.status, p.service_type, p.config_ref,
               p.lead_id, p.contact_id, p.updated_at,
               p.setup_fee_eur::float8 AS setup_fee_eur,
               p.monthly_fee_eur::float8 AS monthly_fee_eur
        FROM proyectos p
        INNER JOIN leads l ON l.id = p.lead_id
        WHERE p.es_buffalo = TRUE
          AND p.status IN ('development', 'active', 'paused', 'done')
          AND l.configuracion IS NOT NULL
          AND l.configuracion <> ''
          AND p.id = ANY(${accessibleIds}::uuid[])
        ORDER BY p.updated_at DESC
      `
    }

    const leadIds = proyectos.map((p) => p.lead_id).filter((id): id is number => id != null)

    const leads = leadIds.length
      ? await prisma.lead.findMany({
          where: { id: { in: leadIds } },
          include: {
            contact: {
              select: { id: true, nombre: true, email: true, empresa: true },
            },
          },
        })
      : []

    const leadMap = new Map(leads.map((l) => [l.id, l]))

    // Solo proyectos cuyo lead de onboarding sigue existiendo
    const withOnboarding = proyectos.filter((p) => p.lead_id != null && leadMap.has(p.lead_id))

    const projectIds = withOnboarding.map((p) => p.id)
    let taskCounts: Record<
      string,
      { pending: number; in_progress: number; buffalo_validation: number; done: number }
    > = {}
    const devMap = await getDevelopersByProjectIds(projectIds)

    if (projectIds.length > 0) {
      try {
        const counts = await prisma.$queryRaw<
          { project_id: string; status: string; count: string | number }[]
        >`
          SELECT project_id, status, COUNT(*)::int AS count
          FROM project_dev_tasks
          WHERE project_id = ANY(${projectIds}::uuid[])
          GROUP BY project_id, status
        `
        for (const row of counts) {
          if (!taskCounts[row.project_id]) {
            taskCounts[row.project_id] = {
              pending: 0,
              in_progress: 0,
              buffalo_validation: 0,
              done: 0,
            }
          }
          const status = row.status as
            | 'pending'
            | 'in_progress'
            | 'buffalo_validation'
            | 'done'
          if (status in taskCounts[row.project_id]) {
            taskCounts[row.project_id][status] = Number(row.count)
          }
        }
      } catch {
        taskCounts = {}
      }
    }

    const projectRows = withOnboarding.map((p) => {
      const lead = leadMap.get(p.lead_id as number)!

      return {
        kind: 'project' as const,
        id: p.id,
        name: p.name,
        status: p.status,
        service_type: p.service_type,
        config_ref: p.config_ref,
        lead_id: p.lead_id,
        updated_at:
          p.updated_at instanceof Date ? p.updated_at.toISOString() : String(p.updated_at),
        contact: lead.contact,
        task_counts: taskCounts[p.id] || {
          pending: 0,
          in_progress: 0,
          buffalo_validation: 0,
          done: 0,
        },
        developers: devMap[p.id] || [],
      }
    })

    const merged = [...projectRows].sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    )

    const setupTotal = withOnboarding.reduce(
      (sum, p) => sum + (Number(p.setup_fee_eur) || 0),
      0
    )
    const monthlyTotal = withOnboarding.reduce(
      (sum, p) => sum + (Number(p.monthly_fee_eur) || 0),
      0
    )

    const hidePrices = !canSeeClientPrices(user.role)
    const seesInternal = accessibleIds === null || accessibleIds.includes(INTERNAL_PROJECT_ID)

    return res.status(200).json({
      proyectos: merged,
      // Lo de la propia empresa: ni es cliente ni tiene importe, no cuenta en los totales
      interno: seesInternal ? await getInternalProjectSummary() : null,
      total: merged.length,
      // Precios de cliente: nunca a developers ni project managers.
      money: hidePrices
        ? null
        : {
            setup_total_eur: Math.round(setupTotal * 100) / 100,
            monthly_total_eur: Math.round(monthlyTotal * 100) / 100,
            projects_count: withOnboarding.length,
          },
    })
  } catch (error) {
    if (error instanceof Error && ['No session', 'Invalid session'].includes(error.message)) {
      return
    }
    const msg = error instanceof Error ? error.message : 'Error interno'
    console.error('[gestion-proyecto/proyectos]', error)
    return res.status(500).json({ error: msg })
  }
}
