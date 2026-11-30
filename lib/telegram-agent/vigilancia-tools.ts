import { findVigProject, pdfForProject, statusLines } from '@/lib/retencion/vigilancia/delivery'

/**
 * Vigilancia de los clientes desde el WhatsApp de los socios:
 * «¿cómo están los clientes?» → el semáforo · «informe Vicente» → el PDF del día ·
 * «mejoras Vicente» → el PDF de la semana.
 */

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[] = []) {
  return { type: 'function' as const, function: { name, description, parameters: { type: 'object', properties, required } } }
}

export const VIGILANCIA_TOOLS = [
  tool(
    'vigilancia_estado',
    'Semáforo de la vigilancia de los clientes (retención): por cada cliente, cuántas conversaciones se contaron y se leyeron enteras, incumplimientos e incidencias del último día revisado. Para «¿cómo están los clientes?», «¿todo bien en X?».',
    {}
  ),
  tool(
    'vigilancia_pdf',
    'Manda por este chat el PDF de la vigilancia de un cliente. tipo "dia" = informe del último día revisado (con el anexo de todas las conversaciones leídas); tipo "semana" = informe semanal general con las posibles mejoras. Úsalo cuando el socio escriba «informe <cliente>» (dia) o «mejoras <cliente>» (semana).',
    {
      cliente: { type: 'string', description: 'Nombre o parte del nombre del cliente/proyecto' },
      tipo: { type: 'string', enum: ['dia', 'semana'] },
    },
    ['cliente']
  ),
]

export const VIGILANCIA_TOOL_NAMES = new Set(VIGILANCIA_TOOLS.map((t) => t.function.name))
export const VIGILANCIA_READ_ONLY = new Set(['vigilancia_estado'])

type Doc = { filename: string; buffer: Buffer; mime: string; caption?: string }

export async function runVigilanciaTool(name: string, args: Record<string, unknown>, documents: Doc[]): Promise<unknown> {
  if (name === 'vigilancia_estado') {
    const lines = await statusLines()
    return lines.length ? { clientes: lines } : { clientes: [], nota: 'Ningún cliente tiene la vigilancia activada (Retención → Sistema → Vigilancia).' }
  }
  if (name === 'vigilancia_pdf') {
    const matches = await findVigProject(String(args.cliente || ''))
    if (!matches.length) return { ok: false, error: 'No hay ningún cliente con vigilancia que se llame así.' }
    if (matches.length > 1) return { ok: false, error: 'Hay varios clientes que encajan: pregunta cuál.', opciones: matches.map((m) => m.name) }
    const r = await pdfForProject(matches[0].proyecto_id, args.tipo === 'semana' ? 'semana' : 'dia')
    if ('error' in r) return { ok: false, error: r.error }
    documents.push({ filename: r.filename, buffer: r.buffer, mime: 'application/pdf', caption: r.caption })
    return { ok: true, adjunto: r.filename, nota: 'El PDF se envía con tu respuesta. Responde muy corto: «Aquí lo tienes».' }
  }
  return undefined
}
