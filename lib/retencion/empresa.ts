import { query } from '@/lib/db'

/**
 * En Retención y en los mensajes, cada cliente se llama como su EMPRESA (como la conocen los socios),
 * no con el título del proyecto. La empresa sale de la ficha del contacto (la del lead del proyecto o,
 * si no, la del contacto del proyecto). Sin empresa en la ficha, se usa el título del proyecto.
 */

export type NombreCliente = {
  proyecto_id: string
  /** Cómo se le llama: la empresa (o el título del proyecto si la ficha no la tiene) */
  name: string
  /** El título del proyecto */
  proyecto: string
  empresa: string | null
}

type Fila = { proyecto_id: string; proyecto: string | null; empresa: string | null }

/** Pone nombre a cada uno. Si dos proyectos son de la misma empresa, se distinguen con el título. Pura. */
export function ponerNombres(filas: Fila[]): NombreCliente[] {
  const veces = new Map<string, number>()
  for (const f of filas) {
    const e = f.empresa?.trim().toLowerCase()
    if (e) veces.set(e, (veces.get(e) || 0) + 1)
  }
  return filas.map((f) => {
    const proyecto = f.proyecto?.trim() || 'Proyecto'
    const empresa = f.empresa?.trim() || null
    const repetida = empresa ? (veces.get(empresa.toLowerCase()) || 0) > 1 : false
    const corto = proyecto.length > 40 ? `${proyecto.slice(0, 39).trimEnd()}…` : proyecto
    return { proyecto_id: f.proyecto_id, proyecto, empresa, name: empresa ? (repetida ? `${empresa} (${corto})` : empresa) : proyecto }
  })
}

const EMPRESA_SQL = `
  SELECT p.id::text AS proyecto_id, p.name AS proyecto,
         COALESCE(NULLIF(TRIM(cl.empresa), ''), NULLIF(TRIM(cp.empresa), '')) AS empresa
    FROM proyectos p
    LEFT JOIN leads l ON l.id = p.lead_id
    LEFT JOIN contacts cl ON cl.id = l.contact_id
    LEFT JOIN contacts cp ON cp.id = p.contact_id
   WHERE p.id::text = ANY($1::text[])`

/** El nombre de varios proyectos a la vez. Si la consulta falla, cae al título del proyecto. */
export async function nombresDeCliente(proyectoIds: string[]): Promise<Map<string, NombreCliente>> {
  if (!proyectoIds.length) return new Map()
  let filas: Fila[]
  try {
    filas = (await query<Fila>(EMPRESA_SQL, [proyectoIds])).rows
  } catch (e) {
    console.warn('[retencion] no se pudo leer la empresa', e instanceof Error ? e.message : e)
    filas = (
      await query<{ proyecto_id: string; proyecto: string }>(`SELECT id::text AS proyecto_id, name AS proyecto FROM proyectos WHERE id::text = ANY($1::text[])`, [proyectoIds]).catch(
        () => ({ rows: [] as { proyecto_id: string; proyecto: string }[] })
      )
    ).rows.map((r) => ({ ...r, empresa: null }))
  }
  return new Map(ponerNombres(filas.filter((f) => f.proyecto_id)).map((n) => [n.proyecto_id, n]))
}

export async function nombreDeCliente(proyectoId: string): Promise<string> {
  return (await nombresDeCliente([proyectoId])).get(proyectoId)?.name || 'Cliente'
}
