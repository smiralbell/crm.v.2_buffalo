/**
 * Estado de las conexiones para la página de Ayuda: algo muy ligero, sin llamar
 * a las APIs de fuera. Se mira si están configuradas y, si guardan su última
 * sincronización, cómo fue.
 */

export type HelpEstado = 'ok' | 'aviso' | 'off'
export type HelpStatus = { estado: HelpEstado; detalle: string }

export type HelpMcp = {
  id: number
  nombre: string
  proyecto_id: string
  proyecto: string | null
  estado: HelpEstado
  detalle: string
  herramientas: number
}

export type HelpStatusResponse = {
  status: Record<string, HelpStatus>
  mcps: HelpMcp[]
}

export function envStatus(configured: boolean, okText = 'Configurado', offText = 'Sin configurar'): HelpStatus {
  return configured ? { estado: 'ok', detalle: okText } : { estado: 'off', detalle: offText }
}

/** Convierte el estado de la última sincronización (Instagram, Zernio, Warmbly) en uno de la Ayuda. */
export function syncStatus(s: { configured: boolean; last_run: string | null; ok: boolean | null; message: string | null }): HelpStatus {
  if (!s.configured) return { estado: 'off', detalle: 'Sin configurar' }
  if (!s.last_run) return { estado: 'aviso', detalle: 'Configurado, todavía sin sincronizar' }
  const when = new Date(s.last_run).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })
  if (s.ok === false) return { estado: 'aviso', detalle: `Falló la última sincronización (${when})` }
  return { estado: 'ok', detalle: `Última sincronización: ${when}` }
}

/**
 * Estado de un webhook entrante con secreto (p. ej. respuestas positivas de Warmbly):
 * si el secreto está puesto y cómo fue la última llamada recibida.
 */
export function webhookStatus(
  configured: boolean,
  last: { received_at: string; resultado: string } | null,
  offText = 'Sin configurar'
): HelpStatus {
  if (!configured) return { estado: 'off', detalle: offText }
  if (!last) return { estado: 'ok', detalle: 'Secreto configurado, todavía no ha llegado ninguna llamada' }
  const when = new Date(last.received_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })
  if (last.resultado === 'firma_mala') return { estado: 'aviso', detalle: `La última llamada (${when}) traía una firma que no coincide: revisa el secreto` }
  if (last.resultado === 'error') return { estado: 'aviso', detalle: `La última llamada (${when}) falló` }
  return { estado: 'ok', detalle: `Última llamada: ${when}` }
}

/** Estado de un conector MCP de cliente (retencion_mcp_servers.estado). */
export function mcpStatus(estado: string | null | undefined): { estado: HelpEstado; detalle: string } {
  switch (estado) {
    case 'conectado':
      return { estado: 'ok', detalle: 'Conectado y de solo lectura' }
    case 'bloqueado':
      return { estado: 'aviso', detalle: 'Bloqueado: tiene herramientas que escriben' }
    case 'error':
      return { estado: 'aviso', detalle: 'Error al conectar' }
    default:
      return { estado: 'off', detalle: 'Pendiente de iniciar sesión' }
  }
}
