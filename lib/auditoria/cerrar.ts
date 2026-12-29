import { createActivity } from '@/lib/crm/activities'
import { query } from '@/lib/db'
import { opsLink } from '@/lib/ops-alerts'
import { fichaParaIa } from './analizar'
import { apiEnTexto } from './apis'
import { listarApis } from './apis-store'
import { cierreEnTexto, CierreSchema, clasificar, montarCierre, SECCIONES, seccionesVisibles, type CierreCompleto } from './cierre'
import { fallarCierre, guardarCierre, leerCierre, ponerClasificacion, reservarCierre, revActual } from './cierre-store'
import { conversacionEnTexto } from './contexto'
import { evaluacionEnTexto } from './evaluaciones'
import { listarEvaluaciones } from './evaluaciones-store'
import { nombresDe } from './ficha'
import { fichaDe, idsDeSegmentos } from './ficha-store'
import { iaJson } from './ia'
import { preauditoriaEnTexto } from './preauditoria-texto'
import { todosLosSegmentos } from './segmentos-store'
import { leerReunion } from './store'
import type { Reunion } from './types'

/** Escribe el cierre de la auditoría cuando acaba la reunión. */

const SISTEMA = `Escribes el cierre de una auditoría de Buffalo AI (agencia española de automatización e inteligencia artificial para pymes). Lo va a leer alguien que NO estuvo en la reunión y tiene que entender qué necesita el cliente, qué se le puede ofrecer y qué falta para presupuestar.

Cómo escribes:
- Español de España, claro y concreto, aunque la reunión fuera en catalán. Con las cifras, nombres de programas y ejemplos que se dijeron.
- Solo lo que consta en lo que te doy. No rellenes huecos ni supongas: si de algo no se habló, deja el apartado vacío. Si dos cosas no cuadran, di las dos.
- Distingue lo que dijo el cliente de lo que propuso Buffalo.
- La ficha la ha revisado una persona: si no cuadra con la transcripción, vale la ficha.
- Nada de precios ni plazos que no se hablaran.
- Cada punto es una frase completa que se entiende sola. En "segs" pon los números [#] de los fragmentos donde se dice (los que tengas; nunca inventados). Si un punto viene de la investigación previa y no de la reunión, dilo en el texto («según su web»).

Apartados: ${SECCIONES.filter((s) => !['investigaciones', 'alternativas', 'viabilidad', 'pendiente'].includes(s.clave)).map((s) => `"${s.clave}" (${s.nombre.toLowerCase()})`).join(', ')}. En "procesos" explica cada proceso paso a paso: quién, con qué, cuánto tarda. En "automatizar" di qué parte haría el sistema y qué seguiría haciendo una persona. En "pasos", acciones ordenadas y quién las hace.

"resumen": 3 párrafos cortos separados por una línea en blanco: qué necesita el cliente, qué se le puede ofrecer y qué falta.

"pedir": TODO lo que hay que pedir al cliente, sin repetir, redactado para mandárselo a él (accesos, ejemplos reales, versiones de programas, personas de contacto, datos que quedaron en enviar, requisitos sin confirmar que solo él sabe). "imprescindible": true solo si sin eso no se puede presupuestar.
"dudas": dudas técnicas importantes que tiene que resolver alguien. "responsable": nombre de una persona de la reunión o "Buffalo AI". "accion": qué tiene que hacer exactamente, empezando por un verbo.
"reformular": null, salvo que con lo que se sabe la solución de la que se habló no se sostenga; entonces explica por qué en una frase.

JSON: {"resumen":"","secciones":{"cliente":[{"texto":"","segs":[0]}],"participantes":[],"negocio":[],"problemas":[],"procesos":[],"automatizar":[],"herramientas":[],"volumenes":[],"reglas":[],"excepciones":[],"funcionalidades":[],"pruebas":[],"pasos":[]},"pedir":[{"texto":"","para_que":"","imprescindible":false}],"dudas":[{"texto":"","responsable":"","accion":""}],"reformular":null}`

async function fuentes(r: Reunion) {
  const [{ ficha }, apis, evaluaciones] = await Promise.all([fichaDe(r.id), listarApis({ reunionId: r.id }), listarEvaluaciones(r.id)])
  return { reunion: r, ficha, apis, evaluaciones }
}

