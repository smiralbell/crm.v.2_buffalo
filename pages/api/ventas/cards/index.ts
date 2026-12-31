import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { ATTRIBUTION_CHANNELS } from '@/lib/marketing/attribution.types'
import { VentasError, anadirLeadExistente, crearLead, loadCard } from '@/lib/ventas/board'
import { VENTAS_STAGES, type VentasStageKey } from '@/lib/ventas/config'

const ids = <T extends readonly { id: string }[]>(l: T) => l.map((x) => x.id) as unknown as [T[number]['id'], ...T[number]['id'][]]

const input = z.object({
  nombre: z.string().trim().min(1, 'Pon el nombre').max(200),
  empresa: z.string().max(200).nullable().optional(),
  email: z.string().email('Email no válido').max(200).nullable().optional().or(z.literal('').transform(() => null)),
  telefono: z.string().max(60).nullable().optional(),
  canal: z.enum(ids(ATTRIBUTION_CHANNELS)),
  etapa: z.enum(VENTAS_STAGES.filter((s) => s.key !== 'perdido').map((s) => s.key) as [VentasStageKey, ...VentasStageKey[]]).optional(),
  responsable: z.string().max(60).nullable().optional(),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  proximo_paso: z.string().max(300).nullable().optional(),
  proximo_fecha: z.string().max(40).nullable().optional(),
})

const etapas = VENTAS_STAGES.filter((s) => s.key !== 'perdido').map((s) => s.key) as [VentasStageKey, ...VentasStageKey[]]

/** Lead que ya está en la base: solo se le crea la tarjeta */
const existente = z.object({
  lead_id: z.number().int().positive(),
  etapa: z.enum(etapas).optional(),
  responsable: z.string().max(60).nullable().optional(),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  proximo_paso: z.string().max(300).nullable().optional(),
  proximo_fecha: z.string().max(40).nullable().optional(),
  /** Cliente que repite: tarjeta nueva aunque la anterior esté en Ganado o Perdido */
  repite: z.boolean().optional(),
})

/** POST: con lead_id pone en el pipeline un lead que ya existe; sin él, nuevo lead desde el pipeline (contacto + lead + tarjeta). Si el email ya existe, usa ese contacto sin cambiarlo. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    if (req.body && req.body.lead_id != null) {
      const e = existente.parse(req.body)
      const r = await anadirLeadExistente({ ...e, leadId: e.lead_id, by: user.email })
      return res.status(200).json({ card: await loadCard(r.cardId), ya_existia: r.yaExistia })
    }
    const r = await crearLead({ ...input.parse(req.body), by: user.email })
    return res.status(200).json({ card: await loadCard(r.cardId), ya_existia: r.yaExistia })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    if (err instanceof VentasError) return res.status(409).json({ error: err.message })
    console.error('[api/ventas/cards]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
