import { z } from 'zod'
import { ErrorVisible, quien, rutaAuditoria } from '@/lib/auditoria/api'
import { editarApi, leerApi } from '@/lib/auditoria/apis-store'
import { investigarApi, repartir } from '@/lib/auditoria/investigar-api'

const Probada = z.object({ operacion: z.string().min(1).max(200), probada: z.boolean(), nota: z.string().trim().max(500).default('') })

/** GET una investigación · POST la repite · PATCH marca una operación como probada (solo personas). */
export default rutaAuditoria(async (req, res, user) => {
  const a = await leerApi(String(req.query.id))
  if (!a) throw new ErrorVisible('Esta investigación ya no existe', 404)
  if (req.method === 'GET') return res.json({ api: a })
  if (req.method === 'POST') {
    if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
    void investigarApi(a.id).catch((e) => console.error('[apis]', e))
    return res.status(202).json({ api: { ...a, estado: 'en_marcha' } })
  }
  if (req.method === 'PATCH') {
    const p = Probada.safeParse(req.body)
    if (!p.success || !a.datos) throw new ErrorVisible('No se ha podido marcar la operación')
    const { operacion, probada, nota } = p.data
    if (!a.datos.operaciones.some((o) => o.operacion === operacion)) throw new ErrorVisible('Esa operación ya no está en la investigación', 404)
    await editarApi(a.id, {
      ...a.datos,
      operaciones: a.datos.operaciones.map((o) =>
        o.operacion !== operacion
          ? o
          : probada
            ? { ...o, viabilidad: 'probado' as const, probada: { por: quien(user), en: new Date().toISOString(), nota } }
            : { ...o, viabilidad: o.url ? ('documentado' as const) : ('incierto' as const), probada: null }
      ),
    })
    const nueva = (await leerApi(a.id))!
    await repartir(nueva)
    return res.json({ api: nueva })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
