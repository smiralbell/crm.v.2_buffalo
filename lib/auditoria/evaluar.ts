import { createActivity } from '@/lib/crm/activities'
import { query } from '@/lib/db'
import { fichaParaIa } from './analizar'
import { apiEnTexto } from './apis'
import { listarApis } from './apis-store'
import { TECNOLOGIA_BUFFALO } from './buffalo-tech'
import { apuntarCierre } from './cerrar'
import { conversacionEnTexto, proyectosNuestros } from './contexto'
import { evaluacionEnTexto, EvaluacionSchema, limpiarEvaluacion, type Evaluacion, type EvaluacionGuardada } from './evaluaciones'
import { fallarEvaluacion, guardarEvaluacion, leerEvaluacion, listarEvaluaciones, reservarEvaluacion } from './evaluaciones-store'
import { fichaDe } from './ficha-store'
import { fallaPorInternet, iaJson } from './ia'
import { preauditoriaEnTexto } from './preauditoria-texto'
import { todosLosSegmentos } from './segmentos-store'
import { leerReunion } from './store'
import type { Reunion } from './types'

/** Razona cómo resolver un problema del cliente con todo lo que se sabe de él. */

const SISTEMA = `Eres quien diseña soluciones en Buffalo AI (agencia española de automatización e inteligencia artificial para pymes). Te dan un problema concreto de un cliente y todo lo que se sabe de él. Tu trabajo es que quien hace la auditoría, aunque no sea técnico, pueda explicar cómo se resolvería y qué falta por saber.

Cómo razonas:
1. Entiende el problema dentro de su proceso real: volumen, quién lo hace, reglas, excepciones, programas.
2. Plantea entre 2 y 4 alternativas de verdad distintas (no la misma con otro nombre). Incluye siempre la más sencilla que podría bastar, aunque no lleve IA o sea un cambio de proceso.
3. Prefiere lo que Buffalo ya tiene o ya ha hecho si encaja; no lo fuerces si no encaja.
4. Mira las conexiones: si una alternativa necesita un programa del cliente, ponlo en "depende_de". Usa lo investigado sobre sus APIs. No digas que una conexión funciona si no está documentada o probada. Si está bloqueada, busca otro camino.
5. Cuenta el mantenimiento: qué se rompe, cuándo y quién lo arregla.
6. Deja siempre que una persona revise lo que sea delicado (dinero, pedidos, datos legales) si no hay motivo para lo contrario.

Reglas:
- Español de España, frases cortas, sin jerga. "como_funciona" se explica paso a paso como se lo contarías al cliente.
- "fiabilidad" es una estimación: en "fiabilidad_motivo" di en qué se basa. No inventes porcentajes, precios ni plazos.
- "pedir_al_cliente": cosas concretas que nos tiene que dar (accesos, ejemplos reales, a quién preguntar). "pruebas": lo que hay que probar antes de presupuestar.
- Lo que des por hecho sin que nadie lo haya dicho va en "supuestos".
- "descartadas": opciones que has pensado y no convienen, y por qué.
- "similares": solo proyectos de la lista, con su id exacto, y qué se aprovecharía. Si ninguno se parece, lista vacía.
- "recomendada": el nombre exacto de una de tus alternativas. "por_que": por qué esa y no las otras, en 2 a 4 frases.

JSON: {"problema":"el problema con tus palabras, 1-3 frases","alternativas":[{"nombre":"","como_funciona":"","tecnologia":[""],"complejidad":"baja|media|alta","fiabilidad":"baja|media|alta","fiabilidad_motivo":"","mantenimiento":"baja|media|alta","ventajas":[""],"limitaciones":[""],"pedir_al_cliente":[""],"pruebas":[""],"depende_de":[{"programa":"","operacion":""}]}],"recomendada":"","por_que":"","descartadas":[{"nombre":"","por_que":""}],"similares":[{"proyecto_id":"","aprovecha":""}],"supuestos":[""]}`

