import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { listActivities } from '@/lib/crm/activities'
import { ATTRIBUTION_CHANNELS, ATTRIBUTION_VIAS } from '@/lib/marketing/attribution.types'
import { clearAttribution, saveAttribution } from '@/lib/marketing/attribution'
import { LOST_REASONS } from '@/lib/marketing/sales.types'
import { VentasError, loadCard, moveCard, quitarDelPipeline, registrarContacto, setConceptos, setPrueba, updateCard } from '@/lib/ventas/board'
import { MEDIOS_CONTACTO, VENTAS_STAGES, type MedioContacto, type VentasStageKey } from '@/lib/ventas/config'

const ids = <T extends readonly { id: string }[]>(l: T) => l.map((x) => x.id) as unknown as [T[number]['id'], ...T[number]['id'][]]
const txt = (max: number) => z.string().max(max).nullable().optional()

const patchInput = z.object({
  nombre: txt(200),
  empresa: txt(200),
  email: z.string().email('Email no válido').max(200).nullable().optional().or(z.literal('').transform(() => null)),
  telefono: txt(60),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  mensualidad: z.number().min(0).max(1_000_000).nullable().optional(),
  notas: txt(10_000),
  herramienta: z.enum(['cavviar', 'warmbly']).nullable().optional(),
  proximo_paso: txt(300),
  proximo_fecha: txt(40),
  responsable: txt(60),
  // «Cómo nos conoció» (manda en las métricas) y «por dónde contactó». null en canal = volver a lo automático
  canal: z.enum(ids(ATTRIBUTION_CHANNELS)).nullable().optional(),
  via: z.enum(ids(ATTRIBUTION_VIAS)).nullable().optional(),
  // Cliente que repite (ampliación): mismo pipeline, en dorado y fuera de las métricas de captación
  repite: z.boolean().optional(),
  // Desglose: sustituye la lista; con conceptos, importe y mensualidad son su suma
  conceptos: z
    .array(z.object({ nombre: z.string().trim().min(1, 'Pon el nombre del concepto').max(120), setup: z.number().min(0).max(10_000_000), mensual: z.number().min(0).max(1_000_000) }))
    .max(20)
    .optional(),
})

const actionInput = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('move'),
    to: z.enum(VENTAS_STAGES.map((s) => s.key) as [VentasStageKey, ...VentasStageKey[]]),
    motivo: z.enum(ids(LOST_REASONS)).nullable().optional(),
    nota: txt(1000),
  }),
  z.object({ action: z.literal('contacto'), medio: z.enum(ids(MEDIOS_CONTACTO)), nota: txt(1000), proximo_paso: txt(300), proximo_fecha: txt(40) }),
  z.object({ action: z.literal('prueba'), value: z.boolean() }),
  z.object({ action: z.literal('quitar') }),
])

/** GET ficha · PATCH editar datos · POST {action: move | contacto | prueba} */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireMarketingAPI(req, res)
  } catch {
    return
  }
  const id = String(req.query.id || '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'Tarjeta inválida' })
  try {
    if (req.method === 'GET') {
      const card = await loadCard(id)
      if (!card) return res.status(404).json({ error: 'Tarjeta no encontrada' })
      const historial = await listActivities({ contactId: card.contact_id, limit: 60 })
      return res.status(200).json({ card, historial })
    }
    if (req.method === 'PATCH') {
      const input = patchInput.parse(req.body)
      const { canal, via, conceptos, ...rest } = input
      await updateCard({ cardId: id, by: user.email, ...rest })
      if (conceptos !== undefined) await setConceptos(id, conceptos, user.email)
      if (canal !== undefined || via !== undefined) {
        const card = await loadCard(id)
        if (card?.lead_id) {
          if (canal === null) await clearAttribution(card.lead_id)
          else await saveAttribution({ lead_id: card.lead_id, canal: (canal ?? card.canal_detalle) as never, via: via ?? null, nota: null }, user.email)
        }
      }
      return res.status(200).json({ card: await loadCard(id) })
    }
    if (req.method === 'POST') {
      const input = actionInput.parse(req.body)
      if (input.action === 'quitar') {
        await quitarDelPipeline(id, user.email)
        return res.status(200).json({ ok: true })
      }
      if (input.action === 'move') await moveCard({ cardId: id, to: input.to, by: user.email, motivo: input.motivo ?? null, nota: input.nota ?? null })
      if (input.action === 'contacto') await registrarContacto({
          cardId: id,
          medio: input.medio as MedioContacto,
          nota: input.nota ?? null,
          by: user.email,
          byName: user.name,
          proximo_paso: input.proximo_paso,
          proximo_fecha: input.proximo_fecha,
        })
      if (input.action === 'prueba') await setPrueba(id, input.value, user.email)
      return res.status(200).json({ card: await loadCard(id) })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    if (err instanceof VentasError) return res.status(409).json({ error: err.message })
    console.error('[api/ventas/cards]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
