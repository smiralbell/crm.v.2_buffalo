import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { listMetaAdsLeads } from '@/lib/integrations/meta/list'
import { isIsoDay, normalizeRange } from '@/lib/marketing/date-range'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireAuthAPI(req, res)
  } catch {
    return
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const now = new Date()
  const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const period = (req.query.period as string) || currentPeriod
  const campaignId = typeof req.query.campaign_id === 'string' ? req.query.campaign_id.trim() : undefined
  // Rango de días (?since=YYYY-MM-DD&until=YYYY-MM-DD) si viene; si no, el mes de ?period
  const since = typeof req.query.since === 'string' ? req.query.since : ''
  const until = typeof req.query.until === 'string' ? req.query.until : ''
  const window = isIsoDay(since) && isIsoDay(until) ? normalizeRange({ since, until }) : period

  try {
    const data = await listMetaAdsLeads(window, 300, campaignId)
    return res.status(200).json({
      leads: data.rows,
      summary: data.summary,
      period: data.period,
    })
  } catch (err) {
    console.error('[api/marketing/meta-leads]', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno' })
  }
}
