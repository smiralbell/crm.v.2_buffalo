import { extractJson } from '@/lib/retencion/qa/brain-format'
import { qaChat, qaModel, type ChatUsage } from '@/lib/retencion/qa/llm'
import { RunStopped } from '@/lib/retencion/run-control'
import { anotar } from '../registro/contexto'
import { addAlias, createTipo, listTipos } from './tipos-store'
import { agruparInput, AGRUPAR_PROMPT, clave, indice, OTRAS, parseSemillas, planAgrupar, resolver, SEMBRAR_PROMPT, SIN_CONSULTA, SUGERIR_PROMPT, type NombreSinAgrupar, type Tipo } from './tipos'
import type { TipoEnConv } from './types'

/** La parte con IA de los tipos de consulta: primeros tipos, juntar nombres repetidos y proponer instrucciones. */

export type Pedir = (system: string, user: string, para: string) => Promise<Record<string, unknown> | null>

/** Una petición suelta a la IA (fuera de una revisión): devuelve el JSON o null si no se pudo leer. */
export function pedirSolo(model: string = qaModel(), meter?: (u: ChatUsage) => void): Pedir {
  return async (system, user, para) => {
    const r = await qaChat(
      [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      { json: true, effort: 'low', model, maxTokens: 6000, para }
    )
    meter?.(r.usage)
    try {
      const j = extractJson(r.text)
      return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
}

const sinFallar = async <T>(que: string, f: () => Promise<T>): Promise<T | null> => {
  try {
    return await f()
  } catch (e) {
    if (e instanceof RunStopped) throw e
    anotar(`No se ha podido ${que}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, 'aviso')
    return null
  }
}

/**
 * Un cliente sin tipos todavía: se proponen los primeros a partir de cómo funciona su sistema y de las
 * instrucciones de su asistente. Las instrucciones que salgan del prompt quedan SIN CONFIRMAR hasta que una persona las dé por buenas.
 */
export async function sembrarTipos(proyectoId: string, o: { nombre: string; sistema: string; manual: string | null; pedir: Pedir }): Promise<Tipo[]> {
  const actuales = await listTipos(proyectoId)
  if (actuales.length) return actuales
  const j = await sinFallar('proponer los primeros tipos de consulta', () =>
    o.pedir(
      SEMBRAR_PROMPT,
      [`Cliente: ${o.nombre}`, `SISTEMA:\n${o.sistema.slice(0, 12_000)}`, o.manual ? `INSTRUCCIONES DE SU ASISTENTE:\n${o.manual.slice(0, 20_000)}` : '(no se han podido leer las instrucciones de su asistente)'].join('\n\n'),
      'proponer los primeros tipos de consulta'
    )
  )
  const semillas = parseSemillas(j)
  for (const s of semillas) await createTipo(proyectoId, { nombre: s.nombre, descripcion: s.descripcion, instruccion: s.instruccion, instruccion_ok: false, origen: 'ia' })
  if (semillas.length) anotar(`Primeros tipos de consulta de este cliente: ${semillas.map((s) => s.nombre).join(', ')}`)
  return listTipos(proyectoId)
}

/** Los nombres de tipo que la IA puso en estas conversaciones y que todavía no llevan a ningún tipo del cliente. */
export function nombresSinAgrupar(convs: { tipo?: TipoEnConv | null }[], tipos: Tipo[]): NombreSinAgrupar[] {
  const idx = indice(tipos)
  const m = new Map<string, NombreSinAgrupar>()
  for (const c of convs) {
    const n = c.tipo?.nombre
    if (!n || resolver(n, idx)) continue
    const k = clave(n)
    const cur = m.get(k) || { nombre: n, veces: 0, ejemplos: [] }
    cur.veces++
    if (c.tipo?.resumen && cur.ejemplos.length < 2) cur.ejemplos.push(c.tipo.resumen)
    m.set(k, cur)
  }
  return Array.from(m.values()).sort((a, b) => b.veces - a.veces)
}

/**
 * Junta los nombres nuevos con los tipos que ya hay (o crea tipos nuevos). Ninguna conversación se queda sin tipo:
 * si la IA falla, cada nombre pasa a ser su propio tipo (hasta el máximo) y el resto a «Otras consultas».
 */
export async function consolidarTipos(proyectoId: string, convs: { tipo?: TipoEnConv | null }[], pedir: Pedir): Promise<{ creados: number; unidos: number }> {
  let tipos = await listTipos(proyectoId)
  let sin = nombresSinAgrupar(convs, tipos)
  if (!sin.length) return { creados: 0, unidos: 0 }
  let creados = 0
  // Los dos tipos de sistema salen sin preguntar a la IA
  for (const [nombre, descripcion] of [
    [SIN_CONSULTA, 'La persona no pidió nada: solo saludó, se equivocó de sitio o no contestó.'],
    [OTRAS, 'Consultas poco frecuentes que no encajan en ningún otro tipo.'],
  ] as const) {
    if (sin.some((n) => clave(n.nombre) === clave(nombre))) {
      await createTipo(proyectoId, { nombre, descripcion, origen: 'ia' })
      creados++
    }
  }
  tipos = await listTipos(proyectoId)
  sin = sin.filter((n) => ![clave(SIN_CONSULTA), clave(OTRAS)].includes(clave(n.nombre)))
  if (!sin.length) return { creados, unidos: 0 }

  const j = await sinFallar('juntar los nombres de los tipos de consulta', () => pedir(AGRUPAR_PROMPT, agruparInput(tipos, sin), 'juntar los tipos de consulta'))
  const plan = planAgrupar(j, tipos, sin)
  for (const t of plan.crear) {
    await createTipo(proyectoId, { nombre: t.nombre, descripcion: t.descripcion, origen: 'ia' })
    creados++
  }
  tipos = await listTipos(proyectoId)
  const idx = indice(tipos)
  let unidos = 0
  const porTipo = new Map<string, string[]>()
  for (const a of plan.alias) {
    const t = resolver(a.tipo, idx)
    if (!t) continue
    porTipo.set(t.id, [...(porTipo.get(t.id) || []), a.nombre])
    unidos++
  }
  for (const [id, nombres] of Array.from(porTipo.entries())) await addAlias(proyectoId, id, nombres)
  anotar(`Tipos de consulta: ${creados} nuevos y ${unidos} nombres unidos a un tipo que ya existía`)
  return { creados, unidos }
}

/** Una instrucción propuesta para un tipo, a partir de las instrucciones del asistente y de casos reales. No se guarda: la revisa una persona. */
export async function sugerirInstruccion(o: { tipo: Tipo; manual: string | null; casos: string[]; pedir: Pedir }): Promise<{ instruccion: string; apoyo: string } | null> {
  const j = await o.pedir(
    SUGERIR_PROMPT,
    [
      `TIPO DE CONSULTA: ${o.tipo.nombre}${o.tipo.descripcion ? ` · ${o.tipo.descripcion}` : ''}`,
      o.manual ? `INSTRUCCIONES DE SU ASISTENTE:\n${o.manual.slice(0, 20_000)}` : '(no se han podido leer las instrucciones de su asistente)',
      `CASOS REALES (resumidos):\n${o.casos.slice(0, 12).map((c) => `- ${c}`).join('\n') || '(todavía ninguno)'}`,
    ].join('\n\n'),
    'proponer una instrucción'
  )
  const ins = typeof j?.instruccion === 'string' ? j.instruccion.trim().slice(0, 1200) : ''
  if (!ins) return null
  return { instruccion: ins, apoyo: typeof j?.apoyo === 'string' ? j.apoyo.trim().slice(0, 120) : 'propuesta mía' }
}
