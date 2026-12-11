import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { listMcpServers } from '@/lib/retencion/mcp/store'
import { listModels, qaModel } from '@/lib/retencion/qa/llm'
import { listNormas } from '@/lib/retencion/qa/store'
import { countFuentes } from '@/lib/retencion/vigilancia/normas-store'
import { isRunning } from '@/lib/retencion/run-control'
import { dailyPdf, sendTestDigest, weeklyPdf } from '@/lib/retencion/vigilancia/delivery'
import { aclararNorma, deshacerCorreccion, marcarCorrecta } from '@/lib/retencion/vigilancia/correcciones'
import { isAllowedWhatsAppNumber } from '@/lib/whatsapp-agent/config'
import { findTeamMemberByPhone } from '@/lib/team-agent/identity'
import { sinDatosPersonales } from '@/lib/retencion/vigilancia/privacidad'
import { examenRevisorDe, lanzarExamenRevisor } from '@/lib/retencion/vigilancia/examen-revisor'
import { closeOrphans, remapProject, runVigilancia, stopVigilancia, todayMadrid, vigKey, yesterdayMadrid } from '@/lib/retencion/vigilancia/runner'
import { describePrograma, proximoParte } from '@/lib/retencion/vigilancia/programa'
import { getPrograma, getVigConfig, getVigRun, getWeekly, listConvReviews, listVigRuns, listWeekly, openTickets, saveVigConfig, savePrograma } from '@/lib/retencion/vigilancia/store'
import { experienciaSemana, lastWeekStart, runWeekly } from '@/lib/retencion/vigilancia/weekly'

/** Las cinco preguntas de la última semana: se recalculan solo cuando hay una revisión nueva. */
const semanaCache = new Map<string, { runId: string; value: Awaited<ReturnType<typeof experienciaSemana>> }>()

async function semanaDe(proyectoId: string, runs: Awaited<ReturnType<typeof listVigRuns>>) {
  const run = runs.find((r) => r.status === 'ok' && r.trigger !== 'prueba')
  if (!run) return null
  const hit = semanaCache.get(proyectoId)
  if (hit?.runId === run.id) return hit.value
  const value = await experienciaSemana(proyectoId, run.day)
  semanaCache.set(proyectoId, { runId: run.id, value })
  return value
}

/** Un id de OpenRouter: «proveedor/modelo» (con «:» y «~» opcionales). */
const modelId = z.string().trim().regex(/^~?[\w.-]+\/[\w.:-]+$/, 'Modelo no válido').max(120)

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  max_conversaciones: z.number().int().min(10).max(2000).optional(),
  /** null = volver al modelo por defecto */
  model: modelId.nullable().optional(),
  verificar: z.boolean().optional(),
  /** El parte de la mañana va a los socios */
  wa_socios: z.boolean().optional(),
  /** Números de WhatsApp que reciben el parte de este cliente (además o en vez de los socios) */
  wa_numeros: z.array(z.string().max(40)).max(20).optional(),
  /** Al terminar una revisión a mano o una prueba, también se manda su resultado por WhatsApp */
  wa_manual: z.boolean().optional(),
})

/** Cuándo se manda el parte (la misma programación para todos los clientes) */
const programaSchema = z.object({
  parte_activo: z.boolean().optional(),
  parte_modo: z.enum(['diaria', 'dias', 'cada_n']).optional(),
  parte_dias: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  parte_cada: z.number().int().min(2).max(30).optional(),
  parte_hora: z.string().regex(/^\d{1,2}:\d{1,2}$/).optional(),
  semanal_dia: z.number().int().min(1).max(7).optional(),
})

const postSchema = z.object({
  action: z.enum(['run', 'stop', 'map', 'weekly', 'test', 'wa_test', 'examen_revisor']),
  day: z.string().regex(/^(hoy|ayer|\d{4}-\d{2}-\d{2})$/).optional(),
  /** Solo para «test»: el modelo a probar y cuántas de las últimas conversaciones leer */
  model: modelId.optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  /** Solo para «test»: tope de gasto en dólares; la prueba se para sola al llegar */
  budget_usd: z.number().min(0.01).max(1000).optional(),
})

