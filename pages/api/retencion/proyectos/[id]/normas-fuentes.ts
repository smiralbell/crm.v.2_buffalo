import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { listNormas } from '@/lib/retencion/qa/store'
import { buscarCambios, getCambiosRepo, setCambiosRepo } from '@/lib/retencion/vigilancia/cambios-sync'
import { paraLeer, prefilter } from '@/lib/retencion/vigilancia/normas-filtro'
import {
  addManualFuente,
  addTareaFuentes,
  descartarPropuesta,
  latestUnif,
  listFuentes,
  listPropuestasPendientes,
  listRefs,
  listUnif,
  pasarPropuestasAlFiltro,
  listTareasDisponibles,
  removeFuente,
  removeRef,
  setFuenteIncluida,
} from '@/lib/retencion/vigilancia/normas-store'
import { decideUnifItem, resolverChoque, runUnify, stopUnify } from '@/lib/retencion/vigilancia/normas-unify'

const decision = z.enum(['norma', 'referencia', 'descartada', 'retirada'])

const postSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('manual'), titulo: z.string().trim().max(300).default(''), texto: z.string().trim().min(3, 'Escribe algo').max(200_000) }),
  z.object({ action: z.literal('tareas'), ids: z.union([z.literal('todas'), z.array(z.string().max(80)).min(1).max(1000)]) }),
  z.object({ action: z.literal('quitar'), id: z.string().max(40) }),
  z.object({ action: z.literal('incluir'), id: z.string().max(40), incluida: z.boolean() }),
  z.object({ action: z.literal('unificar'), modo: z.enum(['fuentes', 'todas', 'cambios']).default('fuentes') }),
  /** Lee la carpeta de cambios del repositorio */
  z.object({ action: z.literal('buscar_cambios') }),
  /** Revisión diaria, hora y carpeta (vacía = se busca sola) */
  z.object({ action: z.literal('config_cambios'), auto: z.boolean().optional(), hora: z.number().int().min(0).max(23).optional(), carpeta: z.string().trim().max(200).nullable().optional() }),
  /** Una contradicción: vale lo nuevo, lo anterior o las dos */
  z.object({ action: z.literal('resolver'), unif_id: z.string().max(40), item_id: z.string().max(60), eleccion: z.enum(['nueva', 'anterior', 'las_dos']), regla: z.string().trim().max(600).optional() }),
  z.object({ action: z.literal('parar') }),
  /** Pasa al filtro lo que el cerebro, Vigilancia y los tickets proponen como norma */
  z.object({ action: z.literal('pasar_propuestas') }),
  z.object({ action: z.literal('descartar_propuesta'), id: z.string().max(40) }),
  z.object({ action: z.literal('decidir'), unif_id: z.string().max(40), item_id: z.string().max(60), decision, regla: z.string().trim().max(600).optional() }),
  z.object({ action: z.literal('decidir_todas'), unif_id: z.string().max(40), tipo: z.enum(['norma', 'referencia', 'descartar', 'retirar', 'sin_cambios']), decision }),
  z.object({ action: z.literal('quitar_referencia'), id: z.string().max(40) }),
])

/**
 * Fuentes de las normas de la Vigilancia: tareas del proyecto, cambios del repositorio y texto a mano, el filtro previo,
 * la unificación con IA (solo lo nuevo, o revisando también las normas activas) y la decisión de cada punto (norma, referencia, descartar o retirar).
 * GET → todo (con ?tareas=1, además las tareas del proyecto para elegir; con ?historial=1, las últimas ejecuciones del filtro con lo que dio cada paso). POST {action} → cambios (solo administradores).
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
      const [fuentes, unif, refs, normas, props, cambios] = await Promise.all([
        listFuentes(proyectoId),
        latestUnif(proyectoId),
        listRefs(proyectoId),
        listNormas(proyectoId),
        listPropuestasPendientes(proyectoId),
        getCambiosRepo(proyectoId),
      ])
      const pf = prefilter(paraLeer(fuentes))
      return res.status(status).json({
        fuentes,
        filtro: {
          usadas: pf.usadas.length,
          caracteres: pf.caracteres,
          repetidas: pf.repetidas,
          vacias: pf.vacias,
          recortadas: pf.recortadas,
          fuera: pf.fuera,
        },
        unif,
        referencias: refs,
        normas_activas: normas.filter((n) => n.estado === 'activa').length,
        propuestas: props.lista,
        propuestas_pendientes: props.total,
        cambios,
        ...extra,
      })
    }

    if (req.method === 'GET') {
      if (req.query.historial) return res.status(200).json({ runs: await listUnif(proyectoId) })
      if (req.query.tareas) return respond(200, { tareas: await listTareasDisponibles(proyectoId) })
      return respond()
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })
    const body = postSchema.parse(req.body || {})

    switch (body.action) {
      case 'manual':
        await addManualFuente(proyectoId, body.titulo || body.texto.split('\n')[0].slice(0, 80), body.texto)
        return respond()
      case 'tareas': {
        const n = await addTareaFuentes(proyectoId, body.ids)
        return respond(200, { added: n })
      }
      case 'quitar':
        await removeFuente(proyectoId, body.id)
        return respond()
      case 'incluir':
        await setFuenteIncluida(proyectoId, body.id, body.incluida)
        return respond()
      case 'unificar': {
        const id = await runUnify(proyectoId, body.modo)
        if (!id) return respond(409, { error: 'Ya se está unificando' })
        return respond()
      }
      case 'buscar_cambios': {
        const r = await buscarCambios(proyectoId)
        return respond(200, { busqueda: r })
      }
      case 'config_cambios':
        await setCambiosRepo(proyectoId, { auto: body.auto, hora: body.hora, carpeta: body.carpeta })
        return respond()
      case 'resolver':
        await resolverChoque(proyectoId, body.unif_id, body.item_id, body.eleccion, body.regla)
        return respond()
      case 'pasar_propuestas': {
        const r = await pasarPropuestasAlFiltro(proyectoId)
        return respond(200, { pasadas: r.pasadas, descartadas: r.descartadas })
      }
      case 'descartar_propuesta':
        await descartarPropuesta(proyectoId, body.id)
        return respond()
      case 'parar':
        await stopUnify(proyectoId)
        return respond()
      case 'decidir':
        await decideUnifItem(proyectoId, body.unif_id, body.item_id, body.decision, body.regla)
        return respond()
      case 'decidir_todas': {
        const run = await latestUnif(proyectoId)
        if (!run || run.id !== body.unif_id) return respond(404, { error: 'Unificación no encontrada' })
        // De uno en uno: cada norma recibe su código en orden
        const grupo = (i: (typeof run.items)[number]) =>
          body.tipo === 'retirar' ? i.accion === 'retirar' : body.tipo === 'sin_cambios' ? i.accion === 'ya_existe' : i.tipo === body.tipo && i.accion !== 'retirar' && i.accion !== 'ya_existe'
        // Las que contradicen algo no se aprueban en bloque: hay que decidirlas una a una
        for (const it of run.items.filter((i) => i.decision === 'pendiente' && !i.choques?.length && grupo(i))) {
          await decideUnifItem(proyectoId, run.id, it.id, body.decision)
        }
        return respond()
      }
      case 'quitar_referencia':
        await removeRef(proyectoId, body.id)
        return respond()
    }
  } catch (error) {
    if (res.headersSent) return
    if (error instanceof ZodError) return res.status(400).json({ error: error.issues[0]?.message || 'Datos no válidos' })
    console.error('[retencion/normas-fuentes]', error)
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Error interno' })
  }
}
