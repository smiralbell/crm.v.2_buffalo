import type { Objetivo } from '@/lib/objetivos/types'

/** Avance de un objetivo: tareas tachadas sobre el total. Sin tareas, 0 %. */
export function objetivoProgress(tareas: { hecha: boolean }[]): { done: number; total: number; pct: number; completed: boolean } {
  const total = tareas.length
  const done = tareas.filter((t) => t.hecha).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, completed: total > 0 && done === total }
}

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

export type DeadlineTone = 'done' | 'late' | 'soon' | 'ok'

/** Texto y tono de la fecha límite. `today` en YYYY-MM-DD. */
export function deadlineInfo(fechaLimite: string, today: string, completed: boolean): { label: string; tone: DeadlineTone } {
  if (completed) return { label: 'Conseguido', tone: 'done' }
  const days = dayNumber(fechaLimite) - dayNumber(today)
  if (days < 0) return { label: days === -1 ? 'Venció ayer' : `Venció hace ${-days} días`, tone: 'late' }
  if (days === 0) return { label: 'Vence hoy', tone: 'soon' }
  if (days === 1) return { label: 'Vence mañana', tone: 'soon' }
  return { label: `Quedan ${days} días`, tone: days <= 7 ? 'soon' : 'ok' }
}

/** Primero lo que está abierto, por fecha límite; al final, lo conseguido. */
export function sortObjetivos(list: Objetivo[]): Objetivo[] {
  return [...list].sort((a, b) => {
    const ca = objetivoProgress(a.tareas).completed
    const cb = objetivoProgress(b.tareas).completed
    if (ca !== cb) return ca ? 1 : -1
    return a.fecha_limite.localeCompare(b.fecha_limite) || a.id - b.id
  })
}