export async function evaluar(r: Reunion, e: EvaluacionGuardada): Promise<Evaluacion> {
  const [{ ficha }, segs, apis, proyectos, otras] = await Promise.all([fichaDe(r.id), todosLosSegmentos(r.id), listarApis({ reunionId: r.id }), proyectosNuestros(), listarEvaluaciones(r.id)])
  const trozo = segs.filter((s) => e.segs.includes(s.id)).map((s) => `${s.hablante}: ${s.texto}`).join('\n')
  const previas = otras.filter((o) => o.id !== e.id && o.datos)
  const user = [
    `# El problema\n${e.pregunta || 'Sale de este trozo de la conversación.'}${trozo ? `\n\nLo que se ha dicho:\n${trozo}` : ''}`,
    `# Cliente\n${r.nombre}${r.empresa ? `, ${r.empresa}` : ''}`,
    r.preauditoria ? `# Lo que se sabía antes\n${preauditoriaEnTexto(r.preauditoria).slice(0, 9000)}` : '',
    `# Ficha de la reunión\n${fichaParaIa(ficha)}`,
    apis.some((a) => a.datos) ? `# APIs investigadas\n${apis.filter((a) => a.datos).map(apiEnTexto).join('\n\n').slice(0, 16_000)}` : '# APIs investigadas\nNinguna todavía.',
    previas.length ? `# Otros problemas ya evaluados en esta reunión\n${previas.map((o) => `- ${o.datos!.problema} → ${o.elegida || o.datos!.recomendada}`).join('\n')}` : '',
    `# Lo que Buffalo ya tiene\n${TECNOLOGIA_BUFFALO.map((x) => `- ${x.nombre}: ${x.para}`).join('\n')}`,
    proyectos.length ? `# Proyectos de Buffalo\n${proyectos.map((p) => `- ${p.id} · ${p.nombre}: ${p.detalle}`).join('\n').slice(0, 14_000)}` : '',
    segs.length ? `# Conversación\n${conversacionEnTexto(segs, ficha, 70_000, e.segs)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')

  const pedir = (internet: boolean) =>
    iaJson({
      system: SISTEMA,
      user: internet ? `${user}\n\nPuedes buscar en internet para comprobar herramientas, límites o conectores. No pongas en las búsquedas el nombre del cliente ni datos suyos.` : user,
      schema: EvaluacionSchema,
      internet,
      maxTokens: 9000,
      timeoutMs: 300_000,
    })
  let res: Awaited<ReturnType<typeof pedir>>
  try {
    res = await pedir(true)
  } catch (err) {
    if (!fallaPorInternet(err)) throw err
    res = await pedir(false)
  }
  return limpiarEvaluacion(res.datos, ficha, proyectos, res.citas)
}

export async function apuntarEvaluacion(r: Reunion, e: EvaluacionGuardada): Promise<void> {
  if (!r.contact_id || !e.datos) return
  const body = evaluacionEnTexto(e.datos, e.elegida)
  const { rowCount } = await query(
    `UPDATE crm_activities SET body = $2, updated_at = NOW() WHERE contact_id = $1 AND kind = 'note' AND meta->>'source' = 'auditoria_viabilidad' AND meta->>'evaluacion_id' = $3`,
    [r.contact_id, body, e.id]
  )
  await apuntarCierre(r).catch((x) => console.warn('[auditorias] cierre', x instanceof Error ? x.message : x))
  if (rowCount) return
  await createActivity({
    contactId: r.contact_id,
    leadId: r.lead_id,
    kind: 'note',
    title: `Viabilidad evaluada: ${(e.pregunta || e.datos.problema).slice(0, 150)}`,
    body,
    meta: { source: 'auditoria_viabilidad', evaluacion_id: e.id, meeting_id: r.id },
    createdBy: 'Auditorías',
  })
}

export async function hacerEvaluacion(id: string): Promise<void> {
  if (!(await reservarEvaluacion(id))) return
  try {
    const e = await leerEvaluacion(id)
    const r = e && (await leerReunion(e.reunion_id))
    if (!e || !r) return
    await guardarEvaluacion(id, await evaluar(r, e))
    const nueva = await leerEvaluacion(id)
    if (nueva) await apuntarEvaluacion(r, nueva).catch((x) => console.warn('[auditorias] historial', x instanceof Error ? x.message : x))
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.warn('[auditorias] evaluar', id, m)
    await fallarEvaluacion(id, m)
  }
}
