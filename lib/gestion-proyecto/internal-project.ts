/**
 * Proyecto interno de la empresa: las tareas de Buffalo que no son de ningún cliente.
 *
 * Es una sola fila de `proyectos`, siempre con este id, sin lead, sin importes y con
 * es_buffalo = FALSE. Por eso no cuenta como cliente ni sale en Finanzas, Marketing
 * o Retención, pero sus tareas funcionan como las de cualquier proyecto.
 *
 * Sin dependencias de servidor: lo usan también los componentes.
 */
export const INTERNAL_PROJECT_ID = '00000000-0000-4000-8000-0000000b0ff0'
export const INTERNAL_PROJECT_NAME = 'Buffalo AI'
/** Marca legible en proyectos.config_ref (para quien lo busque por SQL). */
export const INTERNAL_PROJECT_REF = 'interno'

export function isInternalProject(id: string | null | undefined): boolean {
  return (id ?? '').toLowerCase() === INTERNAL_PROJECT_ID
}

/** Lo que pinta el botón de la pantalla Proyectos. */
export interface InternalProjectSummary {
  id: string
  name: string
  open_tasks: number
}
