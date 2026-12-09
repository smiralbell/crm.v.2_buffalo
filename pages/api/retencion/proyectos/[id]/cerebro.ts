import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { listMcpServers } from '@/lib/retencion/mcp/store'
import { query } from '@/lib/db'
import { brainFileName, brainToMarkdown } from '@/lib/retencion/qa/brain-doc'
import { upgradeBrain } from '@/lib/retencion/qa/brain-format'
import { ejecutarPruebaSuelta } from '@/lib/retencion/qa/prueba'
import { githubConfigured, localReposAllowed } from '@/lib/retencion/qa/repo-reader'
import { defaultRepo, estimateSpider, startSpider } from '@/lib/retencion/qa/spider'
import { addPregunta, deletePregunta, getBrainPublic, getBrainRow, listBrainDocs, listPreguntas, listSpiderLog, listSpiderRuns, requestSpiderStop, saveAutoConfig, saveBrainSources, setTourStep } from '@/lib/retencion/qa/store'
import { TOUR_STEPS, type TourStep } from '@/lib/retencion/qa/types'

const patchSchema = z.object({
  repo_source: z.string().max(500).nullish(),
  repo_branch: z.string().max(200).nullish(),
  tour_step: z.enum(TOUR_STEPS as [TourStep, ...TourStep[]]).optional(),
  /** Rastreo automático diario: activarlo y a qué hora (Madrid). */
  auto: z.object({ enabled: z.boolean().optional(), hour: z.number().int().min(0).max(23).optional() }).optional(),
})

const preguntaSchema = z.object({
  pregunta: z.string().trim().min(10, 'La pregunta es muy corta').max(500),
  esperada: z.string().trim().min(3, 'Escribe la respuesta correcta').max(1500),
})

/**
 * Cerebro del proyecto (calidad).
 * GET: estado y cerebro (?download=1 el cerebro como documento Markdown · ?estimate=1 coste estimado · ?docs=1 lo que se leyó · ?log=1&after=N registro del rastreo · ?preguntas=1 preguntas de control · ?historial=1 los últimos rastreos, nodo a nodo)
 * PATCH: repositorio, paso del tutorial y rastreo diario · POST {action:'start', completo?}: lanza la araña (solo lo nuevo, o todo con completo);
 * {action:'stop'} · {action:'pregunta_add'|'pregunta_del'} · {action:'prueba'}: examen del cerebro sin volver a rastrear.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    const proyectoId = String(req.query.id || '')
    if (!proyectoId) return res.status(400).json({ error: 'id requerido' })
    await assertProjectAccess(user, proyectoId, res)
    const eligible = await assertRetencionEligible(proyectoId)
    if (!eligible.ok) return res.status(eligible.status).json({ error: eligible.error })

    const respond = async (status = 200) => {
      const [brain, servers, repoDefault] = await Promise.all([
        getBrainPublic(proyectoId),
        listMcpServers(proyectoId),
        defaultRepo(proyectoId),
      ])
      return res.status(status).json({
        brain,
        sources: {
          repo_default: repoDefault,
          mcp_connected: servers.filter((s) => s.estado === 'conectado').map((s) => s.nombre),
          mcp_total: servers.length,
          local_repos: localReposAllowed(),
          github: githubConfigured(),
        },
      })
    }

    if (req.method === 'GET') {
      if (req.query.download) {
        const row = await getBrainRow(proyectoId)
        const brain = upgradeBrain(row.brain)
        if (!brain) return res.status(404).json({ error: 'Todavía no hay cerebro: lanza el rastreo primero.' })
        const proj = await query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId])
        const nombre = proj.rows[0]?.name || 'Proyecto'
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${brainFileName(nombre, row.version)}"`)
        return res.status(200).send(brainToMarkdown(brain, { proyecto: nombre, version: row.version }))
      }
      if (req.query.estimate) return res.status(200).json({ estimate: await estimateSpider(proyectoId) })
      if (req.query.docs) return res.status(200).json({ docs: await listBrainDocs(proyectoId) })
      if (req.query.historial) return res.status(200).json({ runs: await listSpiderRuns(proyectoId) })
      if (req.query.preguntas) return res.status(200).json({ preguntas: await listPreguntas(proyectoId) })
      if (req.query.log) {
        const row = await getBrainRow(proyectoId)
        const run = Number(req.query.run) > 0 ? Number(req.query.run) : row.run_seq
        const after = Math.max(0, Number(req.query.after) || 0)
        return res.status(200).json({ run_seq: run, running: row.status === 'running', log: run > 0 ? await listSpiderLog(proyectoId, run, after) : [] })
      }
      void import('@/lib/retencion/watch-scheduler')
        .then((m) => m.startRetencionWatchScheduler())
        .catch(() => undefined)
      return respond()
    }

    if (req.method === 'PATCH') {
      const body = patchSchema.parse(req.body || {})
      const touchesSources = body.repo_source !== undefined || body.repo_branch !== undefined || body.auto !== undefined
      if (touchesSources && user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })
      if (body.repo_source !== undefined || body.repo_branch !== undefined) await saveBrainSources(proyectoId, body)
      if (body.auto) await saveAutoConfig(proyectoId, body.auto)
      if (body.tour_step) await setTourStep(proyectoId, body.tour_step)
      return respond()
    }

    if (req.method === 'POST') {
      if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })
      const { action, completo } = (req.body || {}) as { action?: string; completo?: boolean }
      if (action === 'stop') {
        await requestSpiderStop(proyectoId)
        return respond()
      }
      if (action === 'pregunta_add') {
        const p = preguntaSchema.parse(req.body || {})
        return res.status(201).json({ pregunta: await addPregunta(proyectoId, { ...p, origen: 'manual' }) })
      }
      if (action === 'pregunta_del') {
        const id = String((req.body || {}).id || '')
        if (!id) return res.status(400).json({ error: 'id requerido' })
        await deletePregunta(proyectoId, id)
        return res.status(200).json({ ok: true })
      }
      if (action === 'prueba') {
        try {
          return res.status(200).json({ prueba: await ejecutarPruebaSuelta(proyectoId) })
        } catch (e) {
          return res.status(409).json({ error: e instanceof Error ? e.message : 'No se pudo hacer el examen' })
        }
      }
      if (action !== 'start') return res.status(400).json({ error: 'action no válida' })
      // Por defecto solo lo nuevo desde la última versión; «completo» lo vuelve a leer todo.
      const started = await startSpider(proyectoId, completo === true ? 'completo' : 'auto')
      if (!started) return res.status(409).json({ error: 'Ya hay un rastreo en marcha' })
      return respond(202)
    }

    res.setHeader('Allow', 'GET, PATCH, POST')
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    if (res.headersSent) return
    if (e instanceof ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Datos no válidos' })
    return res.status(500).json({ error: e instanceof Error ? e.message : 'Error' })
  }
}
