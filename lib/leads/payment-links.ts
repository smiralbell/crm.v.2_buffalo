import { query } from '@/lib/db'

/*
 * Pagos del banco asociados a mano a un canal de marketing (p. ej. «Spreadit, inversión inicial» → Email outreach · Setup).
 * Tabla nueva marketing_payment_links: una fila por movimiento (bank_transactions.id). Los costes de cada canal la usan
 * antes que el concepto del banco (MKT META…), así que un pago asociado cuenta en su canal aunque su concepto no diga nada.
 */

export type LinkChannel = 'meta' | 'google' | 'email' | 'cold_calling'
export type LinkKind = 'setup' | 'monthly' | 'commission'
export const LINK_CHANNELS: LinkChannel[] = ['meta', 'google', 'email', 'cold_calling']
export const LINK_KINDS: Record<LinkChannel, LinkKind[]> = {
  meta: ['setup', 'monthly'],
  google: ['setup', 'monthly'],
  email: ['setup', 'monthly'],
  cold_calling: ['commission'],
}

export type PaymentLink = { tx_id: string; channel: LinkChannel; cost_kind: LinkKind; note: string | null; linked_by: string | null; created_at: string }
export type BankPayment = { id: string; date: string; amount: number; description: string; account: string | null; link: PaymentLink | null }

let ready = false
export async function ensurePaymentLinksTable(): Promise<void> {
  if (ready) return
  await query(`CREATE TABLE IF NOT EXISTS marketing_payment_links (
    tx_id      TEXT PRIMARY KEY,
    channel    TEXT NOT NULL,
    cost_kind  TEXT NOT NULL DEFAULT 'monthly',
    note       TEXT,
    linked_by  TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`)
  ready = true
}

export function validLink(channel: unknown, kind: unknown): { channel: LinkChannel; kind: LinkKind } | null {
  if (!LINK_CHANNELS.includes(channel as LinkChannel)) return null
  const ch = channel as LinkChannel
  const k = (LINK_KINDS[ch].includes(kind as LinkKind) ? kind : LINK_KINDS[ch][0]) as LinkKind
  return { channel: ch, kind: k }
}

export async function linkPayment(txId: string, channel: LinkChannel, kind: LinkKind, note: string | null, by: string | null): Promise<PaymentLink> {
  await ensurePaymentLinksTable()
  const exists = await query<{ ok: number }>(`SELECT 1 AS ok FROM bank_transactions WHERE id::text = $1 AND amount < 0`, [txId])
  if (!exists.rows.length) throw new Error('No existe ese pago (o no es un gasto)')
  const { rows } = await query<PaymentLink>(
    `INSERT INTO marketing_payment_links (tx_id, channel, cost_kind, note, linked_by) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (tx_id) DO UPDATE SET channel = EXCLUDED.channel, cost_kind = EXCLUDED.cost_kind, note = EXCLUDED.note, linked_by = EXCLUDED.linked_by, created_at = NOW()
     RETURNING tx_id, channel, cost_kind, note, linked_by, created_at::text AS created_at`,
    [txId, channel, kind, note, by]
  )
  return rows[0]
}

export async function unlinkPayment(txId: string): Promise<boolean> {
  await ensurePaymentLinksTable()
  const r = await query(`DELETE FROM marketing_payment_links WHERE tx_id = $1`, [txId])
  return (r.rowCount ?? 0) > 0
}

export async function linksFor(txIds: string[]): Promise<Record<string, PaymentLink>> {
  await ensurePaymentLinksTable()
  if (!txIds.length) return {}
  const { rows } = await query<PaymentLink>(
    `SELECT tx_id, channel, cost_kind, note, linked_by, created_at::text AS created_at FROM marketing_payment_links WHERE tx_id = ANY($1::text[])`,
    [txIds.slice(0, 2000)]
  )
  return Object.fromEntries(rows.map((r) => [r.tx_id, r]))
}

/** Busca gastos del banco por texto (concepto o cuenta) o importe, para asociarlos. */
export async function searchPayments(input: { q?: string; from?: string; to?: string; channel?: LinkChannel; limit?: number }): Promise<BankPayment[]> {
  await ensurePaymentLinksTable()
  const params: unknown[] = []
  const where = ['bt.amount < 0']
  if (input.from) {
    params.push(input.from)
    where.push(`bt.date >= $${params.length}::date`)
  }
  if (input.to) {
    params.push(input.to)
    where.push(`bt.date <= $${params.length}::date`)
  }
  if (input.channel) {
    params.push(input.channel)
    where.push(`l.channel = $${params.length}`)
  }
  const q = (input.q || '').trim()
  if (q) {
    const amount = Number(q.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, ''))
    params.push(`%${q}%`)
    const text = `(bt.description ILIKE $${params.length} OR ba.name ILIKE $${params.length})`
    if (Number.isFinite(amount) && amount > 0 && /\d/.test(q)) {
      params.push(amount)
      where.push(`(${text} OR ABS(ABS(bt.amount) - $${params.length}) < 0.01)`)
    } else where.push(text)
  }
  params.push(Math.min(200, Math.max(1, input.limit ?? 50)))
  const { rows } = await query<{
    id: string
    date: string
    amount: string
    description: string | null
    account: string | null
    l_channel: string | null
    l_kind: string | null
    l_note: string | null
    l_by: string | null
    l_at: string | null
  }>(
    `SELECT bt.id::text AS id, bt.date::text AS date, bt.amount::text AS amount, bt.description, ba.name AS account,
            l.channel AS l_channel, l.cost_kind AS l_kind, l.note AS l_note, l.linked_by AS l_by, l.created_at::text AS l_at
       FROM bank_transactions bt
       LEFT JOIN bank_accounts ba ON ba.id = bt.account_id
       LEFT JOIN marketing_payment_links l ON l.tx_id = bt.id::text
      WHERE ${where.join(' AND ')}
      ORDER BY bt.date DESC
      LIMIT $${params.length}`,
    params
  )
  return rows.map((r) => ({
    id: r.id,
    date: (r.date || '').slice(0, 10),
    amount: Math.abs(Number(r.amount) || 0),
    description: (r.description || '').trim(),
    account: r.account,
    link: r.l_channel
      ? { tx_id: r.id, channel: r.l_channel as LinkChannel, cost_kind: (r.l_kind || 'monthly') as LinkKind, note: r.l_note, linked_by: r.l_by, created_at: r.l_at || '' }
      : null,
  }))
}
