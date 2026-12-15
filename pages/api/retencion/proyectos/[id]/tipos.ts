import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { query } from '@/lib/db'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { qaModel } from '@/lib/retencion/qa/llm'
import { projectConnections } from '@/lib/retencion/vigilancia/census'
import { manualDeProyecto } from '@/lib/retencion/vigilancia/manual'
import { getVigConfig } from '@/lib/retencion/vigilancia/store'
import { ES_MES, casosDelTipo, convsDeMes, datosDelMes, mesActual } from '@/lib/retencion/vigilancia/tipos-mes'
import { excelDelMes, nombreExcel } from '@/lib/retencion/vigilancia/tipos-excel'
import { lanzarInformeMes, type InformeMes } from '@/lib/retencion/vigilancia/tipos-informe'
import { consolidarTipos, pedirSolo, sugerirInstruccion } from '@/lib/retencion/vigilancia/tipos-run'
import { createTipo, fusionarTipo, getTipo, setEstadoTipo, setTipoManual, updateTipo } from '@/lib/retencion/vigilancia/tipos-store'

const id = z.string().regex(/^\d+$/)
const texto = (max: number) => z.string().max(max)

const postSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('crear'), nombre: z.string().trim().min(2, 'Ponle un nombre al tipo.').max(80), descripcion: texto(400).optional(), instruccion: texto(1500).optional() }),
  z.object({ action: z.literal('editar'), id, nombre: z.string().trim().min(2).max(80).optional(), descripcion: texto(400).optional(), instruccion: texto(1500).optional() }),
  z.object({ action: z.literal('confirmar'), id }),
  z.object({ action: z.literal('fusionar'), id, en: id }),
  z.object({ action: z.literal('archivar'), id }),
  z.object({ action: z.literal('restaurar'), id }),
  z.object({ action: z.literal('mover'), fuente: z.string().min(1).max(80), conv_id: z.string().min(1).max(200), tipo_id: id.nullable() }),
  z.object({ action: z.literal('ordenar'), mes: z.string().regex(ES_MES) }),
  z.object({ action: z.literal('informe'), mes: z.string().regex(ES_MES) }),
  z.object({ action: z.literal('sugerir'), id }),
])

