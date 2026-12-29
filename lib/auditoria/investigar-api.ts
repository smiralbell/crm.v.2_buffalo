import { z } from 'zod'
import { createActivity } from '@/lib/crm/activities'
import { query } from '@/lib/db'
import { pedirSeguro } from '@/lib/http-seguro'
import { apiEnTexto, aplicarInvestigacion, CAMPOS_API, enlacesDe, InvestigacionSchema, limpiarInvestigacion, type ApiGuardada, type EstadoEnlace, type InvestigacionApi } from './apis'
import { fallarApi, guardarApi, leerApi, reservarApi } from './apis-store'
import { apuntarCierre } from './cerrar'
import { cambiarFicha } from './ficha-store'
import { fallaPorInternet, iaJson, modeloAuditoria } from './ia'
import { leerReunion } from './store'

/** Investiga la API de un programa con fuentes que se puedan abrir y comprobar. */

const SISTEMA = `Eres quien investiga la parte técnica en Buffalo AI (agencia española de automatización e inteligencia artificial). Tienes que averiguar si un programa que usa un cliente se puede conectar con otros sistemas, y demostrarlo con enlaces. Escribes en español de España, claro, para alguien que no es programador.

Cómo investigas:
1. Identifica el programa exacto: fabricante, web oficial, y las versiones o modalidades (nube, escritorio, plan). Muchos programas tienen varias con nombres parecidos y API distinta: dilo.
2. Busca la documentación OFICIAL de la API (portal de desarrolladores, centro de ayuda del fabricante). Ábrela y léela; no te quedes con el resumen del buscador.
3. Para cada operación pedida, busca el punto concreto de la documentación que la permite o la impide.
4. Mira autenticación, permisos o plan necesario, límites, costes, webhooks y entorno de pruebas.
5. Mira conectores (Zapier, Make, n8n, el propio mercado del fabricante) y alternativas si la API no llega: importar ficheros, correo, base de datos local, exportaciones programadas, automatizar la pantalla como último recurso.

Reglas de evidencia:
- "documentado": una página que has abierto lo dice. Pon su url exacta.
- "bloqueado": una página fiable dice que NO se puede. Pon su url. Que no lo encuentres no es estar bloqueado.
- "incierto": todo lo demás.
- No uses nunca "probado": eso solo lo marca una persona.
- No inventes enlaces, precios ni nombres de operaciones. Distingue lo que dice el fabricante de lo que dicen terceros (foros, integradores): si es de terceros, dilo en el texto.
- Si no encuentras API, "api": "no_localizada" y explica qué has mirado. NUNCA digas que no existe: hay APIs que solo se dan a clientes o partners. El siguiente paso es preguntar al fabricante.

JSON: {"programa":"nombre exacto","fabricante":"","web":"https://…","version":"versiones y modalidad: qué cambia entre ellas","api":"publica|restringida|no_localizada","resumen":"2-4 frases: qué se puede hacer y con qué condiciones","documentacion":[{"titulo":"","url":""}],"campos":{${CAMPOS_API.map(([k, n]) => `"${k}":{"texto":"${n}","url":null}`).join(',')}},"operaciones":[{"operacion":"tal y como se ha pedido","viabilidad":"documentado|incierto|bloqueado","explicacion":"cómo se hace o por qué no","url":null}],"conectores":[{"texto":"","url":null}],"alternativas":[{"texto":"","url":null}],"siguiente_paso":"una acción concreta","cambios":null}
Omite los campos de los que no hayas encontrado nada.`

/** ¿Abre de verdad? Solo «no existe» cuenta como caído: muchas webs no dejan entrar a programas. */
export async function comprobarEnlace(url: string): Promise<EstadoEnlace> {
  try {
    await pedirSeguro(url, 3_000_000)
    return 'ok'
  } catch (e) {
    const m = e instanceof Error ? `${(e as NodeJS.ErrnoException).code || ''} ${e.message}` : ''
    if (/Respuesta (404|410)|ENOTFOUND/.test(m)) return 'caido'
    return /Demasiado grande/.test(m) ? 'ok' : 'sin_comprobar'
  }
}

export async function comprobarEnlaces(urls: string[]): Promise<Map<string, EstadoEnlace>> {
  const out = new Map<string, EstadoEnlace>()
  const cola = urls.slice(0, 40)
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let u = cola.shift(); u; u = cola.shift()) out.set(u, await comprobarEnlace(u))
    })
  )
  return out
}

