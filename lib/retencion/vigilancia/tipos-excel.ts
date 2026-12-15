import type { InformeMes } from './tipos-informe'
import type { DatosMes, FilaTipo } from './tipos-mes'
import { clave } from './tipos'

/**
 * El Excel del mes por tipo de consulta, para llevarlo a la reunión con el cliente.
 * Sin datos personales: ni nombres, ni teléfonos, ni correos; los casos van resumidos.
 * Se escribe a mano (un .xlsx es un zip de XML) para no añadir ninguna librería.
 */

type Celda = string | number | null
export type Hoja = { nombre: string; columnas: { titulo: string; ancho: number }[]; filas: Celda[][] }

/* ───────────── zip sin comprimir ───────────── */

const TABLA = (() => {
  const t: number[] = []
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t.push(c >>> 0)
  }
  return t
})()

export function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zip(archivos: { nombre: string; datos: Buffer }[], ahora = new Date()): Buffer {
  const hora = (ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1)
  const fecha = ((Math.max(1980, ahora.getFullYear()) - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate()
  const trozos: Buffer[] = []
  const central: Buffer[] = []
  let pos = 0
  for (const a of archivos) {
    const nombre = Buffer.from(a.nombre, 'utf8')
    const crc = crc32(a.datos)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(hora, 10)
    local.writeUInt16LE(fecha, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(a.datos.length, 18)
    local.writeUInt32LE(a.datos.length, 22)
    local.writeUInt16LE(nombre.length, 26)
    local.writeUInt16LE(0, 28)
    trozos.push(local, nombre, a.datos)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt16LE(0x0800, 8)
    c.writeUInt16LE(0, 10)
    c.writeUInt16LE(hora, 12)
    c.writeUInt16LE(fecha, 14)
    c.writeUInt32LE(crc, 16)
    c.writeUInt32LE(a.datos.length, 20)
    c.writeUInt32LE(a.datos.length, 24)
    c.writeUInt16LE(nombre.length, 28)
    c.writeUInt32LE(pos, 42)
    central.push(c, nombre)
    pos += local.length + nombre.length + a.datos.length
  }
  const cd = Buffer.concat(central)
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(archivos.length, 8)
  fin.writeUInt16LE(archivos.length, 10)
  fin.writeUInt32LE(cd.length, 12)
  fin.writeUInt32LE(pos, 16)
  return Buffer.concat([...trozos, cd, fin])
}

/* ───────────── el libro ───────────── */

const xml = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const col = (i: number): string => {
  let n = i + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF047857"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE5E7EB"/></left><right style="thin"><color rgb="FFE5E7EB"/></right><top style="thin"><color rgb="FFE5E7EB"/></top><bottom style="thin"><color rgb="FFE5E7EB"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
</cellXfs>
</styleSheet>`

function hojaXml(h: Hoja): string {
  const fila = (celdas: Celda[], r: number, estilo: (c: Celda, i: number) => number) =>
    `<row r="${r}"${r === 1 ? ' ht="32" customHeight="1"' : ''}>${celdas
      .map((c, i) => {
        const ref = `${col(i)}${r}`
        if (c == null || c === '') return `<c r="${ref}" s="${estilo(c, i)}"/>`
        return typeof c === 'number' && Number.isFinite(c)
          ? `<c r="${ref}" s="${estilo(c, i)}"><v>${c}</v></c>`
          : `<c r="${ref}" s="${estilo(c, i)}" t="inlineStr"><is><t xml:space="preserve">${xml(String(c))}</t></is></c>`
      })
      .join('')}</row>`
  const filas = [fila(h.columnas.map((c) => c.titulo), 1, () => 1), ...h.filas.map((f, n) => fila(f, n + 2, (c, i) => (n === 0 && h.nombre.startsWith('Resumen') ? 3 : typeof c === 'number' && i > 0 ? 4 : 2)))]
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${h.columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho}" customWidth="1"/>`).join('')}</cols><sheetData>${filas.join('')}</sheetData></worksheet>`
}

/** Un libro de Excel (.xlsx) con estas hojas. */
export function construirXlsx(hojas: Hoja[]): Buffer {
  const nombres = hojas.map((h, i) => xml(h.nombre.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31) || `Hoja ${i + 1}`))
  const archivos = [
    {
      nombre: '[Content_Types].xml',
      datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${hojas
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    },
    {
      nombre: '_rels/.rels',
      datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      nombre: 'xl/workbook.xml',
      datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nombres
        .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
    },
    {
      nombre: 'xl/_rels/workbook.xml.rels',
      datos: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { nombre: 'xl/styles.xml', datos: ESTILOS },
    ...hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: hojaXml(h) })),
  ]
  return zip(archivos.map((a) => ({ nombre: a.nombre, datos: Buffer.from(a.datos, 'utf8') })))
}

/* ───────────── el contenido ───────────── */

const num = (v: number | null | undefined): Celda => (v == null ? null : v)

/** Las hojas del Excel del mes (sin datos personales). */
export function hojasDelMes(cliente: string, d: DatosMes, informe: InformeMes | null): Hoja[] {
  const leido = new Map((informe?.tipos || []).map((t) => [clave(t.nombre), t]))
  const fila = (f: FilaTipo, todas = false): Celda[] => {
    const l = leido.get(clave(f.nombre))
    return [
      f.nombre,
      f.descripcion,
      f.instruccion || (f.propuesta ? `(Propuesta sin confirmar) ${f.propuesta}` : todas ? '' : 'Sin definir'),
      f.total,
      f.pct,
      num(f.pct_resueltas),
      num(f.satisfaccion?.inicio),
      num(f.satisfaccion?.final),
      num(f.pct_mejoran),
      num(f.pct_empeoran),
      num(f.naturalidad),
      num(f.pct_friccion),
      num(f.pct_al_equipo),
      f.instruccion ? num(f.pct_cumple) : null,
      f.antes ? f.antes.total : null,
      f.antes ? num(f.antes.pct_resueltas) : null,
      f.avisos.join(' · '),
      f.poca_muestra && !todas ? 'Pocos casos: aún no se pueden sacar conclusiones' : l?.como_va || '',
      l?.comunicacion || '',
      (l?.mejoras || []).join(' · '),
      l?.instruccion_propuesta || '',
    ]
  }
  const resumen: Hoja = {
    nombre: 'Resumen por tipo',
    columnas: [
      { titulo: 'Tipo de consulta', ancho: 26 },
      { titulo: 'Qué es', ancho: 36 },
      { titulo: 'Cómo debe tratarse (instrucción del despacho)', ancho: 44 },
      { titulo: 'Consultas', ancho: 11 },
      { titulo: '% del total', ancho: 10 },
      { titulo: '% resueltas', ancho: 11 },
      { titulo: 'Satisfacción al entrar (−1 a 1)', ancho: 15 },
      { titulo: 'Satisfacción al salir (−1 a 1)', ancho: 15 },
      { titulo: '% que sale mejor', ancho: 12 },
      { titulo: '% que sale peor', ancho: 12 },
      { titulo: 'Suena a persona (1 a 5)', ancho: 13 },
      { titulo: '% con problemas', ancho: 12 },
      { titulo: '% que acaba en el equipo', ancho: 13 },
      { titulo: '% que sigue la instrucción', ancho: 14 },
      { titulo: 'Consultas el mes anterior', ancho: 13 },
      { titulo: '% resueltas el mes anterior', ancho: 13 },
      { titulo: 'Avisos', ancho: 38 },
      { titulo: 'Cómo va', ancho: 46 },
      { titulo: 'Comunicación', ancho: 46 },
      { titulo: 'Qué mejorar', ancho: 46 },
      { titulo: 'Instrucción propuesta', ancho: 46 },
    ],
    filas: [
      (() => {
        const t = fila(d.global, true)
        t[14] = d.global_antes ? d.global_antes.total : null
        t[15] = d.global_antes ? num(d.global_antes.pct_resueltas) : null
        t[17] = informe?.resumen || ''
        return t
      })(),
      ...d.filas.map((f) => fila(f)),
    ],
  }
  const ejemplos: Hoja = {
    nombre: 'Ejemplos',
    columnas: [
      { titulo: 'Tipo de consulta', ancho: 26 },
      { titulo: 'Día', ancho: 12 },
      { titulo: 'Canal', ancho: 14 },
      { titulo: 'Qué pasó', ancho: 70 },
      { titulo: 'Por qué se destaca', ancho: 50 },
      { titulo: 'Bueno o malo', ancho: 12 },
    ],
    filas: d.filas.flatMap((f) => f.ejemplos.map((e): Celda[] => [f.nombre, e.fecha ? e.fecha.slice(0, 10) : null, e.fuente, e.resumen, e.por_que, e.clase === 'bien' ? 'Bueno' : 'Malo'])),
  }
  const sinResolver: Hoja = {
    nombre: 'Lo que no se resolvió',
    columnas: [
      { titulo: 'Tipo de consulta', ancho: 26 },
      { titulo: 'Qué pasó', ancho: 100 },
    ],
    filas: d.filas.flatMap((f) => f.sin_resolver.map((s): Celda[] => [f.nombre, s])),
  }
  const reunion: Hoja = {
    nombre: 'Para la reunión',
    columnas: [{ titulo: 'Qué hablar con el cliente', ancho: 120 }],
    filas: (informe?.para_la_reunion || ['Todavía no se ha generado la lectura de la IA de este mes.']).map((p): Celda[] => [p]),
  }
  const c = d.cobertura
  const como: Hoja = {
    nombre: 'Cómo leerlo',
    columnas: [
      { titulo: 'Concepto', ancho: 34 },
      { titulo: 'Qué significa', ancho: 110 },
    ],
    filas: [
      ['Cliente', cliente],
      ['Mes', d.nombre + (d.en_curso ? ' (el mes sigue en curso)' : '')],
      ['Conversaciones leídas', `${d.total}${c.sin_leer ? ` · ${c.sin_leer} no se pudieron leer` : ''}`],
      ['Días revisados', `${c.dias_revisados}${c.dias_sin_revisar.length ? ` · sin revisar: ${c.dias_sin_revisar.join(', ')}` : ''}${c.dias_recortados ? ` · ${c.dias_recortados} días con más conversaciones de las que se leen` : ''}`],
      ['Tipo de consulta', 'Lo que la persona viene a hacer (pedir cita, preguntar el precio, saber cómo va su caso…). Cada conversación cuenta en un solo tipo: el principal. Los tipos nacen de lo que la gente pregunta de verdad y pueden aparecer nuevos.'],
      ['% resueltas', 'De las personas que venían a pedir algo, las que lo consiguieron del todo.'],
      ['Satisfacción', 'Cómo está la persona con la atención al empezar y al terminar, de −1 (muy molesta) a 1 (muy contenta). No mide lo grave que sea su problema, sino cómo la tratan.'],
      ['% que sale mejor / peor', 'Las que terminan más contentas / menos contentas de lo que empezaron.'],
      ['Suena a persona', 'De 1 (robótico) a 5 (totalmente natural). Por debajo de 3,5 se avisa.'],
      ['% con problemas', 'Conversaciones en las que la persona repite lo mismo, dice que no la entienden, se frustra o se va a mitad.'],
      ['% que acaba en el equipo', 'Las que terminan en manos de una persona del despacho (derivadas, el equipo escribe o se transfiere la llamada).'],
      ['% que sigue la instrucción', 'Solo si el tipo tiene una instrucción confirmada: en cuántas conversaciones el agente hizo lo que el despacho quiere.'],
      ['Avisos', 'Solo se dan con 5 o más casos: una conversación mala no es una tendencia.'],
      ['Datos personales', 'Este Excel no lleva nombres, teléfonos ni correos: los casos van resumidos.'],
      ['Quién lo ha leído', 'Cada conversación la lee una IA entera y comprueba sus propias citas. Puede equivocarse: por eso cada caso destacado se puede abrir y revisar.'],
    ],
  }
  return [resumen, ejemplos, sinResolver, reunion, como]
}

export const excelDelMes = (cliente: string, d: DatosMes, informe: InformeMes | null): Buffer => construirXlsx(hojasDelMes(cliente, d, informe))

/** Nombre del archivo: «tipos-de-consulta-cliente-2026-12.xlsx» */
export const nombreExcel = (cliente: string, mes: string): string =>
  `tipos-de-consulta-${clave(cliente).replace(/ /g, '-') || 'cliente'}-${mes}.xlsx`
