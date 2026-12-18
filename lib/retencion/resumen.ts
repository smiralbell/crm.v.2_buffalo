import type { Estado } from './vigilancia/types'

/**
 * El resumen de cada proyecto en la portada de Retención: un color, una frase y las cifras de ahora.
 * Solo reglas fijas y sin acceso a datos: lo usan el servidor y la pantalla.
 */

export type Salud = 'bien' | 'mejorar' | 'hoy' | 'sin_datos'

export const SALUD_LABEL: Record<Salud, string> = {
  bien: 'Todo bien',
  mejorar: 'Por mejorar',
  hoy: 'Hacer hoy',
  sin_datos: 'Sin revisar',
}

/** Lo que se lee de la base para un proyecto. */
export type DatosResumen = {
  incidencias: number
  tickets: number
  tickets_urgentes: number
  /** Conectores MCP del cliente y cuántos no responden */
  mcp: number
  mcp_con_fallo: number
  /** Conectores a los que les falta iniciar sesión */
  mcp_sin_sesion: number
  /** La última persona que habló con el sistema, según Vigilancia */
  ultima_consulta: string | null
  vigilancia_activa: boolean
  revision: {
    dia: string
    at: string
    estado: Estado | null
    razones: string[]
    total: number | null
    revisadas: number | null
    /** false: la revisión no pudo contar las conversaciones, así que su total no vale */
    verificable: boolean
    /** Por qué no pudo */
    motivo: string | null
    /** Incumplimientos y dudas de esa revisión */
    avisos: number
  } | null
}

export type ResumenProyecto = {
  salud: Salud
  /** Por qué tiene ese color, de lo más importante a lo menos */
  motivos: string[]
  ultima_consulta: string | null
  /** total null: no se pudo contar; el motivo dice por qué */
  revision: { dia: string; at: string; total: number | null; revisadas: number | null; motivo: string | null } | null
  vigilancia_activa: boolean
  /** null: no se ha podido contar */
  incidencias: number | null
  tickets: number | null
  mcp: number
}

/** Cuando falla la lectura: se ve el proyecto, sin afirmar que está bien */
export const SIN_LEER: ResumenProyecto = {
  salud: 'sin_datos',
  motivos: ['No se ha podido leer su estado ahora. Vuelve a intentarlo en un rato'],
  ultima_consulta: null,
  revision: null,
  vigilancia_activa: false,
  incidencias: null,
  tickets: null,
  mcp: 0,
}

export const SIN_DATOS: DatosResumen = {
  incidencias: 0,
  tickets: 0,
  tickets_urgentes: 0,
  mcp: 0,
  mcp_con_fallo: 0,
  mcp_sin_sesion: 0,
  ultima_consulta: null,
  vigilancia_activa: false,
  revision: null,
}

const n = (num: number, uno: string, varios: string) => `${num} ${num === 1 ? uno : varios}`

/** A partir de aquí la última revisión ya no dice cómo está hoy (hay una al día) */
const REVISION_VIEJA_MS = 48 * 3_600_000

/**
 * Las incidencias y los tickets se cuentan ahora mismo; los que salían en la revisión se ignoran,
 * para que uno ya resuelto no deje el proyecto en rojo hasta mañana.
 */