export async function investigar(a: ApiGuardada): Promise<InvestigacionApi> {
  const ops = a.pedidas.length ? a.pedidas : ['Leer y crear los datos principales (clientes, pedidos, facturas…) desde otro sistema']
  const user = [
    `Programa: ${a.programa}`,
    a.url ? `Web o enlace que nos han dado: ${a.url}` : '',
    `Operaciones que interesan:\n${ops.map((o) => `- ${o}`).join('\n')}`,
    a.datos ? `Ya se investigó el ${a.investigada_at?.slice(0, 10)}. Comprueba si sigue vigente y pon en "cambios" qué ha cambiado (o "Sin cambios"). Lo anterior:\n${apiEnTexto(a)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
  const { datos, citas } = await iaJson({ system: SISTEMA, user, schema: InvestigacionSchema, internet: true, maxTokens: 9000, timeoutMs: 420_000 })
  // Las citas son páginas que el buscador ha devuelto: existen
  const estados = await comprobarEnlaces(enlacesDe(datos))
  for (const c of citas) if (!estados.has(c.url)) estados.set(c.url, 'sin_comprobar')
  return limpiarInvestigacion(datos, estados, a.datos, citas)
}

/** Actualiza la viabilidad en las fichas de las reuniones donde sale y lo deja en el historial de cada lead. */
export async function repartir(a: ApiGuardada, conHistorial = true): Promise<void> {
  for (const u of a.usos) {
    await cambiarFicha(u.reunion_id, (f) => aplicarInvestigacion(f, a)).catch((e) => console.warn('[apis] ficha', e instanceof Error ? e.message : e))
    const r = await leerReunion(u.reunion_id)
    if (!r?.contact_id) continue
    // Si ya estaba cerrada, su estado puede cambiar con lo que se acaba de saber
    await apuntarCierre(r).catch((e) => console.warn('[apis] cierre', e instanceof Error ? e.message : e))
    if (!conHistorial) continue
    const body = apiEnTexto(a)
    const { rowCount } = await query(
      `UPDATE crm_activities SET body = $2, updated_at = NOW() WHERE contact_id = $1 AND kind = 'note' AND meta->>'source' = 'auditoria_api' AND meta->>'api_id' = $3`,
      [r.contact_id, body, a.id]
    )
    if (rowCount) continue
    await createActivity({ contactId: r.contact_id, leadId: r.lead_id, kind: 'note', title: `API investigada: ${a.programa}`, body, meta: { source: 'auditoria_api', api_id: a.id, meeting_id: r.id }, createdBy: 'Auditorías' }).catch((e) =>
      console.warn('[apis] historial', e instanceof Error ? e.message : e)
    )
  }
}

/** Tarda entre 1 y 5 minutos: se lanza y la pantalla va preguntando. */
export async function investigarApi(id: string): Promise<void> {
  if (!(await reservarApi(id))) return
  try {
    const a = await leerApi(id)
    if (!a) return
    await guardarApi(id, await investigar(a))
    const nueva = await leerApi(id)
    if (nueva) await repartir(nueva)
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.warn('[apis]', id, m)
    await fallarApi(id, fallaPorInternet(e) ? 'La IA no puede buscar en internet: revisa la cuenta de OpenRouter o AUDITORIA_MODEL' : m)
  }
}

// ——— Empezar por un trozo de la conversación ———

const Identificado = z.object({
  programa: z.string().trim().max(80).nullish().transform((v) => v || null),
  url: z.string().url().nullish().catch(null).transform((v) => v || null),
  operaciones: z.array(z.string().trim().min(1).max(160)).catch([]).default([]),
})

/** De qué programa se habla en un fragmento y qué se quiere hacer con él. */
export async function identificarPrograma(fragmento: string, contexto: string): Promise<z.output<typeof Identificado>> {
  const { datos } = await iaJson({
    system: `Lees un trozo de una reunión con un cliente y dices de qué programa informático se habla y qué operaciones habría que hacer con él desde otro sistema. La transcripción puede tener el nombre mal escrito: si reconoces el programa, pon su nombre correcto; si no estás seguro de cuál es, "programa": null. Operaciones: frases cortas en español que empiezan por un verbo («Crear pedidos en borrador»), 4 como mucho.
JSON: {"programa":null,"url":null,"operaciones":[""]}`,
    user: `Contexto:\n${contexto}\n\nFragmento:\n${fragmento}`,
    schema: Identificado,
    modelo: modeloAuditoria(),
    maxTokens: 600,
    timeoutMs: 45_000,
  })
  return { ...datos, operaciones: datos.operaciones.slice(0, 4) }
}

// ——— Correo al fabricante ———

const Correo = z.object({ para: z.string().trim().catch('').default(''), asunto: z.string().trim().min(3).max(200), cuerpo: z.string().trim().min(20).max(5000) })

/** Redacta un borrador. No se envía nunca desde aquí: lo revisa y lo manda una persona. */
export async function redactarCorreo(a: ApiGuardada, quien: string): Promise<z.output<typeof Correo>> {
  const { datos } = await iaJson({
    system: `Redactas un correo corto y educado de Buffalo AI (agencia de automatización) al fabricante de un programa para preguntar por su API. En español, o en inglés si el fabricante no atiende en español. Pregunta solo lo que no se sabe: si hay API o conexión, para qué versión, cómo se pide acceso, si permite las operaciones concretas, costes y entorno de pruebas. No digas quién es el cliente ni inventes que ya lo somos. Preguntas numeradas. Firma: ${quien}, Buffalo AI.
"para": la dirección de contacto o soporte técnico SOLO si aparece en la información; si no, "".
JSON: {"para":"","asunto":"","cuerpo":""}`,
    user: `Programa: ${a.programa}\nOperaciones que necesitamos:\n${a.pedidas.map((o) => `- ${o}`).join('\n') || '- Leer y crear datos'}\n\nLo que ya sabemos:\n${apiEnTexto(a)}`,
    schema: Correo,
    maxTokens: 1500,
    timeoutMs: 60_000,
  })
  return { ...datos, para: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.para) ? datos.para : '' }
}
