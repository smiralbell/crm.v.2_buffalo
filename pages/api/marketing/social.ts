import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { getSocial, getSocialRange, manualResultInput, saveManualResult } from '@/lib/marketing/social'
import { isIsoDay, normalizeRange } from '@/lib/marketing/date-range'
import { NETWORKS, demoSocialData, type Network } from '@/lib/marketing/social.types'

/** Redes sociales. GET ?period=YYYY-MM&red=…&demo=1 · POST resultados a mano de una pieza del calendario */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') {
      const raw = typeof req.query.period === 'string' ? req.query.period : ''
      const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : new Date().toISOString().slice(0, 7)
      const red = (NETWORKS.map((n) => n.id) as string[]).includes(String(req.query.red)) ? (req.query.red as Network) : null
      if (req.query.demo === '1') return res.status(200).json(demoSocialData(period, red))
      // Rango de días (?since&until) si viene; si no, el mes de ?period
      const since = typeof req.query.since === 'string' ? req.query.since : ''
      const until = typeof req.query.until === 'string' ? req.query.until : ''
      if (isIsoDay(since) && isIsoDay(until)) return res.status(200).json(await getSocialRange(normalizeRange({ since, until }), red))
      return res.status(200).json(await getSocial(period, red))
    }
    if (req.method === 'POST') {
      await saveManualResult(manualResultInput.parse(req.body))
      return res.status(200).json({ ok: true })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    console.error('[api/marketing/social]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
