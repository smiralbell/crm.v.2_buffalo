/** Objetivos del equipo (Dashboard): un título, una fecha límite y tareas que se tachan. */

export type ObjetivoTarea = {
  id: number
  titulo: string
  persona_id: number | null
  /** Nombre de la persona asignada (se guarda por si deja de ser usuario del CRM) */
  persona: string | null
  hecha: boolean
}

export type Objetivo = {
  id: number
  titulo: string
  /** YYYY-MM-DD */
  fecha_limite: string
  tareas: ObjetivoTarea[]
}

export type ObjetivoPersona = { id: number; name: string }

export type ObjetivosResponse = { objetivos: Objetivo[]; personas: ObjetivoPersona[] }
