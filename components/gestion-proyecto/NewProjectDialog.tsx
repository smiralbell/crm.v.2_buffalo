'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PROJECT_SERVICE_TYPES } from '@/lib/gestion-proyecto/start-project.types'
import { cn } from '@/lib/utils'

type LeadOption = { id: number; name: string; empresa: string | null; email: string | null }

const field = 'h-9 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200'

/**
 * Pasar un lead a proyecto. Desde Proyectos se busca el lead; desde la ficha del lead ya viene elegido.
 * Al crearlo, el lead cuenta como cliente en todo el CRM.
 */
export default function NewProjectDialog({
  open,
  onOpenChange,
  lead,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  /** Lead ya elegido (desde su ficha) */
  lead?: LeadOption | null
}) {
  const router = useRouter()
  const [picked, setPicked] = useState<LeadOption | null>(lead ?? null)
  const [search, setSearch] = useState('')
  const [options, setOptions] = useState<LeadOption[]>([])
  const [searching, setSearching] = useState(false)
  const [name, setName] = useState('')
  const [service, setService] = useState<string>('voice_agent')
  const [setup, setSetup] = useState('')
  const [monthly, setMonthly] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setPicked(lead ?? null)
    setName(lead ? lead.empresa || lead.name : '')
    setSearch('')
    setOptions([])
    setSetup('')
    setMonthly('')
    setError(null)
    // Solo al abrir o cambiar de lead (el objeto puede llegar nuevo en cada render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead?.id])

  useEffect(() => {
    if (!open || picked || search.trim().length < 2) {
      setOptions([])
      return
    }
    let alive = true
    setSearching(true)
    const t = setTimeout(() => {
      fetch(`/api/leads?search=${encodeURIComponent(search.trim())}&pageSize=8`)
        .then((r) => (r.ok ? r.json() : { leads: [] }))
        .then((j) => {
          if (!alive) return
          type Row = { id: number; contact?: { nombre?: string | null; empresa?: string | null; email?: string | null } | null }
          setOptions(
            ((j.leads ?? []) as Row[]).map((l) => ({
              id: l.id,
              name: l.contact?.nombre || l.contact?.email || `Lead #${l.id}`,
              empresa: l.contact?.empresa ?? null,
              email: l.contact?.email ?? null,
            }))
          )
        })
        .finally(() => alive && setSearching(false))
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [search, picked, open])

  const create = async () => {
    if (!picked) return
    setSaving(true)
    setError(null)
    try {
      const r = await fetch('/api/gestion-proyecto/proyectos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_id: picked.id, name: name.trim() || undefined, service_type: service, setup_fee_eur: setup, monthly_fee_eur: monthly }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo crear el proyecto')
      onOpenChange(false)
      void router.push(`/gestion-proyecto/proyectos/${j.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuevo proyecto</DialogTitle>
          <DialogDescription>Al pasar a proyecto, el lead cuenta como cliente en todo el CRM (Marketing, embudo y finanzas).</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <label className="text-xs font-medium text-gray-600">Lead</label>
            {picked ? (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  <b className="font-medium text-gray-900">{picked.name}</b>
                  {picked.empresa && <span className="text-gray-500"> · {picked.empresa}</span>}
                </span>
                {!lead && (
                  <button type="button" className="shrink-0 text-xs font-medium text-gray-500 hover:text-gray-900" onClick={() => setPicked(null)}>
                    Cambiar
                  </button>
                )}
              </div>
            ) : (
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Busca por nombre, empresa o email" className="h-9 rounded-xl pl-9" />
                {(options.length > 0 || searching) && (
                  <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
                    {searching && options.length === 0 && <p className="px-3 py-2 text-sm text-gray-400">Buscando…</p>}
                    {options.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          setPicked(o)
                          setName(o.empresa || o.name)
                        }}
                        className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50"
                      >
                        <span className="font-medium text-gray-900">{o.name}</span>
                        {(o.empresa || o.email) && <span className="block text-xs text-gray-500">{[o.empresa, o.email].filter(Boolean).join(' · ')}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-gray-600">Nombre del proyecto</label>
            <input className={cn(field, 'mt-1')} value={name} onChange={(e) => setName(e.target.value)} placeholder="Empresa o nombre del proyecto" />
          </div>

          <div>
            <label className="text-xs font-medium text-gray-600">Servicio</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {PROJECT_SERVICE_TYPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setService(s.id)}
                  className={cn('rounded-full border px-3 py-1 text-xs font-medium', service === s.id ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50')}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-gray-600">Setup (€)</label>
              <input type="number" min={0} step="0.01" className={cn(field, 'mt-1')} value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="Opcional" />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600">Mensualidad (€)</label>
              <input type="number" min={0} step="0.01" className={cn(field, 'mt-1')} value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="Opcional" />
            </div>
          </div>

          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={create} disabled={!picked || saving}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Crear proyecto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
