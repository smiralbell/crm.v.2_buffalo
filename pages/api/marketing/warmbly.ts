import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { getWarmblyStatus, runWarmblySyncOnce } from '@/lib/marketing/warmbly'

/** Email outreach ← Warmbly. GET estado · POST sincroniza ahora. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') return res.status(200).json(await getWarmblyStatus())
    if (req.method === 'POST') {
      const run = await runWarmblySyncOnce('manual')
      if (run.skipped === 'no_config') return res.status(400).json({ error: 'Falta WARMBLY_API_KEY en el servidor', status: await getWarmblyStatus() })
      if (run.skipped === 'running') return res.status(409).json({ error: 'Ya hay una sincronización en curso' })
      return res.status(200).json({ ok: true, ...run.result, status: await getWarmblyStatus() })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/marketing/warmbly]', err)
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Error con Warmbly', status: await getWarmblyStatus().catch(() => null) })
  }
}
