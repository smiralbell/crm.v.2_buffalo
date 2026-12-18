'use client'

import { useCallback, useEffect, useState } from 'react'
import { Link2, Loader2, Search, Unlink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { BankPayment, LinkChannel, LinkKind } from '@/lib/leads/payment-links'

export const LINK_CHANNEL_LABEL: Record<LinkChannel, string> = { meta: 'Meta Ads', google: 'Google Ads', email: 'Email outreach', cold_calling: 'Cold calling' }
export const LINK_CHANNEL_COLOR: Record<LinkChannel, string> = { meta: '#0866FF', google: '#34A853', email: '#F97316', cold_calling: '#7C3AED' }
export const LINK_KIND_LABEL: Record<LinkKind, string> = { setup: 'Setup / inversión inicial', monthly: 'Mensualidad', commission: 'Comisión' }
const KINDS: Record<LinkChannel, LinkKind[]> = { meta: ['setup', 'monthly'], google: ['setup', 'monthly'], email: ['setup', 'monthly'], cold_calling: ['commission'] }
const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
const fmtDay = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '')

/** Etiqueta pequeña con el canal al que está asociado un pago. */
export function PaymentLinkBadge({ channel, kind }: { channel: LinkChannel; kind: LinkKind }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold text-white" style={{ background: LINK_CHANNEL_COLOR[channel] }} title={LINK_KIND_LABEL[kind]}>
      <Link2 className="h-3 w-3" />
      {LINK_CHANNEL_LABEL[channel]} · {kind === 'setup' ? 'setup' : kind === 'monthly' ? 'mensual' : 'comisión'}
    </span>
  )
}

/**
 * Asociar un pago del banco a un canal de marketing.
 * - Con `payment`: ese pago concreto (desde la lista de pagos de Finanzas) → elegir canal y tipo.
 * - Sin `payment`: buscar el pago (por concepto o importe) desde los Costes de un canal.
 */
