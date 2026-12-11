import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { query } from '@/lib/db'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { getBrainRow, listSpiderLog, listSpiderRuns } from '@/lib/retencion/qa/store'
import { BRAIN_PHASES } from '@/lib/retencion/qa/types'
import { leerRegistro, type AmbitoRegistro } from '@/lib/retencion/registro/store'
import { registroComoTexto } from '@/lib/retencion/registro/texto'

const TITULOS: Record<AmbitoRegistro, string> = {
  normas: 'Filtro de normas',
  cambios: 'Cambios del repositorio',
  vigilancia: 'Vigilancia',
  examen: 'Examen del cerebro',
}

const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : null)

/**
 * El registro detallado, entero y en texto, para copiarlo.
 * GET ?ambito=cerebro|normas|cambios|vigilancia|examen [&ejecucion=…] (sin ejecución: la última). Solo administradores.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    const proyectoId = String(req.query.id || '')
    if (!proyectoId) return res.status(400).json({ error: 'id requerido' })
    await assertProjectAccess(user, proyectoId, res)
    const eligible = await assertRetencionEligible(proyectoId)
    if (!eligible.ok) return res.status(eligible.status).json({ error: eligible.error })
    if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
    if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })

    const ambito = String(req.query.ambito || '')
    const pedida = String(req.query.ejecucion || '') || null
    const proj = await query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId])
    const proyecto = `Proyecto: ${proj.rows[0]?.name || proyectoId}`
    const vacio = () => res.status(404).json({ error: 'Todavía no hay registro: aparecerá la próxima vez que se ejecute.' })

    if (ambito === 'cerebro') {
      const row = await getBrainRow(proyectoId)
      const run = Number(pedida) > 0 ? Number(pedida) : row.run_seq
      const lineas = run > 0 ? await listSpiderLog(proyectoId, run) : []
      if (!lineas.length) return vacio()
      const info = (await listSpiderRuns(proyectoId)).find((r) => r.run_seq === run)
      const nombre = (id: string) => BRAIN_PHASES.find((p) => p.id === id)?.label ?? 'General'
      const texto = registroComoTexto(
        [
          `REGISTRO DEL CEREBRO · rastreo ${run}`,
          proyecto,
          info && `Estado: ${info.status}${info.version ? ` · versión ${info.version}` : ''} · empezó ${fecha(info.started_at)}${info.finished_at ? ` · acabó ${fecha(info.finished_at)}` : ''}`,
          info?.usage && `IA: ${info.usage.model} · ${info.usage.calls} llamadas · ${info.usage.cost_usd == null ? 'coste sin dato' : `${info.usage.cost_usd.toFixed(4)} $`}`,
          info?.error && `Error: ${info.error}`,
          ...(info?.phases ?? []).map((p) => `- ${nombre(p.id)}: ${p.status}${p.detail ? ` · ${p.detail}` : ''}`),
        ],
        lineas.map((l) => ({ at: l.at, nivel: l.nivel, texto: l.texto, zona: nombre(l.fase) }))
      )
      return res.status(200).json({ texto, lineas: lineas.length })
    }

    if (!(ambito in TITULOS)) return res.status(400).json({ error: 'Ámbito no válido' })
    const r = await leerRegistro(proyectoId, ambito as AmbitoRegistro, pedida)
    if (!r.lineas.length) return vacio()
    const texto = registroComoTexto([`REGISTRO · ${TITULOS[ambito as AmbitoRegistro]}`, proyecto, `Fecha: ${fecha(r.lineas[0].at)}`], r.lineas)
    return res.status(200).json({ texto, lineas: r.lineas.length })
  } catch (e) {
    if (res.headersSent) return
    console.error('[registro]', e instanceof Error ? e.message : e)
    return res.status(500).json({ error: 'No se pudo leer el registro. Vuelve a probar.' })
  }
}
