import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { getZernioStatus, runZernioSyncOnce } from '@/lib/marketing/zernio'

/** YouTube Shorts y TikTok ← Zernio. GET estado · POST sincroniza ahora (últimos 90 días). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') return res.status(200).json(await getZernioStatus())
    if (req.method === 'POST') {
      const run = await runZernioSyncOnce('manual')
      if (run.skipped === 'no_config') return res.status(400).json({ error: 'Falta ZERNIO_API_KEY en el servidor', status: await getZernioStatus() })
      if (run.skipped === 'running') return res.status(409).json({ error: 'Ya hay una sincronización en curso' })
      return res.status(200).json({ ok: true, ...run.result, status: await getZernioStatus() })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/marketing/zernio]', err)
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Error con Zernio', status: await getZernioStatus().catch(() => null) })
  }
}
