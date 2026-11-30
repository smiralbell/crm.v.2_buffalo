import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { getMetricoolStatus, runMetricoolSyncOnce } from '@/lib/marketing/metricool'

/** Instagram ← Metricool. GET estado de la conexión · POST sincroniza ahora (últimos 45 días). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') return res.status(200).json(await getMetricoolStatus())
    if (req.method === 'POST') {
      const run = await runMetricoolSyncOnce('manual')
      if (run.skipped === 'no_config') return res.status(400).json({ error: 'Metricool no está configurado en el servidor', status: await getMetricoolStatus() })
      if (run.skipped === 'running') return res.status(409).json({ error: 'Ya hay una sincronización en curso' })
      return res.status(200).json({ ok: true, ...run.result, status: await getMetricoolStatus() })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/marketing/metricool]', err)
    return res.status(502).json({ error: err instanceof Error ? err.message : 'Error con Metricool', status: await getMetricoolStatus().catch(() => null) })
  }
}
