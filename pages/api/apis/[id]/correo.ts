import { z } from 'zod'
import { ErrorVisible, quien, rutaAuditoria } from '@/lib/auditoria/api'
import { guardarCorreo, leerApi } from '@/lib/auditoria/apis-store'
import { redactarCorreo } from '@/lib/auditoria/investigar-api'

const Correo = z.object({
  para: z.string().trim().email().or(z.literal('')),
  asunto: z.string().trim().max(200),
  cuerpo: z.string().trim().max(5000),
  enviado: z.boolean().default(false),
})

/** POST: borrador para el fabricante · PATCH: guardarlo o apuntar que se ha enviado. El CRM no lo envía. */
export default rutaAuditoria(async (req, res, user) => {
  const a = await leerApi(String(req.query.id))
  if (!a) throw new ErrorVisible('Esta investigación ya no existe', 404)
  if (req.method === 'POST') {
    if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
    try {
      await guardarCorreo(a.id, { ...(await redactarCorreo(a, quien(user))), enviado_at: null, enviado_por: null })
    } catch (e) {
      console.warn('[apis] correo', e instanceof Error ? e.message : e)
      throw new ErrorVisible('La IA no ha podido redactarlo. Vuelve a intentarlo.', 502)
    }
  } else if (req.method === 'PATCH') {
    const p = Correo.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Revisa la dirección de correo')
    const { enviado, ...c } = p.data
    await guardarCorreo(a.id, { ...c, enviado_at: enviado ? (a.correo?.enviado_at ?? new Date().toISOString()) : null, enviado_por: enviado ? (a.correo?.enviado_por ?? quien(user)) : null })
  } else throw new ErrorVisible('Método no permitido', 405)
  return res.json({ api: await leerApi(a.id) })
})
