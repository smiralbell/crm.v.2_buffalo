import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { getEmailOutreach, goalInput, saveGoal } from '@/lib/marketing/email-outreach'
import { demoEmailData } from '@/lib/marketing/email-outreach.types'
import { rangeFromParams } from '@/lib/marketing/date-range'

/** Email outreach. GET ?period=YYYY-MM&nicho=…&demo=1 · PUT { period, reuniones_objetivo } */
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
      const nicho = typeof req.query.nicho === 'string' && req.query.nicho.trim() ? req.query.nicho.trim().slice(0, 120) : null
      if (req.query.demo === '1') return res.status(200).json(demoEmailData(period, nicho))
      return res.status(200).json(await getEmailOutreach(period, nicho, rangeFromParams(req.query.since, req.query.until)))
    }
    if (req.method === 'PUT') {
      await saveGoal(goalInput.parse(req.body))
      return res.status(200).json({ ok: true })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    console.error('[api/marketing/email-outreach]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
