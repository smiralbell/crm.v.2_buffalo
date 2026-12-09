/**
 * Orden en que se encienden los nodos del flujo de normas (A mano / Desde tareas → Filtro → Normas / Referencias).
 * Las cajas del final solo se encienden cuando el filtro ha terminado y no queda nada por decidir; si no hay
 * fuentes que filtrar (todo entró por otras vías) valen por lo que ya hay.
 */
export type CadenaNormas = {
  /** Ya se han cargado los datos del flujo. */
  cargado: boolean
  /** La IA está filtrando ahora mismo. */
  filtrando: boolean
  /** Fuentes que hay (textos a mano y tareas). */
  fuentes: number
  /** Estado de la última pasada del filtro. */
  unif: 'running' | 'ok' | 'error' | 'stopped' | null
  /** Puntos de la última pasada que esperan una decisión. */
  porDecidir: number
}

/** El filtro ha terminado y todo está decidido. */
export function filtroHecho(c: CadenaNormas): boolean {
  return !c.filtrando && c.unif === 'ok' && c.porDecidir === 0
}

/** Las normas y las referencias pueden encenderse. */
export function salidasListas(c: CadenaNormas): boolean {
  return c.cargado && !c.filtrando && (c.fuentes === 0 || filtroHecho(c))
}
