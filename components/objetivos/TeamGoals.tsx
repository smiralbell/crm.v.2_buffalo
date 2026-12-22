'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Check, MoreHorizontal, Pencil, Plus, Target, Trash2 } from 'lucide-react'
import ObjetivoDialog, { PersonaSelect } from '@/components/objetivos/ObjetivoDialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { toIsoDay } from '@/lib/marketing/date-range'
import { deadlineInfo, objetivoProgress, sortObjetivos, type DeadlineTone } from '@/lib/objetivos/progress'
import type { Objetivo, ObjetivoPersona, ObjetivoTarea } from '@/lib/objetivos/types'
import { cn } from '@/lib/utils'

const TONE: Record<DeadlineTone, string> = {
  done: 'bg-emerald-50 text-emerald-800',
  late: 'bg-red-50 text-red-700',
  soon: 'bg-amber-50 text-amber-800',
  ok: 'bg-gray-100 text-gray-600',
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'No se pudo guardar. Vuelve a intentarlo.')
  return json
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

/** Objetivos del equipo: cada tarea tachada hace avanzar su barra. */
export default function TeamGoals() {
  const [items, setItems] = useState<Objetivo[]>([])
  const [personas, setPersonas] = useState<ObjetivoPersona[]>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<{ objetivo: Objetivo | null } | null>(null)
  const [toDelete, setToDelete] = useState<Objetivo | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const json = await call('/api/objetivos', 'GET')
      setItems(json.objetivos)
      setPersonas(json.personas)
      setLoaded(true)
    } catch {
      setError('No se pudieron cargar los objetivos del equipo.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const setHecha = (tareaId: number, hecha: boolean) =>
    setItems((list) => list.map((o) => ({ ...o, tareas: o.tareas.map((t) => (t.id === tareaId ? { ...t, hecha } : t)) })))

  const toggle = async (t: ObjetivoTarea) => {
    setError('')
    setHecha(t.id, !t.hecha)
    try {
      await call(`/api/objetivos/tareas/${t.id}`, 'PATCH', { hecha: !t.hecha })
    } catch (e) {
      setHecha(t.id, t.hecha)
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  const addTarea = async (o: Objetivo, titulo: string, persona_id: number | null) => {
    setError('')
    try {
      const { tarea } = await call(`/api/objetivos/${o.id}`, 'POST', { titulo, persona_id })
      setItems((list) => list.map((x) => (x.id === o.id ? { ...x, tareas: [...x.tareas, tarea] } : x)))
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
      return false
    }
  }

  const remove = async (o: Objetivo) => {
    setError('')
    try {
      await call(`/api/objetivos/${o.id}`, 'DELETE')
      setItems((list) => list.filter((x) => x.id !== o.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  return (
    <section id="objetivos-equipo" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-gray-900 sm:text-lg">Objetivos del equipo</h2>
        {loaded && (
          <Button type="button" size="sm" className="h-9 gap-1.5 rounded-xl" onClick={() => setDialog({ objetivo: null })}>
            <Plus className="h-4 w-4" /> Nuevo objetivo
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
          {!loaded && (
            <button type="button" onClick={() => void load()} className="shrink-0 font-medium underline">
              Reintentar
            </button>
          )}
        </div>
      )}

      {loading && !loaded ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl bg-gray-100" />
          ))}
        </div>
      ) : loaded && items.length === 0 ? (
        <button
          type="button"
          onClick={() => setDialog({ objetivo: null })}
          className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-8 text-center transition-colors hover:border-emerald-400"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Target className="h-5 w-5" />
          </span>
          <span className="text-sm font-semibold text-gray-900">Crea el primer objetivo</span>
          <span className="text-sm text-gray-500">Un título, una fecha límite y las tareas de cada persona.</span>
        </button>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sortObjetivos(items).map((o) => (
            <GoalCard key={o.id} objetivo={o} personas={personas} onToggle={toggle} onAdd={addTarea} onEdit={() => setDialog({ objetivo: o })} onDelete={() => setToDelete(o)} />
          ))}
        </div>
      )}

      <ObjetivoDialog
        open={!!dialog}
        objetivo={dialog?.objetivo ?? null}
        personas={personas}
        onClose={() => setDialog(null)}
        onSaved={(saved) => {
          setItems((list) => (list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved]))
          setDialog(null)
        }}
      />

      <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar «{toDelete?.titulo}»?</AlertDialogTitle>
            <AlertDialogDescription>Desaparecerá del dashboard con todas sus tareas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl bg-red-600 hover:bg-red-700" onClick={() => toDelete && void remove(toDelete)}>
              Borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

function GoalCard({
  objetivo,
  personas,
  onToggle,
  onAdd,
  onEdit,
  onDelete,
}: {
  objetivo: Objetivo
  personas: ObjetivoPersona[]
  onToggle: (t: ObjetivoTarea) => void
  onAdd: (o: Objetivo, titulo: string, persona_id: number | null) => Promise<boolean>
  onEdit: () => void
  onDelete: () => void
}) {
  const { done, total, pct, completed } = objetivoProgress(objetivo.tareas)
  const deadline = deadlineInfo(objetivo.fecha_limite, toIsoDay(new Date()), completed)
  const [adding, setAdding] = useState(false)
  const [titulo, setTitulo] = useState('')
  const [persona, setPersona] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!titulo.trim() || saving) return
    setSaving(true)
    if (await onAdd(objetivo, titulo.trim(), persona)) setTitulo('')
    setSaving(false)
  }

  const [y, m, d] = objetivo.fecha_limite.split('-').map(Number)
  const fecha = new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <article className={cn('rounded-2xl border bg-white p-4 sm:p-5', completed ? 'border-emerald-200' : 'border-gray-200')}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-gray-900">{objetivo.titulo}</h3>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Opciones de ${objetivo.titulo}`} className="-mr-2 -mt-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-gray-400 hover:bg-gray-100 hover:text-gray-900">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-xl">
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil className="mr-2 h-4 w-4" /> Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onDelete} className="text-red-600">
              <Trash2 className="mr-2 h-4 w-4" /> Borrar
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span className="inline-flex items-center gap-1">
          <CalendarDays className="h-3.5 w-3.5" /> {fecha}
        </span>
        <span className={cn('rounded-full px-2 py-0.5 font-medium', TONE[deadline.tone])}>{deadline.label}</span>
      </div>

      <div className="mt-4 flex items-end justify-between">
        <span className="text-2xl font-bold tracking-tight text-gray-900">{pct}%</span>
        <span className="text-xs text-gray-500">
          {done} de {total} {total === 1 ? 'tarea' : 'tareas'}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Avance de ${objetivo.titulo}`}>
        <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>

      <ul className="-mx-2 mt-3 max-h-72 overflow-y-auto">
        {objetivo.tareas.map((t) => (
          <li key={t.id}>
            <button type="button" role="checkbox" aria-checked={t.hecha} onClick={() => onToggle(t)} className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-gray-50">
              <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors', t.hecha ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-gray-300 bg-white')}>
                {t.hecha && <Check className="h-3.5 w-3.5" />}
              </span>
              <span className={cn('min-w-0 flex-1 break-words text-sm', t.hecha ? 'text-gray-400 line-through' : 'text-gray-800')}>{t.titulo}</span>
              {t.persona && (
                <span title={t.persona} aria-label={`Asignada a ${t.persona}`} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-200 text-[10px] font-semibold text-gray-700">
                  {initials(t.persona)}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>

      {adding ? (
        <form
          className="mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <input
            autoFocus
            value={titulo}
            maxLength={300}
            onChange={(e) => setTitulo(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
            placeholder="Qué hay que hacer"
            aria-label="Nueva tarea"
            className="h-10 w-full rounded-xl border border-gray-200 px-3 text-sm"
          />
          <div className="flex items-center gap-2">
            <PersonaSelect value={persona} personas={personas} onChange={setPersona} className="h-9 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-2 text-sm text-gray-700" />
            <Button type="button" variant="ghost" size="sm" className="h-9 rounded-xl" onClick={() => setAdding(false)}>
              Cerrar
            </Button>
            <Button type="submit" size="sm" className="h-9 rounded-xl" disabled={!titulo.trim() || saving}>
              Añadir
            </Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-xl text-xs font-medium text-gray-500 hover:text-gray-900">
          <Plus className="h-3.5 w-3.5" /> Añadir tarea
        </button>
      )}
    </article>
  )
}
