import { ocultarPersonales } from './contexto'

/** El registro como texto plano, listo para pegarlo en un chat. */
export function registroComoTexto(cabecera: (string | null | undefined | false)[], lineas: { at: string; nivel: string; texto: string; zona?: string }[]): string {
  const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const marca: Record<string, string> = { ok: '✓ ', aviso: 'AVISO · ', error: 'ERROR · ' }
  const avisos = lineas.filter((l) => l.nivel === 'aviso').length
  const errores = lineas.filter((l) => l.nivel === 'error').length
  return [
    ...cabecera.filter((x): x is string => Boolean(x)),
    `${lineas.length} líneas · ${avisos} avisos · ${errores} errores`,
    '────────────────────────',
    ...lineas.map((l) => `${hora(l.at)} ${l.zona ? `[${l.zona}] ` : ''}${marca[l.nivel] ?? ''}${ocultarPersonales(l.texto)}`),
  ].join('\n')
}
