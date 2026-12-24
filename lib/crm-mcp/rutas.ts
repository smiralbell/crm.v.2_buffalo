import { readdirSync, readFileSync } from 'fs'
import path from 'path'

/**
 * Catálogo de la API interna del CRM (pages/api), leído del propio código: una ruta nueva aparece sola.
 * Así el MCP puede hacer lo mismo que cualquier botón del CRM.
 */

export type RutaApi = {
  /** /api/leads/[id] */
  ruta: string
  metodos: string[]
  /** Lo que dice el comentario del código, si lo hay */
  para_que: string
  archivo: string
}

const METODOS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

/** Lo que no se puede llamar desde el MCP: accesos, entradas de otros sistemas y el propio MCP. */
const CERRADAS = [
  /^\/api\/auth(\/|$)/,
  /^\/api\/conectar-ia(\/|$)/,
  /^\/api\/mcp(\/|$)/,
  /^\/api\/retencion\/mcp(\/|-|$)/,
  /^\/api\/retencion\/proyectos\/\[id\]\/mcp(\/|$)/,
  /^\/api\/webhooks(\/|$)/,
  /^\/api\/cron(\/|$)/,
  /^\/api\/telegram(\/|$)/,
  /^\/api\/demos\/webhook/,
  /^\/api\/integrations\/google\/(callback|connect|disconnect)$/,
]
/** Usuarios: se pueden consultar, pero darlos de alta o cambiarlos solo en el CRM. */
const SOLO_LEER = [/^\/api\/users(\/|$)/]

const raiz = () => path.join(process.cwd(), 'pages', 'api')

function leerRuta(archivo: string): RutaApi {
  const codigo = readFileSync(archivo, 'utf8')
  const relativo = path.relative(raiz(), archivo).split(path.sep).join('/').replace(/\.tsx?$/, '').replace(/(^|\/)index$/, '')
  const comentario = /\/\*\*([\s\S]*?)\*\//.exec(codigo)?.[1] || ''
  return {
    ruta: `/api${relativo ? `/${relativo}` : ''}`,
    metodos: METODOS.filter((m) => new RegExp(`['"]${m}['"]`).test(codigo)),
    para_que: comentario.replace(/^\s*\* ?/gm, '').replace(/\s+/g, ' ').trim().slice(0, 300),
    archivo,
  }
}

function recorrer(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return recorrer(p)
    return /\.tsx?$/.test(e.name) && !/\.(test|d)\.tsx?$/.test(e.name) ? [p] : []
  })
}

let guardado: RutaApi[] | null = null

const cerrada = (ruta: string) => CERRADAS.some((c) => c.test(ruta))

function todas(): RutaApi[] {
  if (!guardado) {
    guardado = recorrer(raiz())
      .map(leerRuta)
      .map((r) => (SOLO_LEER.some((c) => c.test(r.ruta)) ? { ...r, metodos: r.metodos.filter((m) => m === 'GET') } : r))
      .sort((a, b) => a.ruta.localeCompare(b.ruta))
  }
  return guardado
}

/** Las que se pueden usar desde el MCP. */
export const rutasApi = () => todas().filter((r) => !cerrada(r.ruta))

function patron(ruta: string): RegExp {
  const partes = ruta.split('/').map((p) => {
    if (/^\[\.\.\..+\]$/.test(p)) return '.+'
    if (/^\[.+\]$/.test(p)) return '[^/]+'
    return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  })
  return new RegExp(`^${partes.join('/')}$`)
}

/** Las rutas fijas ganan a las que llevan [id], como en Next. */
const variables = (ruta: string) => (ruta.match(/\[/g) || []).length

/**
 * Busca la ruta del código que atiende una dirección («/api/leads/12?x=1» → /api/leads/[id]).
 * Lanza un error claro si no existe o no se puede usar desde el MCP.
 */
export function resolverRuta(direccion: string): { ruta: RutaApi; destino: string } {
  const limpia = direccion.trim()
  if (!limpia.startsWith('/api/')) throw new Error('La ruta tiene que empezar por /api/. Mira api_rutas.')
  const url = new URL(limpia, 'http://crm.interno')
  const camino = url.pathname.replace(/\/+$/, '')
  // Letras, puntos o barras escritos como %XX: Next los leería como otra ruta distinta de la comprobada
  const disfrazada = (camino.match(/%[0-9a-f]{2}/gi) || []).some((x) => /[a-z0-9._~/\\-]/i.test(String.fromCharCode(parseInt(x.slice(1), 16))))
  if (url.origin !== 'http://crm.interno' || disfrazada || !camino.startsWith('/api/')) throw new Error('Ruta no válida.')
  // Se busca entre todas, también las cerradas: si gana una cerrada, no se usa otra parecida
  const ruta = todas()
    .filter((r) => r.ruta === camino || patron(r.ruta).test(camino))
    .sort((a, b) => Number(b.ruta === camino) - Number(a.ruta === camino) || variables(a.ruta) - variables(b.ruta))[0]
  if (!ruta || cerrada(ruta.ruta)) throw new Error(`${camino} no existe o no se puede usar desde el MCP. Busca la buena con api_rutas.`)
  return { ruta, destino: `${camino}${url.search}` }
}

/** El código de una ruta, para saber qué campos admite. */
export function codigoDeRuta(ruta: RutaApi, max = 30_000): string {
  const codigo = readFileSync(ruta.archivo, 'utf8')
  return codigo.length > max ? `${codigo.slice(0, max)}\n… (${codigo.length} caracteres en total)` : codigo
}
