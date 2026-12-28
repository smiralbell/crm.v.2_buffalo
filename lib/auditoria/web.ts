import { pedirSeguro } from '@/lib/http-seguro'
import { limpiarDominio } from '@/lib/retencion/marca'

/** Lectura de la web del cliente para la preauditoría: portada y las páginas que más cuentan. */

const NO_SON_SU_WEB =
  /(^|\.)(google|goo|youtube|youtu|facebook|fb|instagram|linkedin|lnkd|twitter|x|tiktok|whatsapp|wa|zoom|teams|microsoft|cal|calendly|fireflies|outlook|office|gmail|apple|buffaloia|agenciabuffalo|gstatic|googleapis|googleusercontent|w3|schema|openstreetmap|maps|bit|t)\.[a-z.]{2,6}$/

/** Webs que aparecen en un texto y que pueden ser la del cliente. */
export function websEnTexto(texto: string): string[] {
  const out = new Set<string>()
  for (const m of texto.match(/(?:https?:\/\/|www\.)[^\s<>"'()\]]+/gi) || []) {
    const d = limpiarDominio(m.replace(/[.,;:]+$/, ''))
    if (d && !NO_SON_SU_WEB.test(d)) out.add(d)
  }
  return Array.from(out)
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', middot: '·', ntilde: 'ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú' }

export function htmlATexto(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/option)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (t, n) => ENTIDADES[n.toLowerCase()] ?? t)
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim()
}

const UTILES: [RegExp, number][] = [
  [/(contact|on-som|donde-estamos|localiza)/i, 5],
  [/(servici|serveis|services|soluci|solucions|producto|producte|product|catalog|tienda|botiga|shop)/i, 6],
  [/(nosotros|nosaltres|quienes|qui-som|empresa|about|sobre|equipo|equip)/i, 5],
  [/(presupuesto|pressupost|tarifa|precio|preu|reserva|cita|pedido|comanda)/i, 4],
  [/(faq|preguntas|como-funciona|com-funciona|envio|enviament|devolu)/i, 3],
  [/(aviso-legal|avis-legal|legal)/i, 1],
]

/** Las páginas internas que más dicen de cómo trabaja la empresa. */
export function paginasUtiles(html: string, base: string, max = 5): string[] {
  const host = new URL(base).hostname.replace(/^www\./, '')
  const puntos = new Map<string, number>()
  for (const m of Array.from(html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi))) {
    let u: URL
    try {
      u = new URL(m[1], base)
    } catch {
      continue
    }
    if (u.protocol !== 'https:' || u.hostname.replace(/^www\./, '') !== host) continue
    if (/\.(pdf|jpe?g|png|webp|zip|docx?|xlsx?|mp4)$/i.test(u.pathname) || u.pathname === '/') continue
    const url = `${u.origin}${u.pathname}`
    const nota = UTILES.reduce((n, [re, p]) => Math.max(n, re.test(u.pathname) ? p : 0), 0)
    if (nota) puntos.set(url, Math.max(puntos.get(url) ?? 0, nota - u.pathname.split('/').length * 0.2))
  }
  return Array.from(puntos.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([u]) => u)
}

/** Programas que se reconocen en el código de la web (tienda, formularios, analítica, chat…). */
const HUELLAS: [string, RegExp][] = [
  ['WordPress', /wp-content|wp-includes/i],
  ['WooCommerce', /woocommerce/i],
  ['Shopify', /cdn\.shopify\.com/i],
  ['PrestaShop', /prestashop/i],
  ['Magento', /mage\/cookies|Magento_/i],
  ['Wix', /static\.wixstatic\.com/i],
  ['Squarespace', /squarespace\.com/i],
  ['Webflow', /webflow\.(com|io)/i],
  ['HubSpot', /js\.hs-scripts\.com|hsforms\.net/i],
  ['Google Analytics / Tag Manager', /googletagmanager\.com|google-analytics\.com/i],
  ['Meta Pixel', /connect\.facebook\.net/i],
  ['Chat de WhatsApp', /wa\.me\/|api\.whatsapp\.com|joinchat/i],
  ['Tawk.to', /embed\.tawk\.to/i],
  ['Crisp', /client\.crisp\.chat/i],
  ['Intercom', /widget\.intercom\.io/i],
  ['Zendesk', /static\.zdassets\.com/i],
  ['Calendly', /assets\.calendly\.com/i],
  ['Cal.com', /cal\.com\/embed|app\.cal\.com/i],
  ['Typeform', /typeform\.com/i],
  ['Mailchimp', /list-manage\.com|mailchimp/i],
  ['Doctoralia', /doctoralia\./i],
  ['CoverManager', /covermanager\.com/i],
  ['Factorial', /factorialhr\./i],
]

export function tecnologiasDeHtml(html: string): string[] {
  return HUELLAS.filter(([, re]) => re.test(html)).map(([n]) => n)
}

export type WebLeida = { dominio: string; paginas: { url: string; texto: string }[]; tecnologias: string[] }

export async function leerWeb(dominio: string): Promise<WebLeida | null> {
  const portada = await pedirSeguro(`https://${dominio}/`, 2_000_000)
    .catch(() => pedirSeguro(`https://www.${dominio}/`, 2_000_000))
    .catch(() => null)
  if (!portada || !/html/.test(portada.tipo)) return null
  const html = portada.datos.toString('utf8')
  const resto = await Promise.all(
    paginasUtiles(html, portada.url).map((url) =>
      pedirSeguro(url, 1_500_000)
        .then((r) => (/html/.test(r.tipo) ? { url: r.url, html: r.datos.toString('utf8') } : null))
        .catch(() => null)
    )
  )
  const todas = [{ url: portada.url, html }, ...resto.filter((p): p is { url: string; html: string } => Boolean(p))]
  return {
    dominio,
    paginas: todas.map((p) => ({ url: p.url, texto: htmlATexto(p.html).slice(0, 5000) })),
    tecnologias: tecnologiasDeHtml(todas.map((p) => p.html).join('\n')),
  }
}
