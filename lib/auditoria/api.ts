import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI, type AuthUser } from '@/lib/auth'
import { isSessionError } from '@/lib/leads/lead-api-guard'
import { leerReunion } from './store'
import type { Reunion } from './types'

/** Error con un mensaje que se le puede enseñar a la persona. */
export class ErrorVisible extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message)
  }
}

/** Auditorías: las ven los mismos que ven los leads (admin y project manager). */
export async function usuarioAuditoria(req: NextApiRequest, res: NextApiResponse): Promise<AuthUser> {
  const user = await requireAuthAPI(req, res)
  if (user.role !== 'admin' && user.role !== 'project_manager') throw new ErrorVisible('Sin acceso a las auditorías', 403)
  return user
}

export async function reunionDeLaRuta(req: NextApiRequest): Promise<Reunion> {
  const r = await leerReunion(String(req.query.id || ''))
  if (!r) throw new ErrorVisible('Esta auditoría ya no existe', 404)
  return r
}

/** Envuelve una ruta: sesión, permisos y errores en español. */
export function rutaAuditoria(
  fn: (req: NextApiRequest, res: NextApiResponse, user: AuthUser) => Promise<unknown>
): (req: NextApiRequest, res: NextApiResponse) => Promise<void> {
  return async (req, res) => {
    try {
      const user = await usuarioAuditoria(req, res)
      await fn(req, res, user)
    } catch (e) {
      if (res.headersSent || isSessionError(e)) return
      if (e instanceof ErrorVisible) {
        res.status(e.status).json({ error: e.message })
        return
      }
      console.error('[auditorias]', req.url, e)
      res.status(500).json({ error: 'No se ha podido completar. Vuelve a intentarlo.' })
    }
  }
}

export const quien = (u: AuthUser): string => u.name || u.email
