import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { getInstagramStatus, runInstagramSyncOnce } from '@/lib/marketing/instagram'

/** Instagram ← API oficial de Meta. GET estado · POST sincroniza ahora (últimos 45 días). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') return res.status(200).json(await getInstagramStatus())
    if (req.method === 'POST') {
      const run = await runInstagramSyncOnce('manual')
      if (run.skipped === 'no_config') return res.status(400).json({ error: 'Falta META_INSTAGRAM_TOKEN en el servidor', status: await getInstagramStatus() })
      if (run.skipped === 'running') return res.status(409).json({ error: 'Ya hay una sincronización en curso' })
      return res.status(200).json({ ok: true, ...run.result, status: await getInstagramStatus() })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/marketing/instagram]', err)
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Error con Instagram', status: await getInstagramStatus().catch(() => null) })
  }
}
