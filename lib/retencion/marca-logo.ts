import { lookup as dnsLookup } from 'node:dns'
import { request } from 'node:https'
import type { LookupFunction } from 'node:net'
import { esIpPrivada, iconosDeHtml } from './marca'

/**
 * El logo se coge de la propia web del cliente (no se le pregunta a ningún servicio de fuera).
 * El dominio puede venir del correo de un contacto, así que no es de fiar: solo https, solo
 * direcciones públicas (se comprueba la IP al conectar), con tope de tamaño y de tiempo.
 */

export type Logo = { tipo: string; datos: Buffer }

const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml']
const MS = 7000

const lookupPublico: LookupFunction = (host, opts, cb) => {
  dnsLookup(host, { family: opts.family, hints: opts.hints, all: true }, (err, dirs) => {
    if (err) return cb(err, '', 4)
    if (!dirs.length || dirs.some((d) => esIpPrivada(d.address))) {
      return cb(Object.assign(new Error('Dirección no permitida'), { code: 'EACCES' }), '', 4)
    }
    if (opts.all) return (cb as unknown as (e: null, a: typeof dirs) => void)(null, dirs)
    cb(null, dirs[0].address, dirs[0].family)
  })
}

type Respuesta = { url: string; tipo: string; datos: Buffer }

function pedir(url: string, maxBytes: number, saltos = 4): Promise<Respuesta> {
  return new Promise((ok, mal) => {
    const u = new URL(url)
    // Una IP escrita a mano no pasa por la comprobación de arriba: no se admite
    if (u.protocol !== 'https:' || u.port || /^[\d.]+$|^\[/.test(u.hostname)) return mal(new Error('Dirección no permitida'))
    const req = request(
      u,
      { lookup: lookupPublico, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LogoBot/1.0)', Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } },
      (res) => {
        const estado = res.statusCode || 0
        if (estado >= 300 && estado < 400 && res.headers.location) {
          res.destroy()
          if (saltos <= 0) return mal(new Error('Demasiadas redirecciones'))
          let sig: string
          try {
            sig = new URL(res.headers.location, u).href
          } catch {
            return mal(new Error('Redirección no válida'))
          }
          return pedir(sig, maxBytes, saltos - 1).then(ok, mal)
        }
        if (estado !== 200) {
          res.destroy()
          return mal(new Error(`Respuesta ${estado}`))
        }
        const trozos: Buffer[] = []
        let total = 0
        res.on('data', (t: Buffer) => {
          total += t.length
          if (total > maxBytes) return req.destroy(new Error('Demasiado grande'))
          trozos.push(t)
        })
        res.on('end', () => ok({ url, tipo: String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase(), datos: Buffer.concat(trozos) }))
        res.on('error', mal)
      }
    )
    const reloj = setTimeout(() => req.destroy(new Error('Tarda demasiado')), MS)
    req.on('close', () => clearTimeout(reloj))
    req.on('error', mal)
    req.end()
  })
}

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
