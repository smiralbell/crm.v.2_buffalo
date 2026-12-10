/**
 * La carpeta de cambios de un repositorio (checklist de Buffalo: `cambios/`, un archivo por cambio con
 * su fecha en el nombre y `cambios/README.md` de índice). Cada repositorio la escribe un poco distinta,
 * así que se busca por muchos nombres; si no hay carpeta, vale una carpeta de notas con fecha y, en
 * último caso, un CHANGELOG. Aquí no se lee nada de fuera: solo se decide qué archivos son cambios y
 * se sacan su título y su fecha.
 */

export type CarpetaCambios = {
  /** Ruta de la carpeta («cambios», «docs/cambios») o del archivo único («CHANGELOG.md») */
  ruta: string
  tipo: 'carpeta' | 'archivo'
  /** Cuanto más alto, más seguro que es la de cambios */
  puntos: number
  /** Archivos que son un cambio (sin el índice ni las plantillas) */
  cambios: string[]
}

export type Cambio = {
  /** Identificador estable: la ruta del archivo (y el apartado, si es un CHANGELOG) */
  ref: string
  titulo: string
  /** AAAA-MM-DD si el nombre o el texto la dicen */
  fecha: string | null
  texto: string
}

const IGNORAR = /(^|\/)(node_modules|\.git|\.next|dist|build|out|coverage|vendor|\.venv|venv|__pycache__|\.turbo|\.vercel|\.cache|\.claude\/worktrees|\.changeset)(\/|$)/i
const TEXTO = /\.(md|mdx|markdown|txt)$/i
/** El índice y las plantillas de la carpeta no son cambios. */
const NO_ES_CAMBIO = /^_?(readme|index|indice|plantilla|template|ejemplo|leeme|como-escribir.*)$/i
/** Carpetas con fechas en los nombres que no son un registro de cambios. */
const FECHADAS_AJENAS = /^(plans?|planes|specs?|blog|posts?|content|contenido|articulos|reuniones|meetings|informes|reports?|actas|facturas|migrations?|migraciones|superpowers|conversaciones|logs?|backups?)$/i

const normalizar = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '')
/** «Registro_de-Cambios» → «registrodecambios» */
const plano = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const nombreDe = (p: string) => p.split('/').pop() || p
const sinExtension = (p: string) => nombreDe(p).replace(/\.[a-z0-9]+$/i, '')

/** Cuánto se parece el nombre de una carpeta a «la carpeta de cambios» (0 = nada). */
export function puntosCarpeta(nombre: string): number {
  const n = plano(nombre).replace(/^\d+/, '')
  if (n === 'cambios') return 100
  if (/^(registro|historial|log|bitacora|control|notas)(de|delos|los)?cambios$/.test(n) || n === 'cambiosregistro') return 90
  if (/^(changelog|changelogs|changes)$/.test(n)) return 80
  if (/^cambios[a-z]+$/.test(n) || /^[a-z]+(de)?cambios$/.test(n)) return 75
  if (/^(cambio|modificaciones|actualizaciones|changeslog)$/.test(n)) return 65
  return 0
}

const MESES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 }

