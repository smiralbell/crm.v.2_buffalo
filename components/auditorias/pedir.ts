/** fetch con JSON y error en español (solo navegador). */
export async function pedir<T>(url: string, o?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method: o?.method || (o?.body !== undefined ? 'POST' : 'GET'),
      signal: o?.signal,
      ...(o?.body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o.body) } : {}),
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error('Sin conexión con el CRM. Comprueba internet y vuelve a intentarlo.')
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new Error(data.error || 'No se ha podido completar. Vuelve a intentarlo.')
  return data
}

export const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : 'Ha fallado algo. Vuelve a intentarlo.')

export function fechaHora(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
