import { consultarCasos, FILTROS, resumenRevision, type Filtro } from '@/lib/retencion/vigilancia/consulta'
import { findVigProject, pdfForProject, statusLines } from '@/lib/retencion/vigilancia/delivery'
import { preguntasTexto } from '@/lib/retencion/vigilancia/experiencia'
import { experienciaSemana } from '@/lib/retencion/vigilancia/weekly'
import { listVigRuns } from '@/lib/retencion/vigilancia/store'

/**
 * Vigilancia de los clientes desde el WhatsApp de los socios:
 * «¿cómo están los clientes?» → el semáforo · «¿cuáles son las dudosas?» / «¿qué ha incumplido?» → los casos ·
 * «informe Vicente» → el PDF del día · «mejoras Vicente» → el PDF de la semana.
 * Solo para socios: el agente del equipo no tiene estas herramientas.
 */

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[] = []) {
  return { type: 'function' as const, function: { name, description, parameters: { type: 'object', properties, required } } }
}

const CLIENTE = { type: 'string', description: 'Nombre o parte del nombre del cliente/proyecto. Se puede omitir si solo hay un cliente con vigilancia.' }

export const VIGILANCIA_TOOLS = [
  tool(
    'vigilancia_estado',
    'Cómo van las revisiones de la vigilancia de los clientes. Sin cliente: el semáforo de todos con su última revisión. Con cliente: las cinco preguntas de la última semana (satisfacción, resolución, fricción, naturalidad y paso a una persona, con sus avisos) y el historial día a día (contactos, conversaciones, mensajes, llamadas, incumplimientos, dudosas, sin revisar, coste). Para «¿cómo están los clientes?», «¿todo bien en X?», «¿cuántas conversaciones hubo?», «¿cuánto cuesta?».',
    { cliente: CLIENTE }
  ),
  tool(
    'vigilancia_casos',
    'El detalle de lo revisado: por cada contacto, nombre, teléfono, DNI, qué pasó, qué norma incumple o deja en duda, por qué, la frase literal y qué cambiar. Para «¿cuáles son las dudosas?», «¿qué pasa con ellas?», «¿qué ha incumplido?», «¿a quién hay que llamar?», «¿qué pasó con Fulano?».',
    {
      cliente: CLIENTE,
      filtro: {
        type: 'string',
        enum: FILTROS,
        description:
          'problemas (incumplen y dudosas, por defecto), incumplen, dudosas, sin_revisar, derivadas (acaban en el equipo), salen_peor (menos contentos al salir), sin_resolver (no consiguieron lo que querían), friccion (les costó), roboticas (no suena a persona) o todas',
      },
      dia: { type: 'string', description: 'Día revisado en formato AAAA-MM-DD. Si se omite, el último revisado.' },
      persona: { type: 'string', description: 'Nombre, teléfono, DNI o correo de una persona: devuelve sus apariciones en las últimas revisiones.' },
    }
  ),
  tool(
    'vigilancia_pdf',
    'Manda por este chat el PDF de la vigilancia de un cliente. tipo "dia" = informe del último día revisado (casos, normas y todos los contactos); tipo "semana" = informe semanal con las posibles mejoras. Úsalo cuando el socio escriba «informe <cliente>» (dia) o «mejoras <cliente>» (semana).',
    { cliente: CLIENTE, tipo: { type: 'string', enum: ['dia', 'semana'] } }
  ),
]

export const VIGILANCIA_TOOL_NAMES = new Set(VIGILANCIA_TOOLS.map((t) => t.function.name))
export const VIGILANCIA_READ_ONLY = new Set(['vigilancia_estado', 'vigilancia_casos'])

type Doc = { filename: string; buffer: Buffer; mime: string; caption?: string }
type Cliente = { proyecto_id: string; name: string }

/** El cliente del que se habla; si no está claro, se devuelve el error con las opciones. */
async function elegirCliente(texto: unknown): Promise<Cliente | { ok: false; error: string; opciones?: string[] }> {
  const q = String(texto || '').trim()
  const matches = await findVigProject(q)
  if (matches.length === 1) return matches[0]
  if (!matches.length) {
    const todos = await findVigProject('')
    return { ok: false, error: q ? 'No hay ningún cliente con vigilancia que se llame así.' : 'Ningún cliente tiene la vigilancia activada.', opciones: todos.map((m) => m.name) }
  }
  return { ok: false, error: 'Hay varios clientes: pregunta cuál.', opciones: matches.map((m) => m.name) }
}

export async function runVigilanciaTool(name: string, args: Record<string, unknown>, documents: Doc[]): Promise<unknown> {
  if (name === 'vigilancia_estado') {
    if (!String(args.cliente || '').trim()) {
      const lines = await statusLines()
      return lines.length ? { clientes: lines } : { clientes: [], nota: 'Ningún cliente tiene la vigilancia activada (Retención → Sistema → Vigilancia).' }
    }
    const c = await elegirCliente(args.cliente)
    if (!('proyecto_id' in c)) return c
    const runs = await listVigRuns(c.proyecto_id, 30)
    const ultima = runs.find((r) => r.status === 'ok' && r.trigger !== 'prueba')
    const semana = ultima ? await experienciaSemana(c.proyecto_id, ultima.day).catch(() => null) : null
    return {
      ok: true,
      cliente: c.name,
      cinco_preguntas_semana: semana ? { desde: semana.desde, hasta: semana.hasta, respuestas: preguntasTexto(semana.preguntas) } : 'Sin datos de experiencia todavía.',
      revisiones: runs.slice(0, 14).map(resumenRevision),
    }
  }
  if (name === 'vigilancia_casos') {
    const c = await elegirCliente(args.cliente)
    if (!('proyecto_id' in c)) return c
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(args.dia || '')) ? String(args.dia) : null
    const r = await consultarCasos(c.proyecto_id, {
      filtro: args.filtro as Filtro | undefined,
      dia,
      persona: String(args.persona || '').trim() || null,
    })
    return { cliente: c.name, ...r }
  }
  if (name === 'vigilancia_pdf') {
    const c = await elegirCliente(args.cliente)
    if (!('proyecto_id' in c)) return c
    const r = await pdfForProject(c.proyecto_id, args.tipo === 'semana' ? 'semana' : 'dia')
    if ('error' in r) return { ok: false, error: r.error }
    documents.push({ filename: r.filename, buffer: r.buffer, mime: 'application/pdf', caption: r.caption })
    return { ok: true, adjunto: r.filename, nota: 'El PDF se envía con tu respuesta. Responde muy corto: «Aquí lo tienes».' }
  }
  return undefined
}
