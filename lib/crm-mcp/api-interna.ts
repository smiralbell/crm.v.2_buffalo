import { createSession, type AuthUser } from '@/lib/auth'
import { publishAssistantFile } from '@/lib/demos/assistant-attachments'
import { resolverRuta } from './rutas'

/**
 * Llama a la API del propio CRM como si la persona pulsara el botón: con su sesión y sus permisos.
 * Solo a rutas del catálogo (rutas.ts) y siempre a este mismo servidor.
 */

const ESPERA_MS = 90_000

export type LlamadaApi = { metodo: string; ruta: string; cuerpo?: unknown }

/** Comprueba la ruta y el método sin llamar. Lanza con el motivo. */
export function comprobarLlamada({ metodo, ruta }: LlamadaApi): { destino: string; ruta: string } {
  const r = resolverRuta(ruta)
  // Las que no declaran métodos atienden por defecto GET
  const admite = r.ruta.metodos.length ? r.ruta.metodos : ['GET']
  if (!admite.includes(metodo)) throw new Error(`${r.ruta.ruta} no admite ${metodo} desde el MCP. Admite: ${admite.join(', ') || 'nada'}.`)
  return { destino: r.destino, ruta: r.ruta.ruta }
}

export async function llamarApi(user: AuthUser, puerto: number, llamada: LlamadaApi): Promise<Record<string, unknown>> {
  const { destino } = comprobarLlamada(llamada)
  const conCuerpo = llamada.metodo !== 'GET' && llamada.cuerpo !== undefined
  const res = await fetch(`http://127.0.0.1:${puerto}${destino}`, {
    method: llamada.metodo,
    headers: {
      cookie: `session_id=${await createSession(user)}`,
      accept: 'application/json',
      ...(conCuerpo ? { 'content-type': 'application/json' } : {}),
    },
    body: conCuerpo ? JSON.stringify(llamada.cuerpo) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(ESPERA_MS),
  })
  const tipo = res.headers.get('content-type') || ''
  const base = { ok: res.ok, estado_http: res.status }
  if (tipo.includes('json')) return { ...base, respuesta: await res.json().catch(() => null) }
  if (res.status >= 300 && res.status < 400) return { ...base, redirige_a: res.headers.get('location') }
  if (/^text\/(?!csv)/.test(tipo) || !tipo) return { ...base, texto: (await res.text()).slice(0, 20_000) }
  // PDF, Excel, CSV…: se deja un enlace de descarga que caduca
  const nombre = /filename\*?="?(?:UTF-8'')?([^";]+)/i.exec(res.headers.get('content-disposition') || '')?.[1] || 'documento'
  const { publicUrl } = await publishAssistantFile({ buffer: Buffer.from(await res.arrayBuffer()), filename: decodeURIComponent(nombre), mime: tipo.split(';')[0] })
  return { ...base, archivo: nombre, descarga: publicUrl, nota: 'El enlace caduca en 30 minutos.' }
}
