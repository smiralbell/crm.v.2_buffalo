import { lookup as dnsLookup } from 'node:dns'
import { request } from 'node:https'
import type { LookupFunction } from 'node:net'
import { esIpPrivada } from '@/lib/retencion/marca'

/**
 * Leer una web cuya dirección no es de fiar (sale del correo de un contacto, de un formulario
 * o de lo que propone la IA): solo https, solo direcciones públicas (se comprueba la IP al
 * conectar y en cada redirección), con tope de tamaño y de tiempo.
 */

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

export type Respuesta = { url: string; tipo: string; datos: Buffer }

export function pedirSeguro(url: string, maxBytes: number, saltos = 4): Promise<Respuesta> {
  return new Promise((ok, mal) => {
    const u = new URL(url)
    // Una IP escrita a mano no pasa por la comprobación de arriba: no se admite
    if (u.protocol !== 'https:' || u.port || /^[\d.]+$|^\[/.test(u.hostname)) return mal(new Error('Dirección no permitida'))
    const req = request(
      u,
      { lookup: lookupPublico, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BuffaloBot/1.0)', Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } },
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
          return pedirSeguro(sig, maxBytes, saltos - 1).then(ok, mal)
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
