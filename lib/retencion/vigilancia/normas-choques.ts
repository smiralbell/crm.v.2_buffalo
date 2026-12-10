import type { Norma } from '@/lib/retencion/qa/types'
import type { Choque, Eleccion, UnifItem } from './normas-filtro'

/**
 * Contradicciones entre normas: «el agente trata de usted» cuando ya hay una que dice «tutea». El filtro
 * las busca con la IA y aquí se anotan en cada punto y se decide qué pasa al resolverlas. Nunca se
 * resuelven solas.
 */

/** Puntos que se comparan en cada llamada a la IA. */
export const CHOQUES_BATCH = 60

type NormaBasica = Pick<Norma, 'code' | 'estado' | 'regla'>

/** Al «revisar las activas», cada norma activa entra como un punto con este id. */
export const esPuntoDeActiva = (id: string) => id.startsWith('a-')

/** Los puntos que pueden contradecir algo: normas nuevas o cambiadas sin decidir y, al revisar todas, las activas. */
export function puntosParaChoques(items: UnifItem[]): UnifItem[] {
  return items.filter((i) => i.decision === 'pendiente' && i.tipo === 'norma' && i.accion !== 'retirar' && (i.accion !== 'ya_existe' || esPuntoDeActiva(i.id)))
}

function texto(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/**
 * Anota lo que devuelve la IA (`{choques:[{punto, contra, explicacion}]}`). Solo valen parejas que
 * existen; cada pareja se anota una vez, en lo más nuevo. Un punto que contradice una norma activa
 * pasa a «cambia esa norma»: aprobarlo la sustituye, nunca quedan las dos sin querer.
 */
export function aplicarChoques(items: UnifItem[], raw: unknown, normas: NormaBasica[]): { items: UnifItem[]; nuevos: number } {
  const lista = raw && typeof raw === 'object' && Array.isArray((raw as { choques?: unknown }).choques) ? (raw as { choques: unknown[] }).choques : []
  const activas = new Map(normas.filter((n) => n.estado === 'activa').map((n) => [n.code.toUpperCase(), n]))
  const out = items.map((i) => ({ ...i, choques: i.choques ? [...i.choques] : undefined }))
  const porId = new Map(out.map((i) => [i.id, i]))
  const validos = new Set(puntosParaChoques(items).map((i) => i.id))
  const buscar = (ref: string): { punto: UnifItem | null; norma: string | null } => {
    const code = ref.toUpperCase()
    const p = porId.get(ref)
    if (p) return esPuntoDeActiva(p.id) ? { punto: p, norma: p.norma } : { punto: p, norma: null }
    if (activas.has(code)) return { punto: porId.get(`a-${activas.get(code)!.code}`) ?? null, norma: activas.get(code)!.code }
    return { punto: null, norma: null }
  }
  const vistas = new Set<string>()
  for (const c of out.flatMap((i) => (i.choques || []).map((x) => ({ a: i, x })))) {
    vistas.add([c.a.norma && esPuntoDeActiva(c.a.id) ? c.a.norma : c.a.id, c.x.norma || c.x.punto].sort().join('|'))
  }
  let nuevos = 0
  for (const x of lista) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    let a = buscar(texto(o.punto, 60))
    let b = buscar(texto(o.contra, 60))
    const esNuevo = (r: typeof a) => Boolean(r.punto && !esPuntoDeActiva(r.punto.id))
    // La contradicción se anota en lo nuevo; entre dos nuevos, en el de fecha más reciente
    if (!esNuevo(a) && esNuevo(b)) [a, b] = [b, a]
    else if (esNuevo(a) && esNuevo(b) && (b.punto!.fecha || '') > (a.punto!.fecha || '')) [a, b] = [b, a]
    const destino = a.punto
    if (!destino || !validos.has(destino.id)) continue
    const contraNorma = b.norma
    const contraPunto = contraNorma ? null : b.punto && validos.has(b.punto.id) ? b.punto.id : null
    if (!contraNorma && !contraPunto) continue
    if (contraPunto === destino.id || (esPuntoDeActiva(destino.id) && contraNorma === destino.norma)) continue
    const clave = [esPuntoDeActiva(destino.id) ? destino.norma : destino.id, contraNorma || contraPunto].sort().join('|')
    if (vistas.has(clave)) continue
    vistas.add(clave)
    const choque: Choque = {
      norma: contraNorma,
      punto: contraPunto,
      texto: contraNorma ? activas.get(contraNorma.toUpperCase())?.regla || '' : porId.get(contraPunto!)!.regla,
      explicacion: texto(o.explicacion, 300) || 'Dicen cosas que no se pueden cumplir a la vez.',
    }
    destino.choques = [...(destino.choques || []), choque]
    nuevos++
    if (contraNorma && !esPuntoDeActiva(destino.id)) {
      const yaCambiaUnaDeEllas = destino.accion === 'modificar' && destino.choques.some((k) => k.norma === destino.norma)
      if (!yaCambiaUnaDeEllas) {
        destino.accion = 'modificar'
        destino.norma = contraNorma
      }
    }
  }
  return { items: out, nuevos }
}

/** Los puntos con una contradicción sin resolver. */
export function conChoque(items: UnifItem[]): UnifItem[] {
  return items.filter((i) => i.decision === 'pendiente' && (i.choques?.length ?? 0) > 0)
}

export type PlanChoque = {
  /** Normas activas que hay que retirar */
  retirar: string[]
  /** Otros puntos que se descartan */
  descartar: string[]
  /** Cómo se aprueba este punto; null = no se aprueba */
  aprobar: { accion: 'nueva' | 'modificar'; norma: string | null } | null
}

/**
 * Qué pasa al elegir: «nueva» (vale lo de este punto), «anterior» (vale lo que ya había) o «las_dos»
 * (no se contradicen). En un punto de una norma activa, «nueva» significa «me quedo con esta».
 */
export function planChoque(item: UnifItem, eleccion: Eleccion): PlanChoque {
  const choques = item.choques || []
  const normas = Array.from(new Set(choques.map((c) => c.norma).filter((c): c is string => Boolean(c))))
  const puntos = choques.map((c) => c.punto).filter((c): c is string => Boolean(c))
  const nada: PlanChoque = { retirar: [], descartar: [], aprobar: null }

  if (esPuntoDeActiva(item.id)) {
    const mejora = item.accion === 'modificar' && item.norma ? { accion: 'modificar' as const, norma: item.norma } : null
    if (eleccion === 'nueva') return { retirar: normas, descartar: puntos, aprobar: mejora }
    if (eleccion === 'anterior') return { ...nada, retirar: item.norma ? [item.norma] : [] }
    return { ...nada, aprobar: mejora }
  }

  if (eleccion === 'anterior') return nada
  if (eleccion === 'nueva') {
    const sustituye = item.norma && normas.includes(item.norma) ? item.norma : (normas[0] ?? (item.accion === 'modificar' ? item.norma : null))
    return {
      retirar: normas.filter((c) => c !== sustituye),
      descartar: puntos,
      aprobar: sustituye ? { accion: 'modificar', norma: sustituye } : { accion: 'nueva', norma: null },
    }
  }
  const cambiaOtra = item.accion === 'modificar' && item.norma && !normas.includes(item.norma)
  return { ...nada, aprobar: cambiaOtra ? { accion: 'modificar', norma: item.norma } : { accion: 'nueva', norma: null } }
}