function fechaValida(a: number, m: number, d: number): string | null {
  const f = new Date(Date.UTC(a, m - 1, d))
  if (a < 2000 || a > 2100 || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** La primera fecha que aparezca: 2026-12-10, 20261210, 10-12-2026, 10/12/2026 o «10 de diciembre de 2026». */
export function fechaDe(texto: string): string | null {
  const iso = texto.match(/(?<!\d)(20\d{2})[-_./]?(0[1-9]|1[0-2])[-_./]?(0[1-9]|[12]\d|3[01])(?!\d)/)
  if (iso) return fechaValida(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const es = texto.match(/(?<!\d)(0?[1-9]|[12]\d|3[01])[-_./](0?[1-9]|1[0-2])[-_./](20\d{2})(?!\d)/)
  if (es) return fechaValida(Number(es[3]), Number(es[2]), Number(es[1]))
  const largo = texto.match(/(?<!\d)(0?[1-9]|[12]\d|3[01])[\s-]+(?:de[\s-]+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?[\s-]+(?:de[\s-]+)?(20\d{2})(?!\d)/i)
  if (largo) return fechaValida(Number(largo[3]), MESES[largo[2].toLowerCase()], Number(largo[1]))
  return null
}

/**
 * Todas las candidatas a carpeta de cambios, de la más probable a la menos.
 * Vale a cualquier profundidad («docs/cambios», «agente/Cambios/2026/…»).
 */
export function buscarCarpetasCambios(files: { path: string }[]): CarpetaCambios[] {
  const textos = files.map((f) => normalizar(f.path)).filter((p) => TEXTO.test(p) && !IGNORAR.test(p))
  const porNombre = new Map<string, string[]>()
  const fechadas = new Map<string, string[]>()
  const sueltos: string[] = []

  for (const p of textos) {
    const dirs = p.split('/').slice(0, -1)
    const i = dirs.findIndex((d) => puntosCarpeta(d) > 0)
    if (i >= 0) {
      const ruta = dirs.slice(0, i + 1).join('/')
      porNombre.set(ruta, [...(porNombre.get(ruta) || []), p])
      continue
    }
    if (dirs.length && fechaDe(sinExtension(p)) && !dirs.some((d) => FECHADAS_AJENAS.test(d))) {
      const ruta = dirs.join('/')
      fechadas.set(ruta, [...(fechadas.get(ruta) || []), p])
    }
    if (/^(changelog|changes|cambios|registrodecambios|historialdecambios)$/.test(plano(sinExtension(p))) && dirs.length <= 1) sueltos.push(p)
  }

  const out: CarpetaCambios[] = []
  const hondura = (ruta: string) => {
    const dirs = ruta.split('/')
    return dirs.length === 1 ? 0 : dirs.length === 2 && /^docs?$/i.test(dirs[0]) ? 2 : 5 * (dirs.length - 1)
  }

  porNombre.forEach((lista, ruta) => {
    const cambios = lista.filter((p) => !NO_ES_CAMBIO.test(sinExtension(p))).sort()
    const conFecha = cambios.filter((p) => fechaDe(sinExtension(p))).length
    out.push({
      ruta,
      tipo: 'carpeta',
      puntos: puntosCarpeta(nombreDe(ruta)) + (cambios.length && conFecha * 2 >= cambios.length ? 15 : 0) - hondura(ruta) - (cambios.length ? 0 : 50),
      cambios,
    })
  })
  fechadas.forEach((lista, ruta) => {
    const cambios = lista.filter((p) => !NO_ES_CAMBIO.test(sinExtension(p))).sort()
    if (cambios.length >= 3) out.push({ ruta, tipo: 'carpeta', puntos: 40 - hondura(ruta), cambios })
  })
  for (const p of sueltos) out.push({ ruta: p, tipo: 'archivo', puntos: p.includes('/') ? 25 : 30, cambios: [p] })

  return out.sort((a, b) => b.puntos - a.puntos || b.cambios.length - a.cambios.length || a.ruta.length - b.ruta.length || a.ruta.localeCompare(b.ruta))
}

/**
 * Las que se leen. Si hay una puesta a mano, esa (carpeta o archivo). Si no, la mejor; y si el repositorio
 * tiene varias que se llaman igual (un proyecto con varias partes), todas.
 */
export function elegirCarpetas(files: { path: string }[], manual: string | null): CarpetaCambios[] {
  const candidatas = buscarCarpetasCambios(files)
  const m = manual ? normalizar(manual.trim()).replace(/\/+$/, '') : ''
  if (m) {
    const textos = files.map((f) => normalizar(f.path)).filter((p) => TEXTO.test(p) && !IGNORAR.test(p))
    const archivo = textos.find((p) => p.toLowerCase() === m.toLowerCase())
    if (archivo) return [{ ruta: archivo, tipo: 'archivo', puntos: 100, cambios: [archivo] }]
    const dentro = textos.filter((p) => p.toLowerCase().startsWith(`${m.toLowerCase()}/`))
    if (!dentro.length) return []
    return [{ ruta: dentro[0].slice(0, m.length), tipo: 'carpeta', puntos: 100, cambios: dentro.filter((p) => !NO_ES_CAMBIO.test(sinExtension(p))).sort() }]
  }
  const mejor = candidatas[0]
  if (!mejor) return []
  if (mejor.tipo === 'archivo') return [mejor]
  const nombre = plano(nombreDe(mejor.ruta))
  return candidatas.filter((c) => c.tipo === 'carpeta' && plano(nombreDe(c.ruta)) === nombre && mejor.puntos - c.puntos <= 20)
}

function tituloDeNombre(ruta: string): string {
  const base = sinExtension(ruta)
    .replace(/^(20\d{2}[-_.]?\d{2}[-_.]?\d{2}|\d{1,2}[-_.]\d{1,2}[-_.]20\d{2})[-_.\s]*/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : sinExtension(ruta)
}

/** Un archivo de la carpeta de cambios: su título (el primer encabezado) y su fecha (la del nombre manda). */
export function leerCambio(ruta: string, contenido: string): Cambio {
  const texto = contenido.replace(/\r\n/g, '\n').trim()
  const h = texto.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim()
  // Un encabezado como «Qué se cambió» es un apartado, no el título
  const esApartado = h ? /^(quesecambio|porque|antes|ahora|comocomprobarlo)/.test(plano(h)) : false
  const titulo = h && !esApartado ? h.replace(/[*_`]/g, '') : tituloDeNombre(ruta)
  const fecha = fechaDe(sinExtension(ruta)) || fechaDe(texto.match(/^.{0,20}fecha\b.*$/im)?.[0] || '') || fechaDe(ruta) || fechaDe(texto.slice(0, 200))
  return { ref: ruta, titulo: titulo.slice(0, 300), fecha, texto }
}

/** Un CHANGELOG: cada apartado «## …» es un cambio. Sin apartados, el archivo entero es uno. */
export function partirChangelog(ruta: string, contenido: string): Cambio[] {
  const texto = contenido.replace(/\r\n/g, '\n').trim()
  const partes = texto.split(/^##\s+(?!#)/m)
  if (partes.length < 2) return texto ? [leerCambio(ruta, texto)] : []
  const usadas = new Map<string, number>()
  const out: Cambio[] = []
  for (const parte of partes.slice(1)) {
    const [cabecera, ...resto] = parte.split('\n')
    const cuerpo = resto.join('\n').trim()
    if (!cuerpo) continue
    const base = plano(cabecera).slice(0, 80) || 'apartado'
    const n = (usadas.get(base) || 0) + 1
    usadas.set(base, n)
    out.push({ ref: `${ruta}#${base}${n > 1 ? `-${n}` : ''}`, titulo: cabecera.replace(/[*_`[\]]/g, '').trim().slice(0, 300), fecha: fechaDe(cabecera), texto: `${cabecera.trim()}\n\n${cuerpo}` })
  }
  return out
}
