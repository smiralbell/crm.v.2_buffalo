import { z } from 'zod'
import { ErrorVisible, quien, rutaAuditoria } from '@/lib/auditoria/api'
import { clavePrograma, vigente } from '@/lib/auditoria/apis'
import { apuntarPrograma, apuntarUso, leerApi, listarApis } from '@/lib/auditoria/apis-store'
import { parecidos, aplicarAccion } from '@/lib/auditoria/ficha'
import { cambiarFicha } from '@/lib/auditoria/ficha-store'
import { identificarPrograma, investigarApi, repartir } from '@/lib/auditoria/investigar-api'
import { segmentosPorId } from '@/lib/auditoria/segmentos-store'
import { esUuid, leerReunion } from '@/lib/auditoria/store'

const Nueva = z.object({
  programa: z.string().trim().max(80).optional(),
  url: z.string().trim().url().regex(/^https?:\/\//).max(500).nullish(),
  operaciones: z.array(z.string().trim().min(1).max(160)).max(10).default([]),
  /** Reunión en la que ha salido */
  reunion_id: z.string().uuid().nullish(),
  /** Trozo de la conversación del que partir */
  segs: z.array(z.number().int()).max(20).default([]),
  texto: z.string().trim().max(3000).optional(),
})

/** GET: la biblioteca (o la de una reunión) · POST: investigar un programa. Si ya está y sigue vigente, se recupera. */
export default rutaAuditoria(async (req, res, user) => {
  if (req.method === 'GET') {
    const reunion = String(req.query.reunion_id || '')
    if (reunion && !esUuid(reunion)) throw new ErrorVisible('Reunión no válida')
    return res.json({ apis: await listarApis({ reunionId: reunion || undefined }) })
  }
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  const p = Nueva.safeParse(req.body)
  if (!p.success) throw new ErrorVisible('Revisa los datos: el enlace debe empezar por https://')
  if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
  const d = p.data
  const r = d.reunion_id ? await leerReunion(d.reunion_id) : null
  if (d.reunion_id && !r) throw new ErrorVisible('Esta auditoría ya no existe', 404)

  let { programa, operaciones } = d
  let url = d.url ?? null
  if (!programa) {
    const frases = r && d.segs.length ? await segmentosPorId(r.id, d.segs) : []
    const trozo = [d.texto, ...frases.map((s) => `${s.hablante}: ${s.texto}`)].filter(Boolean).join('\n')
    if (!trozo) throw new ErrorVisible('Escribe el nombre del programa')
    let x: Awaited<ReturnType<typeof identificarPrograma>>
    try {
      x = await identificarPrograma(trozo, r ? `Cliente: ${r.empresa || r.nombre}. ${r.preauditoria?.parrafos.join(' ') || ''}`.slice(0, 3000) : 'Sin más contexto')
    } catch {
      throw new ErrorVisible('La IA no ha contestado. Escribe tú el nombre del programa.', 502)
    }
    if (!x.programa) throw new ErrorVisible('En ese trozo no queda claro de qué programa se habla. Escribe su nombre.', 422)
    programa = x.programa
    url ??= x.url
    operaciones = operaciones.length ? operaciones : x.operaciones
  }
  if (!clavePrograma(programa)) throw new ErrorVisible('Escribe el nombre del programa')

  const a = await apuntarPrograma({ programa, url, operaciones, por: quien(user) })
  if (r) {
    await apuntarUso(a.id, r.id)
    // Las conexiones que se investigan forman parte del proyecto: cuentan en la viabilidad
    const nombre = a.programa
    await cambiarFicha(r.id, (f) => operaciones.reduce((x, operacion) => aplicarAccion(x, { que: 'integracion_crear', programa: nombre, operacion, segs: d.segs }), f))
  }
  const nuevas = operaciones.filter((o) => !a.datos?.operaciones.some((y) => parecidos(y.operacion, o)))
  const investigar = !a.datos || !vigente(a) || nuevas.length > 0
  if (investigar) void investigarApi(a.id).catch((e) => console.error('[apis]', e))
  const final = (await leerApi(a.id))!
  if (!investigar && r) await repartir({ ...final, usos: final.usos.filter((u) => u.reunion_id === r.id) })
  return res.status(investigar ? 202 : 200).json({ api: investigar ? { ...final, estado: 'en_marcha' } : final, recuperada: Boolean(a.datos), investigando: investigar })
})
