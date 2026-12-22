import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireAdminAPI, type AuthUser } from '@/lib/auth'

/** Envoltorio común de /api/objetivos: solo administradores y errores en español. */
export function objetivosHandler(fn: (req: NextApiRequest, res: NextApiResponse, user: AuthUser) => Promise<unknown>) {
  return async (req: NextApiRequest, res: NextApiResponse) => {
    let user: AuthUser
    try {
      user = await requireAdminAPI(req, res)
    } catch {
      return
    }
    try {
      await fn(req, res, user)
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0]?.message || 'Datos inválidos' })
      console.error('[api/objetivos]', err)
      return res.status(500).json({ error: 'No se pudo guardar o leer el objetivo. Vuelve a intentarlo.' })
    }
  }
}

export function idFromQuery(req: NextApiRequest): number | null {
  const id = Number(req.query.id)
  return Number.isInteger(id) && id > 0 ? id : null
}
