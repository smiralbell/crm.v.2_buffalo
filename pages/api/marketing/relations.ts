import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { isIsoDay, normalizeRange, presetRange } from '@/lib/marketing/date-range'
import { getRelations } from '@/lib/marketing/relations'

/** Relaciones (referidos, partners, eventos y ponencias). GET ?since&until */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const since = typeof req.query.since === 'string' ? req.query.since : ''
  const until = typeof req.query.until === 'string' ? req.query.until : ''
  const range = isIsoDay(since) && isIsoDay(until) ? normalizeRange({ since, until }) : presetRange('30d')
  try {
    return res.status(200).json(await getRelations(range))
  } catch (err) {
    console.error('[api/marketing/relations]', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno' })
  }
}
