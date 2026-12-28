import { useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Search, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { refreshProjectDevelopers } from '@/components/gestion-proyecto/AssigneePicker'
import { cn } from '@/lib/utils'

export interface ProjectPerson {
  id: number
  name: string
  email: string
  role?: string
}

const ROLE_LABEL: Record<string, string> = {
  admin: 'Administrador',
  developer: 'Developer',
  project_manager: 'Project manager',
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?'
}

/** Quién lleva el proyecto: se marca a la gente y se guarda (solo administradores). */
export function ProjectPeopleDialog({
  projectId,
  projectName,
  open,
  onOpenChange,
  onSaved,
}: {
  projectId: string
  projectName?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (people: ProjectPerson[]) => void
}) {
  const [people, setPeople] = useState<ProjectPerson[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    setLoaded(false)
    setError('')
    setQuery('')
    fetch(`/api/gestion-proyecto/proyectos/${projectId}/developers`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'No se pudo cargar el equipo. Cierra y vuelve a intentarlo.')
        if (!alive) return
        const assigned: ProjectPerson[] = d.developers || []
        const assignable: ProjectPerson[] = d.assignable || []
        // Si alguien del proyecto ya no sale en la lista (cambió de rol), se enseña igual para poder quitarlo
        const missing = assigned.filter((a) => !assignable.some((p) => p.id === a.id))
        // Primero los que ya están; el orden no cambia al marcar
        const isIn = (p: ProjectPerson) => assigned.some((a) => a.id === p.id)
        setPeople([...assignable, ...missing].sort((a, b) => Number(isIn(b)) - Number(isIn(a)) || a.name.localeCompare(b.name, 'es')))
        setSelected(assigned.map((a) => a.id))
        setLoaded(true)
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [open, projectId])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)) : people
  }, [people, query])

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`/api/gestion-proyecto/proyectos/${projectId}/developers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_ids: selected }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar. Vuelve a intentarlo.')
      refreshProjectDevelopers(projectId)
      onSaved?.(d.developers || [])
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar. Vuelve a intentarlo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader className="px-0 pr-6 text-left">
          <DialogTitle className="break-words">Personas{projectName ? ` · ${projectName}` : ''}</DialogTitle>
          <DialogDescription>
            Quien marques verá el proyecto y podrá recibir sus tareas. Al quitar a alguien, deja de verlo.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
          </div>
        ) : (
          loaded && (
            <>
              {people.length > 8 && (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar persona"
                    className="rounded-xl pl-9"
                  />
                </div>
              )}
              {shown.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-400">
                  {people.length === 0 ? 'No hay nadie en el equipo. Crea a la persona en Usuarios.' : 'Nadie con ese nombre.'}
                </p>
              ) : (
                <ul className="-mx-1 max-h-[50vh] space-y-1 overflow-y-auto px-1 py-0.5">
                  {shown.map((p) => {
                    const on = selected.includes(p.id)
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          disabled={saving}
                          onClick={() => setSelected((prev) => (on ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ring-1 transition-colors disabled:opacity-60',
                            on ? 'bg-emerald-50 ring-emerald-200' : 'bg-white ring-black/5 hover:bg-gray-50'
                          )}
                        >
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                              on ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'
                            )}
                          >
                            {initials(p.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-gray-900">{p.name}</span>
                            <span className="block truncate text-xs text-gray-500">
                              {[ROLE_LABEL[p.role ?? ''], p.email].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                              on ? 'bg-emerald-600 text-white' : 'ring-1 ring-gray-300'
                            )}
                          >
                            {on && <Check className="h-3 w-3" />}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )
        )}

        {error && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{error}</p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="rounded-xl" disabled={saving} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" className="rounded-xl" disabled={saving || !loaded} onClick={() => void save()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Guardar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Nombres de quien lleva el proyecto. Con `onEdit`, se pulsa para cambiarlos. */
export function PeopleTags({
  people,
  onEdit,
  className,
}: {
  people: { id: number; name: string }[]
  onEdit?: () => void
  className?: string
}) {
  const tags = people.map((p) => (
    <span
      key={p.id}
      className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800 ring-1 ring-indigo-100"
    >
      {p.name}
    </span>
  ))
  if (!onEdit) return tags.length ? <div className={cn('flex flex-wrap gap-1.5', className)}>{tags}</div> : null
  return (
    <button
      type="button"
      onClick={(e) => {
        // La tarjeta entera es un enlace al proyecto
        e.preventDefault()
        e.stopPropagation()
        onEdit()
      }}
      className={cn('flex min-h-[32px] flex-wrap items-center gap-1.5 rounded-xl px-2 py-1 transition-colors hover:bg-gray-100', className)}
      title="Elegir quién lleva este proyecto"
    >
      {tags}
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-gray-600 ring-1 ring-gray-200">
        <UserPlus className="h-3 w-3" />
        {tags.length ? 'Cambiar' : 'Asignar persona'}
      </span>
    </button>
  )
}
