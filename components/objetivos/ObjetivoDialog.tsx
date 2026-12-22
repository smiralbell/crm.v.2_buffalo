'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Objetivo, ObjetivoPersona } from '@/lib/objetivos/types'

type Row = { key: number; id?: number; titulo: string; persona_id: number | null; persona: string | null }

/** Selector de persona; si la asignada ya no está en el CRM, se sigue viendo su nombre. */
export function PersonaSelect({ value, name, personas, onChange, className }: { value: number | null; name?: string | null; personas: ObjetivoPersona[]; onChange: (id: number | null) => void; className?: string }) {
  return (
    <select aria-label="Persona asignada" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className={className}>
      <option value="">Sin asignar</option>
      {value != null && !personas.some((p) => p.id === value) && <option value={value}>{name || 'Persona anterior'}</option>}
      {personas.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  )
}

/** Crear o editar un objetivo del equipo. */
export default function ObjetivoDialog({
  open,
  objetivo,
  personas,
  onClose,
  onSaved,
}: {
  open: boolean
  /** null = nuevo */
  objetivo: Objetivo | null
  personas: ObjetivoPersona[]
  onClose: () => void
  onSaved: (o: Objetivo) => void
}) {
  const nextKey = useRef(0)
  const [titulo, setTitulo] = useState('')
  const [fecha, setFecha] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const blank = (): Row => ({ key: nextKey.current++, titulo: '', persona_id: null, persona: null })

  useEffect(() => {
    if (!open) return
    setTitulo(objetivo?.titulo ?? '')
    setFecha(objetivo?.fecha_limite ?? '')
    setRows(objetivo?.tareas.length ? objetivo.tareas.map((t) => ({ key: nextKey.current++, id: t.id, titulo: t.titulo, persona_id: t.persona_id, persona: t.persona })) : [blank()])
    setError('')
  }, [open, objetivo])

  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)))

  const save = async () => {
    // Las filas vacías nuevas se ignoran; una tarea existente que se deja en blanco se quita
    const filled = rows.filter((r) => r.titulo.trim())
    const keep = new Set(filled.map((r) => r.id))
    const tareas = filled.map((r) => ({ id: r.id, titulo: r.titulo, persona_id: r.persona_id }))
    const quitar = (objetivo?.tareas ?? []).filter((t) => !keep.has(t.id)).map((t) => t.id)
    setSaving(true)
    setError('')
    try {
      const res = await fetch(objetivo ? `/api/objetivos/${objetivo.id}` : '/api/objetivos', {
        method: objetivo ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titulo, fecha_limite: fecha, tareas, ...(objetivo ? { quitar } : {}) }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'No se pudo guardar el objetivo')
      onSaved(json.objetivo)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el objetivo')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{objetivo ? 'Editar objetivo' : 'Nuevo objetivo'}</DialogTitle>
          <DialogDescription>Cada tarea que se tache hará avanzar el objetivo.</DialogDescription>
        </DialogHeader>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_170px]">
            <label className="block text-xs font-medium text-gray-500">
              Título
              <Input autoFocus required maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Lanzar la web nueva" className="mt-1 h-10 rounded-xl" />
            </label>
            <label className="block text-xs font-medium text-gray-500">
              Fecha límite
              <Input type="date" required value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-1 h-10 rounded-xl" />
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-500">Tareas</p>
            {rows.map((r, i) => (
              <div key={r.key} className="flex items-center gap-1.5">
                <Input
                  value={r.titulo}
                  maxLength={300}
                  aria-label={`Tarea ${i + 1}`}
                  placeholder="Qué hay que hacer"
                  onChange={(e) => patch(r.key, { titulo: e.target.value })}
                  onKeyDown={(e) => {
                    // Intro añade otra tarea en vez de guardar a medias
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                    e.preventDefault()
                    if (r.titulo.trim() && i === rows.length - 1) setRows((rs) => [...rs, blank()])
                  }}
                  autoFocus={i > 0 && !r.titulo && i === rows.length - 1}
                  className="h-10 min-w-0 flex-1 rounded-xl"
                />
                <PersonaSelect value={r.persona_id} name={r.persona} personas={personas} onChange={(id) => patch(r.key, { persona_id: id })} className="h-10 w-28 shrink-0 rounded-xl border border-gray-200 bg-white px-2 text-sm text-gray-700 sm:w-36" />
                <button type="button" aria-label={`Quitar tarea ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="flex h-10 w-8 shrink-0 items-center justify-center rounded-xl text-gray-400 hover:bg-gray-100 hover:text-gray-900">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 rounded-xl text-gray-600" onClick={() => setRows((rs) => [...rs, blank()])}>
              <Plus className="h-4 w-4" /> Añadir tarea
            </Button>
          </div>

          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" className="rounded-xl" disabled={saving} onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" className="rounded-xl" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {objetivo ? 'Guardar' : 'Crear objetivo'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
