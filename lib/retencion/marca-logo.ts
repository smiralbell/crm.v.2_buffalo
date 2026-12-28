import { pedirSeguro as pedir } from '@/lib/http-seguro'
import { iconosDeHtml } from './marca'

/**
 * El logo se coge de la propia web del cliente (no se le pregunta a ningún servicio de fuera).
 * El dominio puede venir del correo de un contacto, así que no es de fiar: solo https, solo
 * direcciones públicas (se comprueba la IP al conectar), con tope de tamaño y de tiempo.
 */

export type Logo = { tipo: string; datos: Buffer }

const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml']
async function buscar(dominio: string): Promise<Logo | null> {
  const web = await pedir(`https://${dominio}/`, 2_000_000).catch(() => pedir(`https://www.${dominio}/`, 2_000_000)).catch(() => null)
  const base = web?.url || `https://${dominio}/`
  const iconos = web ? iconosDeHtml(web.datos.toString('utf8'), base) : []
  for (const url of [...iconos, new URL('/favicon.ico', base).href]) {
    const r = await pedir(url, 600_000).catch(() => null)
    if (r && r.datos.length > 0 && TIPOS.includes(r.tipo)) return { tipo: r.tipo, datos: r.datos }
  }
  return null
}

// En memoria: un día si hay logo, una hora si la web no contestó
const g = globalThis as unknown as { __retencionLogos?: Map<string, { hasta: number; logo: Promise<Logo | null> }> }
const cache = (g.__retencionLogos ??= new Map())

export function logoDeDominio(dominio: string): Promise<Logo | null> {
  const hay = cache.get(dominio)
  if (hay && hay.hasta > Date.now()) return hay.logo
  if (cache.size > 200) cache.clear()
  const logo = buscar(dominio).catch(() => null)
  const entrada = { hasta: Date.now() + 86_400_000, logo }
  cache.set(dominio, entrada)
  void logo.then((l) => {
    if (!l) entrada.hasta = Date.now() + 3_600_000
  })
  return logo
}
