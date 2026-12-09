import { consultarCasos, FILTROS, resumenRevision, type Filtro } from '@/lib/retencion/vigilancia/consulta'
import { findVigProject, pdfForProject, statusLines } from '@/lib/retencion/vigilancia/delivery'
import { preguntasTexto } from '@/lib/retencion/vigilancia/experiencia'
import { experienciaSemana } from '@/lib/retencion/vigilancia/weekly'
import { describePrograma, proximoParte, DIAS_NOMBRE } from '@/lib/retencion/vigilancia/programa'
import { todayMadrid } from '@/lib/retencion/vigilancia/runner'
import { getPrograma, listVigRuns, savePrograma } from '@/lib/retencion/vigilancia/store'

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
    'Manda por este chat el PDF de la vigilancia. tipo "dia" (por defecto) = informe del último día revisado (casos, normas y todos los contactos); tipo "semana" = informe semanal con las posibles mejoras. Úsalo en cuanto el socio pida el informe, el PDF o las mejoras («informe», «quiero el informe», «mándame el informe de Vicente», «mejoras <cliente>», «el informe de ayer»). Si NO dice el cliente, NO se lo preguntes: deja cliente vacío y se mandan los de todos los clientes con vigilancia. Si pide un día concreto («el del lunes», «el de ayer»), pasa dia en formato AAAA-MM-DD.',
    {
      cliente: { type: 'string', description: 'Nombre o parte del nombre del cliente. Vacío = los de todos los clientes con vigilancia.' },
      tipo: { type: 'string', enum: ['dia', 'semana'] },
      dia: { type: 'string', description: 'Solo con tipo "dia": el día revisado que quiere, AAAA-MM-DD. Si se omite, el último revisado.' },
    }
  ),
  tool(
    'vigilancia_programa',
    'Cuándo manda el CRM el parte de la vigilancia a los socios (es el mismo para todos los clientes). accion "ver" = cuándo sale y cuándo es el próximo. accion "cambiar" = cambia la programación: parte_activo (false = no mandar el parte, se sigue revisando), modo ("diaria" = cada día · "dias" = solo los días de "dias" · "cada_n" = cada "cada" días), dias (números 1 = lunes … 7 = domingo), cada (2 a 30), hora (HH:MM de Madrid, desde las 06:00) y semanal_dia (día de la semana en que se escribe el informe semanal, 1 a 7). Para «mándame el parte a las 9», «solo de lunes a viernes», «cada 3 días», «para el parte», «cuándo me llega el parte». Cambia solo lo que pida el socio.',
    {
      accion: { type: 'string', enum: ['ver', 'cambiar'] },
      parte_activo: { type: 'boolean' },
      modo: { type: 'string', enum: ['diaria', 'dias', 'cada_n'] },
      dias: { type: 'array', items: { type: 'integer' }, description: '1 = lunes … 7 = domingo' },
      cada: { type: 'integer', description: 'Cada cuántos días (2 a 30), con modo cada_n' },
      hora: { type: 'string', description: 'HH:MM, hora de Madrid' },
      semanal_dia: { type: 'integer', description: 'Día en que se escribe el informe semanal, 1 = lunes' },
    },
    ['accion']
  ),
]

export const VIGILANCIA_TOOL_NAMES = new Set(VIGILANCIA_TOOLS.map((t) => t.function.name))
export const VIGILANCIA_READ_ONLY = new Set(['vigilancia_estado', 'vigilancia_casos'])

/** Con «informe» a secas se mandan los PDF de todos los clientes, hasta este número */
const MAX_PDFS = 6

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
  if (name === 'vigilancia_programa') {
    const cambia = args.accion === 'cambiar'
    const hoy = todayMadrid()
    let p = await getPrograma()
    if (cambia) {
      const patch: Record<string, unknown> = {}
      if (typeof args.parte_activo === 'boolean') patch.parte_activo = args.parte_activo
      if (typeof args.modo === 'string') patch.parte_modo = args.modo
      if (Array.isArray(args.dias)) patch.parte_dias = args.dias
      if (args.cada != null) patch.parte_cada = args.cada
      if (typeof args.hora === 'string') patch.parte_hora = args.hora
      if (args.semanal_dia != null) patch.semanal_dia = args.semanal_dia
      // «Cada N días» cuenta desde hoy, para que el primero sea hoy o dentro de N días
      if (patch.parte_modo === 'cada_n' || (patch.parte_cada != null && p.parte_modo === 'cada_n')) patch.parte_ancla = hoy
      if (!Object.keys(patch).length) return { ok: false, error: 'No me has dicho qué cambiar.' }
      p = await savePrograma(patch)
    }
    const ahora = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number)
    const sig = proximoParte(p, hoy, ahora[0] * 60 + ahora[1])
    return {
      ok: true,
      programacion: describePrograma(p),
      informe_semanal: `los ${DIAS_NOMBRE[p.semanal_dia - 1]}`,
      proximo_parte: sig ? `${sig.dia} a las ${sig.hora}` : 'ninguno (el parte está apagado)',
      nota: 'La revisión del día anterior empieza sola a las 5:30; el parte sale a la hora elegida, con lo ya revisado. Se cambia también en Retención → Sistema → Vigilancia → nodo WhatsApp.',
    }
  }
  if (name === 'vigilancia_pdf') {
    const tipo = args.tipo === 'semana' ? 'semana' : 'dia'
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(args.dia || '')) ? String(args.dia) : null
    const pedido = String(args.cliente || '').trim()
    // Sin cliente: el de todos (no se pregunta). Con un nombre: ese cliente (si hay dudas, se pregunta).
    let clientes: Cliente[]
    if (pedido) {
      const c = await elegirCliente(pedido)
      if (!('proyecto_id' in c)) return c
      clientes = [c]
    } else {
      clientes = await findVigProject('')
      if (!clientes.length) return { ok: false, error: 'Ningún cliente tiene la vigilancia activada (Retención → Sistema → Vigilancia).' }
    }
    const adjuntos: string[] = []
    const sin: string[] = []
    for (const c of clientes.slice(0, MAX_PDFS)) {
      const r = await pdfForProject(c.proyecto_id, tipo, tipo === 'dia' ? dia : null).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }))
      if ('error' in r) {
        sin.push(`${c.name}: ${r.error}`)
        continue
      }
      documents.push({ filename: r.filename, buffer: r.buffer, mime: 'application/pdf', caption: r.caption })
      adjuntos.push(r.filename)
    }
    if (!adjuntos.length) return { ok: false, error: sin.join(' · ') || 'No se pudo generar el PDF.' }
    return {
      ok: true,
      adjuntos,
      ...(sin.length ? { sin_informe: sin } : {}),
      ...(clientes.length > MAX_PDFS ? { nota_extra: `Solo se mandan los ${MAX_PDFS} primeros clientes; pide el resto por su nombre.` } : {}),
      nota: 'Los PDF se envían con tu respuesta. Responde muy corto: «Aquí lo tienes» (di cuáles faltan, si faltan).',
    }
  }
  return undefined
}