/** «Esto estaba bien», deshacerlo o escribir en la norma cuándo no es fallo */
const correccionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('corregir'),
    run_id: z.string().regex(/^\d+$/),
    fuente: z.string().min(1).max(80),
    conv_id: z.string().min(1).max(200),
    explicacion: z.string().max(600).optional(),
  }),
  z.object({ action: z.literal('deshacer_correccion'), correccion_id: z.string().regex(/^\d+$/) }),
  z.object({ action: z.literal('aclarar_norma'), codigo: z.string().min(1).max(40), aclaracion: z.string().trim().min(5, 'Explica en una frase cuándo no es fallo.').max(300) }),
])
const ACCIONES_CORRECCION = ['corregir', 'deshacer_correccion', 'aclarar_norma']

/**
 * Vigilancia del cliente.
 * GET: configuración, días revisados, informes semanales (?run=ID → sus conversaciones; ?pdf=dia:ID|semana:ID → el PDF).
 * ?modelos=1 → los modelos de OpenRouter con su precio (para elegir cuál lee las conversaciones).
 * PATCH: activar / tope / modelo / segunda lectura · PUT: cuándo se manda el parte (programa: cada día, días concretos o cada N días, y la hora; vale para todos los clientes) · POST {action}: run (day hoy|ayer|fecha), stop, map (volver a detectar el MCP),
 * weekly, wa_test (manda ya el último parte a los números del nodo WhatsApp), test (prueba con las últimas `limit` conversaciones y el `model` indicado; no cuenta para el semáforo ni el parte),
 * examen_revisor (diez conversaciones inventadas, cinco con un fallo escondido, para saber si el revisor acierta; en segundo plano),
 * corregir {run_id, fuente, conv_id, explicacion} («esto estaba bien»: rehace las cifras y el auditor aprende), deshacer_correccion {correccion_id}, aclarar_norma {codigo, aclaracion}.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    const proyectoId = String(req.query.id || '')
    if (!proyectoId) return res.status(400).json({ error: 'id requerido' })
    await assertProjectAccess(user, proyectoId, res)
    if (res.headersSent) return
    const eligible = await assertRetencionEligible(proyectoId)
    if (!eligible.ok) return res.status(eligible.status).json({ error: eligible.error })

    const respond = async (status = 200, extra: Record<string, unknown> = {}) => {
      await closeOrphans(proyectoId).catch(() => undefined)
      const [config, runs, weekly, servers, normas, programa] = await Promise.all([
        getVigConfig(proyectoId),
        listVigRuns(proyectoId),
        listWeekly(proyectoId),
        listMcpServers(proyectoId),
        listNormas(proyectoId),
        getPrograma(),
      ])
      const ahora = new Date()
      const [hh, mm] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ahora).split(':').map(Number)
      // Qué números pueden contestar al agente (los socios y el equipo); el resto solo recibe el parte
      const wa_numeros_info = await Promise.all(
        config.wa_numeros.map(async (numero) => ({ numero, puede_preguntar: isAllowedWhatsAppNumber(numero) || Boolean(await findTeamMemberByPhone(numero).catch(() => null)) }))
      )
      return res.status(status).json({
        config,
        programa,
        programa_texto: describePrograma(programa),
        proximo_parte: proximoParte(programa, todayMadrid(ahora), hh * 60 + mm),
        wa_numeros_info,
        runs,
        weekly,
        running: isRunning(vigKey(proyectoId)),
        mcp_connected: servers.filter((s) => s.estado === 'conectado').map((s) => s.nombre),
        normas_activas: normas.filter((n) => n.estado === 'activa').length,
        normas_fuentes: await countFuentes(proyectoId).catch(() => 0),
        tickets_ahora: await openTickets(proyectoId),
        experiencia_semana: await semanaDe(proyectoId, runs).catch(() => null),
        examen_revisor: await examenRevisorDe(proyectoId).catch(() => null),
        ...extra,
      })
    }

    if (req.method === 'GET') {
      const pdf = typeof req.query.pdf === 'string' ? req.query.pdf : ''
      if (pdf) {
        const [tipo, id] = pdf.split(':')
        // El del día lleva nombres, teléfonos y DNI (el semanal no)
        if (tipo !== 'semana' && user.role !== 'admin') return res.status(403).json({ error: 'El informe del día lleva datos personales: solo lo abren los administradores.' })
        const owner = tipo === 'semana' ? await getWeekly(id) : await getVigRun(id)
        if (!owner || owner.proyecto_id !== proyectoId) return res.status(404).json({ error: 'Informe no encontrado' })
        const file = tipo === 'semana' ? await weeklyPdf(id) : await dailyPdf(id)
        if (!file) return res.status(409).json({ error: 'El informe aún no ha terminado' })
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`)
        return res.status(200).send(file.buffer)
      }
      if (req.query.modelos) {
        const modelos = await listModels()
        return res.status(200).json({ modelos, por_defecto: qaModel() })
      }
      const runId = typeof req.query.run === 'string' ? req.query.run : ''
      if (runId) {
        const run = await getVigRun(runId)
        if (!run || run.proyecto_id !== proyectoId) return res.status(404).json({ error: 'Revisión no encontrada' })
        const convs = await listConvReviews(runId)
        return res.status(200).json({ run, convs: user.role === 'admin' ? convs : convs.map(sinDatosPersonales) })
      }
      return respond()
    }

    if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })

    if (req.method === 'PATCH') {
      const body = patchSchema.parse(req.body || {})
      await saveVigConfig(proyectoId, body)
      return respond()
    }

    if (req.method === 'PUT') {
      const body = programaSchema.parse(req.body || {})
      const cur = await getPrograma()
      // «Cada N días» cuenta desde hoy: el primero es hoy (si aún no ha pasado la hora) o dentro de N días
      const ancla = body.parte_modo === 'cada_n' && (cur.parte_modo !== 'cada_n' || (body.parte_cada != null && body.parte_cada !== cur.parte_cada)) ? { parte_ancla: todayMadrid() } : {}
      await savePrograma({ ...body, ...ancla })
      return respond()
    }

    if (req.method === 'POST' && ACCIONES_CORRECCION.includes(String(req.body?.action))) {
      const body = correccionSchema.parse(req.body)
      if (body.action === 'corregir') {
        const r = await marcarCorrecta({
          proyectoId,
          runId: body.run_id,
          fuente: body.fuente,
          convId: body.conv_id,
          explicacion: body.explicacion,
          autor: user.name || user.email,
        })
        semanaCache.delete(proyectoId)
        return respond(200, { conv: r.conv, sugerencias: r.sugerencias })
      }
      if (body.action === 'deshacer_correccion') {
        const r = await deshacerCorreccion(proyectoId, body.correccion_id)
        semanaCache.delete(proyectoId)
        return respond(200, { conv: r.conv })
      }
      return respond(200, { aclarada: await aclararNorma(proyectoId, body.codigo, body.aclaracion) })
    }

    if (req.method === 'POST') {
      const body = postSchema.parse(req.body || {})
      if (body.action === 'stop') {
        await stopVigilancia(proyectoId, user.name || user.email)
        return respond()
      }
      if (body.action === 'examen_revisor') {
        await lanzarExamenRevisor(proyectoId)
        return respond()
      }
      if (body.action === 'map') {
        const mapping = await remapProject(proyectoId)
        return respond(200, { mapping })
      }
      if (body.action === 'wa_test') {
        const r = await sendTestDigest(proyectoId)
        return respond(200, { wa_enviados: r.enviados, wa_fallos: r.fallos })
      }
      if (body.action === 'weekly') {
        const id = await runWeekly(proyectoId, lastWeekStart())
        if (!id) return respond(409, { error: 'Ya se está haciendo un informe semanal' })
        return respond(200, { weekly_id: id })
      }
      if (body.action === 'test') {
        const id = await runVigilancia(proyectoId, todayMadrid(), 'prueba', { model: body.model, limit: body.limit, budget_usd: body.budget_usd })
        if (!id) return respond(409, { error: 'Ya hay una revisión en marcha' })
        return respond(200, { run_id: id })
      }
      const day = !body.day || body.day === 'hoy' ? todayMadrid() : body.day === 'ayer' ? yesterdayMadrid() : body.day
      const id = await runVigilancia(proyectoId, day, 'manual')
      if (!id) return respond(409, { error: 'Ya hay una revisión en marcha' })
      return respond(200, { run_id: id })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    if (res.headersSent) return
    if (error instanceof ZodError) return res.status(400).json({ error: error.issues[0]?.message || 'Datos no válidos' })
    console.error('[retencion/vigilancia]', error)
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Error interno' })
  }
}
