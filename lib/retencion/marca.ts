/** La web y el logo de cada cliente: reglas puras (sin red ni base de datos). */

const CORREO_PERSONAL =
  /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|gmx|mail|telefonica|movistar|terra|ono|orange|vodafone)\.|^pm\.me$/

/** «https://www.Empresa.es/contacto» → «empresa.es». Devuelve null si no es una web pública. */
export function limpiarDominio(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const texto = raw.trim().toLowerCase()
  if (!texto || texto.length > 300) return null
  let host: string
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(texto) ? texto : `https://${texto}`)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.username || u.password || u.port) return null
    host = u.hostname.replace(/\.$/, '').replace(/^www\./, '')
  } catch {
    return null
  }
  if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]+)$/.test(host)) return null
  if (/\.(local|localhost|internal|lan|home|test|example|invalid|arpa)$/.test(host)) return null
  return host
}

/** El dominio del correo del contacto, si es de empresa (gmail, hotmail… no dicen nada). */
export function dominioDeCorreo(email: string | null | undefined): string | null {
  const host = limpiarDominio((email || '').split('@')[1] || '')
  return !host || CORREO_PERSONAL.test(host) || host === 'agenciabuffalo.es' ? null : host
}

/** Los iconos que declara una web, del que mejor se ve al que peor. */
export function iconosDeHtml(html: string, base: string): string[] {
  const vistos: { url: string; puntos: number }[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const attr = (k: string) => {
      const m = tag.match(new RegExp(`\\s${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/&amp;/g, '&')
    }
    const rel = attr('rel').toLowerCase()
    if (!/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue
    const href = attr('href')
    if (!href) continue
    let url: URL
    try {
      url = new URL(href, base)
    } catch {
      continue
    }
    if (url.protocol !== 'https:') continue
    const lado = Number(attr('sizes').match(/(\d+)x\d+/i)?.[1] || 0)
    const svg = /\.svg($|\?)/i.test(url.href) || /svg/.test(attr('type'))
    const puntos = svg ? 250 : lado ? Math.min(lado, 256) : /apple-touch/.test(rel) ? 180 : 16
    vistos.push({ url: url.href, puntos })
  }
  return Array.from(new Set(vistos.sort((a, b) => b.puntos - a.puntos).map((v) => v.url))).slice(0, 4)
}

/** Direcciones internas: nunca se visitan al buscar un logo. */
export function esIpPrivada(ip: string): boolean {
  const v4 = ip.toLowerCase().replace(/^::ffff:/, '')
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a, b, c] = v4.split('.').map(Number)
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19))
    )
  }
  // IPv6: solo se admite el rango público (2000::/3), sin los túneles que esconden una IPv4
  const ip6 = ip.toLowerCase()
  return !/^[23][0-9a-f]{3}:/.test(ip6) || ip6.startsWith('2002:') || /^2001:0{0,4}:/.test(ip6)
}

/** Siglas para cuando no hay logo: «M7 Consulting SLU» → «MC». */
export function siglas(nombre: string): string {
  const palabras = nombre
    .replace(/\b(s\.?\s?l\.?\s?[up]?\.?|s\.?\s?a\.?\s?u?\.?|slu|slp|sau|sociedad limitada)(?=\s|,|$)/gi, ' ')
    .split(new RegExp('[^\\p{L}\\p{N}]+', 'u'))
    .filter((p) => p && !/^(de|del|la|las|el|los|y|e|i)$/i.test(p))
  return (palabras.length > 1 ? palabras[0][0] + palabras[1][0] : (palabras[0] || nombre.trim() || '?').slice(0, 2)).toUpperCase()
}