/**
 * Tipos de consulta del cliente y análisis del mes.
 * GET ?mes=AAAA-MM → el mes por tipo (sin IA: son cuentas) · ?mes=AAAA-MM&excel=1 → el Excel (solo administradores, sin datos personales).
 * POST {action}: crear, editar (nombre, descripción, instrucción), confirmar (una instrucción propuesta), fusionar {id, en}, archivar, restaurar,
 * mover {fuente, conv_id, tipo_id} (cambiar a mano el tipo de una conversación), ordenar {mes} (unir los nombres que la IA puso con los tipos),
 * informe {mes} (la lectura de la IA del mes, en segundo plano), sugerir {id} (propone una instrucción; no la guarda).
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
    const admin = user.role === 'admin'
    const cliente = async () => (await query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId])).rows[0]?.name || 'Cliente'

    const mesDe = (v: unknown) => {
      const m = typeof v === 'string' && v ? v : mesActual()
      if (!ES_MES.test(m)) throw new ZodError([{ code: 'custom', path: ['mes'], message: 'El mes tiene que ser AAAA-MM.' }])
      return m
    }

    if (req.method === 'GET') {
      const mes = mesDe(req.query.mes)
      const datos = await datosDelMes(proyectoId, mes)
      const informe = (datos.informe?.status === 'ok' ? (datos.informe.output as InformeMes | null) : null) ?? null
      if (req.query.excel) {
        if (!admin) return res.status(403).json({ error: 'Solo administradores' })
        const nombre = await cliente()
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        res.setHeader('Content-Disposition', `attachment; filename="${nombreExcel(nombre, mes)}"`)
        return res.status(200).send(excelDelMes(nombre, datos, informe))
      }
      // Quien no es administrador ve los números, pero no puede abrir las conversaciones (sus ids pueden ser teléfonos)
      const filas = admin ? datos.filas : datos.filas.map((f) => ({ ...f, ejemplos: f.ejemplos.map((e) => ({ ...e, conv_id: '', run_id: '' })) }))
      const global = admin ? datos.global : { ...datos.global, ejemplos: datos.global.ejemplos.map((e) => ({ ...e, conv_id: '', run_id: '' })) }
      return res.status(200).json({ ...datos, filas, global, cliente: await cliente(), admin })
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
    if (!admin) return res.status(403).json({ error: 'Solo administradores' })
    const body = postSchema.parse(req.body || {})

    switch (body.action) {
      case 'crear': {
        const t = await createTipo(proyectoId, { nombre: body.nombre, descripcion: body.descripcion, instruccion: body.instruccion, instruccion_ok: Boolean(body.instruccion?.trim()), origen: 'manual' })
        return res.status(200).json({ tipo: t })
      }
      case 'editar': {
        const t = await updateTipo(proyectoId, body.id, { nombre: body.nombre, descripcion: body.descripcion, instruccion: body.instruccion })
        return res.status(200).json({ tipo: t })
      }
      case 'confirmar': {
        const cur = await getTipo(proyectoId, body.id)
        if (!cur) return res.status(404).json({ error: 'Ese tipo no existe.' })
        if (!cur.instruccion.trim()) return res.status(400).json({ error: 'Ese tipo no tiene ninguna instrucción que confirmar.' })
        return res.status(200).json({ tipo: await updateTipo(proyectoId, body.id, { instruccion_ok: true }) })
      }
      case 'fusionar':
        await fusionarTipo(proyectoId, body.id, body.en)
        return res.status(200).json({ ok: true })
      case 'archivar':
        await setEstadoTipo(proyectoId, body.id, 'archivado')
        return res.status(200).json({ ok: true })
      case 'restaurar':
        await setEstadoTipo(proyectoId, body.id, 'activo')
        return res.status(200).json({ ok: true })
      case 'mover':
        await setTipoManual(proyectoId, body.fuente, body.conv_id, body.tipo_id, user.name || user.email)
        return res.status(200).json({ ok: true })
      case 'ordenar': {
        const model = (await getVigConfig(proyectoId).catch(() => null))?.model || qaModel()
        const r = await consolidarTipos(proyectoId, await convsDeMes(proyectoId, body.mes), pedirSolo(model))
        return res.status(200).json(r)
      }
      case 'informe': {
        const ok = await lanzarInformeMes(proyectoId, body.mes)
        if (!ok) return res.status(409).json({ error: 'Ya se está haciendo la lectura de ese mes.' })
        return res.status(200).json({ ok: true })
      }
      case 'sugerir': {
        const tipo = await getTipo(proyectoId, body.id)
        if (!tipo) return res.status(404).json({ error: 'Ese tipo no existe.' })
        const model = (await getVigConfig(proyectoId).catch(() => null))?.model || qaModel()
        const conns = await projectConnections(proyectoId)
        const manual = conns.length ? await manualDeProyecto(conns).catch(() => null) : null
        const r = await sugerirInstruccion({ tipo, manual: manual?.texto ?? null, casos: await casosDelTipo(proyectoId, body.id), pedir: pedirSolo(model) })
        if (!r) return res.status(502).json({ error: 'La IA no pudo proponer una instrucción. Inténtalo otra vez.' })
        return res.status(200).json(r)
      }
    }
  } catch (error) {
    if (res.headersSent) return
    if (error instanceof ZodError) return res.status(400).json({ error: error.issues[0]?.message || 'Datos no válidos' })
    const msg = error instanceof Error ? error.message : 'Error interno'
    // Los mensajes de los tipos (nombre repetido, tipo que no existe…) ya están escritos para la persona
    console.error('[retencion/tipos]', error)
    return res.status(500).json({ error: msg })
  }
}