/** Todo lo que necesita la pantalla. De paso deja al día la clasificación que se ve en las listas. */
export async function cierreCompleto(r: Reunion): Promise<CierreCompleto & { secciones: ReturnType<typeof seccionesVisibles> | null; texto: string | null }> {
  const [f, x] = await Promise.all([leerCierre(r.id), fuentes(r)])
  const c = f?.datos ?? null
  const cl = c ? clasificar(c, x) : null
  if (cl) await ponerClasificacion(r.id, cl.estado)
  const secciones = c ? seccionesVisibles(c, x) : null
  const ids = secciones ? Array.from(new Set(Object.values(secciones).flatMap((s) => s.puntos.flatMap((p) => p.segs)))) : []
  const citas: CierreCompleto['citas'] = {}
  if (ids.length) {
    const nombres = nombresDe(x.ficha)
    const { rows } = await query<{ id: string; hablante: string; texto: string; en: Date }>(`SELECT id, hablante, texto, en FROM auditoria_segmentos WHERE reunion_id = $1::uuid AND id = ANY($2::bigint[])`, [r.id, ids])
    for (const s of rows) citas[Number(s.id)] = { hablante: nombres[s.hablante] || s.hablante, texto: s.texto, en: new Date(s.en).toISOString() }
  }
  const email = r.contact_id ? (await query<{ email: string | null }>(`SELECT email FROM contacts WHERE id = $1`, [r.contact_id])).rows[0]?.email ?? null : null
  return {
    estado: f?.estado ?? 'no',
    error: f?.error ?? null,
    cierre: c,
    clasificacion: cl,
    generado_at: f?.generado_at ?? null,
    editado_at: f?.editado_at ?? null,
    editado_por: f?.editado_por ?? null,
    desfasado: Boolean(c && f && (await revActual(r.id)) > f.rev),
    se_puede_deshacer: Boolean(f?.hay_anterior),
    citas,
    email,
    secciones,
    texto: c && cl ? cierreEnTexto(c, x, cl) : null,
  }
}

/** El acta queda en el historial del lead y se actualiza cuando cambia. */
export async function apuntarCierre(r: Reunion): Promise<void> {
  if (!r.contact_id) return
  const { texto } = await cierreCompleto(r)
  if (!texto) return
  const body = `${texto.slice(0, 20_000)}\n\n${opsLink(`/leads/auditorias/${r.id}`)}`
  const { rowCount } = await query(
    `UPDATE crm_activities SET body = $2, updated_at = NOW() WHERE contact_id = $1 AND kind = 'meeting' AND meta->>'source' = 'auditoria_cierre' AND meta->>'meeting_id' = $3`,
    [r.contact_id, body, r.id]
  )
  if (rowCount) return
  await createActivity({
    contactId: r.contact_id,
    leadId: r.lead_id,
    kind: 'meeting',
    title: `Auditoría: ${r.titulo}`.slice(0, 200),
    body,
    meta: { source: 'auditoria_cierre', meeting_id: r.id, fecha: r.inicio, presencial: r.modalidad === 'presencial', transcrita: true },
    createdBy: 'Cierre automático',
  })
}

export async function cerrar(reunionId: string): Promise<boolean> {
  if (!process.env.OPENROUTER_API_KEY) return false
  if (!(await reservarCierre(reunionId))) return false
  try {
    const r = await leerReunion(reunionId)
    if (!r) return false
    const rev = await revActual(reunionId)
    const [x, segs] = await Promise.all([fuentes(r), todosLosSegmentos(reunionId)])
    const listas = x.evaluaciones.filter((e) => e.datos)
    const user = [
      `# Reunión\n${r.titulo}, ${new Date(r.inicio).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' })}. Cliente: ${r.nombre}${r.empresa ? `, ${r.empresa}` : ''}.`,
      r.preauditoria ? `# Investigación de antes de la reunión\n${preauditoriaEnTexto(r.preauditoria).slice(0, 9000)}` : '',
      `# Ficha\n${fichaParaIa(x.ficha)}`,
      x.apis.some((a) => a.datos) ? `# APIs investigadas\n${x.apis.filter((a) => a.datos).map(apiEnTexto).join('\n\n').slice(0, 16_000)}` : '',
      listas.length ? `# Viabilidad evaluada\n${listas.map((e) => evaluacionEnTexto(e.datos!, e.elegida)).join('\n\n').slice(0, 20_000)}` : '',
      segs.length ? `# Transcripción\n${conversacionEnTexto(segs, x.ficha, 160_000)}` : '# Transcripción\nNo hay: escribe el cierre solo con la ficha.',
    ]
      .filter(Boolean)
      .join('\n\n')
    const { datos } = await iaJson({ system: SISTEMA, user, schema: CierreSchema, maxTokens: 14_000, timeoutMs: 420_000 })
    const validos = await idsDeSegmentos(reunionId)
    // Tarda minutos: si entre medias alguien ha editado o investigado algo, se monta sobre lo último
    for (let i = 0; i < 5; i++) {
      const [antes, ahora] = await Promise.all([leerCierre(reunionId), fuentes(r)])
      const c = montarCierre(datos, ahora, validos, antes?.datos ?? null)
      if (await guardarCierre(reunionId, { datos: c, version: antes?.version ?? 0, rev, clasificacion: clasificar(c, ahora).estado })) break
      if (i === 4) throw new Error('El acta se estaba editando. Vuelve a intentarlo.')
    }
    await apuntarCierre(r).catch((e) => console.warn('[auditorias] historial', e instanceof Error ? e.message : e))
    return true
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.warn('[auditorias] cerrar', reunionId, m)
    await fallarCierre(reunionId, m)
    return false
  }
}
