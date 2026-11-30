import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { isIsoDay, normalizeRange, presetRange } from '@/lib/marketing/date-range'
import { getSearchConsole } from '@/lib/marketing/search-console'
import { webSitesFromEnv } from '@/lib/marketing/search-console.types'
import { getWebRange } from '@/lib/marketing/web-range'

/**
 * Marketing → Web por fechas. GET ?since&until&site=all|main|academy|creative[&force=1]
 * Devuelve Search Console (si está conectado) + formularios y reservas de la web en esas fechas.
 */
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
  const sites = webSitesFromEnv(process.env.GSC_SITES)
  const site = sites.find((s) => s.id === req.query.site) ?? sites[0]
  try {
    const [gsc, web] = await Promise.all([getSearchConsole(range, site.id, { force: req.query.force === '1' }), getWebRange(range, site.host)])
    return res.status(200).json({ gsc, web })
  } catch (err) {
    console.error('[api/marketing/web-search]', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno' })
  }
}
