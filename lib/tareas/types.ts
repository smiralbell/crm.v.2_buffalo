import type { ProjectTask } from '@/lib/gestion-proyecto/types'

/** De dónde viene una tarea del módulo Tareas. */
export type WorkTaskSource = 'personal' | 'project'

/**
 * Tarea del módulo Tareas: mismas columnas que una tarea de proyecto,
 * más de dónde viene. Las sueltas tienen `project_id` vacío.
 */
export interface WorkTask extends ProjectTask {
  source: WorkTaskSource
  /** Cómo se llama al cliente: su empresa (o el título del proyecto si la ficha no la tiene) */
  project_name: string | null
  /** El título del proyecto */
  project_title?: string | null
  /** Usuario al que pertenece una tarea suelta */
  owner_user_id: number | null
  /** Quién creó la tarea suelta (para "Asignada por …") */
  created_by_id: number | null
  created_by_name: string | null
  /** Respuesta de quien tiene la tarea, para quien la puso */
  response?: string | null
  response_at?: string | null
  response_by?: string | null
}

export interface WorkPerson {
  id: number
  name: string
  role: string
}

export interface WorkProject {
  id: string
  /** La empresa del cliente (o el título del proyecto si la ficha no la tiene) */
  name: string
  /** El título del proyecto */
  title?: string
}

export interface TareasResponse {
  tasks: WorkTask[]
  projects: WorkProject[]
  /** Solo admin: a quién se le pueden poner tareas sueltas */
  people: WorkPerson[]
  me: { id: number; name: string; role: string }
  /** Usuario cuyas tareas se están viendo (ficha de usuario o el propio) */
  scope_user: WorkPerson | null
}