export function resumirProyecto(d: DatosResumen, ahora: Date = new Date()): ResumenProyecto {
  const hoy: string[] = []
  const mejorar: string[] = []

  if (d.incidencias) hoy.push(n(d.incidencias, 'incidencia abierta', 'incidencias abiertas'))
  if (d.tickets_urgentes) hoy.push(n(d.tickets_urgentes, 'ticket urgente', 'tickets urgentes'))

  const r = d.revision
  const vieja = Boolean(r && ahora.getTime() - new Date(r.at).getTime() > REVISION_VIEJA_MS)
  const deLaRevision = (r?.razones || []).filter((x) => !/incidencia|ticket/i.test(x))
  if (r?.estado === 'rojo') {
    if (deLaRevision.length) hoy.push(...deLaRevision)
    else if (r.avisos) mejorar.push(n(r.avisos, 'conversación por mejorar', 'conversaciones por mejorar'))
  } else if (r?.estado === 'naranja') {
    mejorar.push(...(deLaRevision.length ? deLaRevision : ['hay conversaciones por mejorar']))
  }

  const normales = d.tickets - d.tickets_urgentes
  if (normales > 0) mejorar.push(n(normales, 'ticket sin resolver', 'tickets sin resolver'))
  if (d.mcp_con_fallo) mejorar.push(n(d.mcp_con_fallo, 'conexión MCP con fallo', 'conexiones MCP con fallo'))
  if (d.mcp_sin_sesion) mejorar.push('falta iniciar sesión en el MCP')
  if (d.vigilancia_activa && vieja) mejorar.push('hace más de dos días que no se revisa')

  let salud: Salud
  let motivos = [...hoy, ...mejorar]
  // No cambia el color, pero se dice: sin contar, la revisión no ha comprobado nada
  if (motivos.length && r && !r.verificable) motivos.push('la última revisión no pudo contar las conversaciones')
  if (hoy.length) salud = 'hoy'
  else if (mejorar.length) salud = 'mejorar'
  else if (r && !vieja && r.estado !== 'gris' && r.estado !== null) {
    salud = 'bien'
    motivos = [r.total === 0 ? 'Sin conversaciones en la última revisión' : 'Nada abierto y las conversaciones, en orden']
  } else {
    salud = 'sin_datos'
    motivos = [
      r?.estado === 'gris'
        ? 'Nada abierto, pero no se han podido comprobar las conversaciones'
        : vieja
          ? 'Nada abierto, pero la última revisión es antigua'
          : 'Nada abierto. Todavía no se revisan sus conversaciones',
    ]
  }

  return {
    salud,
    motivos,
    ultima_consulta: d.ultima_consulta,
    revision: r ? { dia: r.dia, at: r.at, total: r.verificable ? r.total : null, revisadas: r.revisadas, motivo: r.verificable ? null : r.motivo || 'No se pudieron contar las conversaciones' } : null,
    vigilancia_activa: d.vigilancia_activa,
    incidencias: d.incidencias,
    tickets: d.tickets,
    mcp: d.mcp,
  }
}

/** «hace 5 min», «hace 3 h», «ayer», «hace 4 días», «12 nov». */
export function haceCuanto(iso: string | null, ahora: Date = new Date()): string {
  if (!iso) return '—'
  const t = new Date(iso)
  const min = Math.floor((ahora.getTime() - t.getTime()) / 60_000)
  if (Number.isNaN(min)) return '—'
  if (min < 1) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const diaDe = (d: Date) => Date.parse(d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }))
  const dias = Math.round((diaDe(ahora) - diaDe(t)) / 86_400_000)
  const horas = Math.floor(min / 60)
  if (dias === 0 || horas < 6) return `hace ${horas} h`
  if (dias === 1) return 'ayer'
  if (dias < 30) return `hace ${dias} días`
  return t.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })
}

/** Lo que contesta el MCP del cliente: la última consulta o por qué no se sabe. */
export type UltimaViva = { at: string | null; /** El MCP da el día, pero no la hora */ solo_dia: boolean; motivo: string | null }

/** «hoy», «ayer», «hace 4 días»: para fechas sin hora. */
function haceDias(iso: string, ahora: Date): string {
  const hoy = ahora.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
  const dias = Math.round((Date.parse(hoy) - Date.parse(iso.slice(0, 10))) / 86_400_000)
  return dias <= 0 ? 'hoy' : dias === 1 ? 'ayer' : `hace ${dias} días`
}

/**
 * Lo que se enseña en «Última consulta»: la más reciente entre lo que dice el MCP ahora y lo que vio
 * Vigilancia. `viva` sin definir: todavía se está preguntando; null: no ha contestado.
 */
export function textoUltimaConsulta(deVigilancia: string | null, viva: UltimaViva | null | undefined, ahora: Date = new Date()): string {
  const v = viva?.at
  // Una fecha sin hora solo gana si es de un día posterior: en el mismo día, Vigilancia sabe la hora
  if (v && viva && (!deVigilancia || (viva.solo_dia ? v.slice(0, 10) > deVigilancia.slice(0, 10) : v > deVigilancia))) {
    return viva.solo_dia ? haceDias(v, ahora) : haceCuanto(v, ahora)
  }
  if (deVigilancia) return haceCuanto(deVigilancia, ahora)
  if (viva === undefined) return 'preguntando…'
  return viva?.motivo || 'el MCP no contesta'
}

/** Del que peor está al que mejor */
export const ORDEN_SALUD: Salud[] = ['hoy', 'mejorar', 'sin_datos', 'bien']
/** El estado de todos a la vez (el punto de la portada): el del que peor está. */
export function saludGeneral(lista: Salud[]): Salud {
  return ORDEN_SALUD.find((s) => lista.includes(s)) ?? 'sin_datos'
}