export default function PaymentLinkDialog({
  open,
  onClose,
  onSaved,
  payment,
  channel: fixedChannel,
}: {
  open: boolean
  onClose: () => void
  onSaved?: () => void
  payment?: { id: string; date: string; amount: number; description: string; link?: { channel: LinkChannel; cost_kind: LinkKind; note: string | null } | null } | null
  channel?: LinkChannel
}) {
  const [channel, setChannel] = useState<LinkChannel>(fixedChannel ?? payment?.link?.channel ?? 'meta')
  const [kind, setKind] = useState<LinkKind>(payment?.link?.cost_kind ?? KINDS[fixedChannel ?? 'meta'][0])
  const [note, setNote] = useState(payment?.link?.note ?? '')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<BankPayment[] | null>(null)
  const [picked, setPicked] = useState<BankPayment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const ch = fixedChannel ?? payment?.link?.channel ?? 'meta'
    setChannel(ch)
    setKind(payment?.link?.cost_kind ?? KINDS[ch][0])
    setNote(payment?.link?.note ?? '')
    setQ('')
    setPicked(null)
    setError(null)
    setResults(null)
  }, [open, payment, fixedChannel])

  const search = useCallback(async (text: string) => {
    setBusy(true)
    setError(null)
    try {
      const from = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10)
      const r = await fetch(`/api/marketing/payment-links?${new URLSearchParams({ q: text, from, limit: '60' })}`)
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo buscar')
      setResults(j.payments ?? [])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }, [])
  // Al abrir sin pago concreto, enseña los últimos gastos
  useEffect(() => {
    if (open && !payment) void search('')
  }, [open, payment, search])

  const target = payment ?? picked
  const save = async () => {
    if (!target) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/marketing/payment-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tx_id: target.id, channel, cost_kind: kind, note: note || null }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo asociar')
      window.dispatchEvent(new CustomEvent('buffalo:channel-costs-updated', { detail: {} }))
      onSaved?.()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setBusy(false)
    }
  }
  const unlink = async () => {
    if (!target) return
    setBusy(true)
    try {
      await fetch(`/api/marketing/payment-links?tx_id=${encodeURIComponent(target.id)}`, { method: 'DELETE' })
      window.dispatchEvent(new CustomEvent('buffalo:channel-costs-updated', { detail: {} }))
      onSaved?.()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const currentLink = payment?.link ?? picked?.link ?? null

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Asociar pago a marketing</DialogTitle>
          <DialogDescription>
            El pago contará como coste del canal en el mes en que se hizo (p. ej. «Spreadit, inversión inicial» → Email outreach · Setup). Manda sobre el concepto del banco.
          </DialogDescription>
        </DialogHeader>

        {!payment && (
          <div className="space-y-2">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void search(q)
              }}
            >
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por concepto, proveedor o importe (p. ej. spreadit o 1200)" className="h-9 rounded-xl pl-9" />
              </div>
              <Button type="submit" size="sm" variant="outline" className="h-9 rounded-xl" disabled={busy}>
                Buscar
              </Button>
            </form>
            <div className="max-h-[260px] overflow-auto rounded-xl border border-gray-100">
              {results == null ? (
                <div className="flex justify-center py-6 text-gray-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : results.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-400">No hay gastos con eso en el último año.</p>
              ) : (
                results.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setPicked(p)
                      if (p.link) {
                        setChannel(p.link.channel)
                        setKind(p.link.cost_kind)
                        setNote(p.link.note ?? '')
                      }
                    }}
                    className={cn('flex w-full items-center gap-3 border-b border-gray-50 px-3 py-2 text-left text-sm last:border-0 hover:bg-gray-50', picked?.id === p.id && 'bg-blue-50')}
                  >
                    <span className="w-20 shrink-0 tabular-nums text-xs text-gray-500">{fmtDay(p.date)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-gray-900">{p.description || '—'}</span>
                      {p.link && <PaymentLinkBadge channel={p.link.channel} kind={p.link.cost_kind} />}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-gray-900">{eur(p.amount)}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {target && (
          <div className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50/60 p-3">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium text-gray-900">{target.description || 'Pago'}</span>
                <span className="text-xs text-gray-500">{fmtDay(target.date)}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{eur(target.amount)}</span>
            </div>
            {!fixedChannel && (
              <div>
                <p className="mb-1 text-xs font-medium text-gray-600">Canal</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(Object.keys(LINK_CHANNEL_LABEL) as LinkChannel[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setChannel(c)
                        setKind(KINDS[c][0])
                      }}
                      className={cn('rounded-xl border px-2 py-2 text-xs font-semibold', channel === c ? 'border-transparent text-white' : 'border-gray-200 bg-white text-gray-700')}
                      style={channel === c ? { background: LINK_CHANNEL_COLOR[c] } : undefined}
                    >
                      {LINK_CHANNEL_LABEL[c]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <p className="mb-1 text-xs font-medium text-gray-600">Qué es</p>
              <div className="flex flex-wrap gap-1.5">
                {KINDS[channel].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={cn('rounded-full px-3 py-1.5 text-xs font-medium', kind === k ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200')}
                  >
                    {LINK_KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-gray-600">Nota (opcional)</p>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: Spreadit, inversión inicial" className="h-9 rounded-xl" maxLength={300} />
            </div>
          </div>
        )}

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center gap-2">
          {currentLink && (
            <Button variant="ghost" size="sm" className="rounded-xl text-red-600" onClick={() => void unlink()} disabled={busy}>
              <Unlink className="mr-1.5 h-4 w-4" /> Quitar de marketing
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" className="rounded-xl" onClick={onClose}>
              Cancelar
            </Button>
            <Button size="sm" className="rounded-xl" onClick={() => void save()} disabled={busy || !target}>
              <Link2 className="mr-1.5 h-4 w-4" />
              {currentLink ? 'Cambiar asociación' : 'Asociar'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
