import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ query: vi.fn(async () => ({ rows: [] })) }))

import { parseExperiencia } from './experiencia'
import { evidenceFound, parseReview } from './review'
import { agruparInput, clave, indice, limpiarNombre, MAX_TIPOS, OTRAS, parseSemillas, parseTipo, planAgrupar, resolver, SIN_CONSULTA, tiposTexto, type NombreSinAgrupar, type Tipo } from './tipos'
import { construirXlsx, crc32, hojasDelMes, zip } from './tipos-excel'
import { avisosDe, coberturaDe, filaDe, limitesDelMes, mesAnterior, mesSiguiente, nombreMes, repartir } from './tipos-mes'
import { nombresSinAgrupar } from './tipos-run'
import type { ConvReview, VigRun } from './types'

let n = 0
const tipo = (nombre: string, extra: Partial<Tipo> = {}): Tipo => ({
  id: String(++n),
  nombre,
  descripcion: '',
  instruccion: '',
  instruccion_ok: false,
  alias: [],
  estado: 'activo',
  fusionado_en: null,
  origen: 'ia',
  creado: '2026-12-01T10:00:00.000Z',
  actualizado: '2026-12-01T10:00:00.000Z',
  ...extra,
})

const conv = (id: string, nombreTipo: string | null, exp: Record<string, unknown> = {}, extra: Partial<ConvReview> = {}): ConvReview => ({
  fuente: 'whatsapp',
  conv_id: id,
  at: '2026-12-03T10:00:00.000Z',
  veredicto: 'bien',
  normas: [],
  gravedad: null,
  motivo: '',
  nota: 4,
  resultado: null,
  mejora: null,
  experiencia: parseExperiencia({ satisfaccion_inicio: 0, satisfaccion_final: 0.5, resuelta: 'si', naturalidad: 4, detalle_resolucion: 'Consiguió su cita', ...exp }),
  tipo: nombreTipo ? { nombre: nombreTipo, resumen: 'Quería una cita y la consiguió', instruccion: null } : null,
  ...extra,
})

describe('nombres de tipo', () => {
  it('compara sin tildes ni mayúsculas', () => {
    expect(clave('  Reclamación DE Deuda. ')).toBe('reclamacion de deuda')
  })
  it('limpia un nombre: sin datos personales, sin comillas y como mucho 7 palabras', () => {
    expect(limpiarNombre('«reclamar una deuda».')).toBe('Reclamar una deuda')
    expect(limpiarNombre('reclamar a juan@correo.com una deuda de la factura número uno dos tres')).not.toContain('@')
    expect(limpiarNombre('uno dos tres cuatro cinco seis siete ocho nueve')!.split(' ')).toHaveLength(7)
    expect(limpiarNombre(null)).toBeNull()
    expect(limpiarNombre('null')).toBeNull()
  })
})

describe('buscar el tipo de un nombre', () => {
  it('encuentra por el nombre, por un alias y sigue las fusiones', () => {
    const a = tipo('Reclamar una deuda', { alias: ['Reclamación de deuda'] })
    const b = tipo('Cobro de facturas', { estado: 'fusionado', fusionado_en: a.id, alias: ['Cobrar facturas'] })
    const idx = indice([a, b])
    expect(resolver('reclamacion de deuda', idx)?.id).toBe(a.id)
    expect(resolver('Cobro de facturas', idx)?.id).toBe(a.id)
    expect(resolver('cobrar facturas', idx)?.id).toBe(a.id)
    expect(resolver('Otra cosa', idx)).toBeNull()
  })
  it('una fusión que da vueltas no cuelga el sistema', () => {
    const a = tipo('A', { estado: 'fusionado' })
    const b = tipo('B', { estado: 'fusionado', fusionado_en: a.id })
    a.fusionado_en = b.id
    expect(() => resolver('A', indice([a, b]))).not.toThrow()
  })
  it('un nombre propio manda sobre un alias de otro tipo', () => {
    const a = tipo('Pedir cita', { alias: ['Precio'] })
    const b = tipo('Precio')
    expect(resolver('Precio', indice([a, b]))?.id).toBe(b.id)
  })
})

describe('los tipos para el auditor', () => {
  it('solo lleva la instrucción confirmada', () => {
    const t = tiposTexto([tipo('Pedir cita', { descripcion: 'Quiere una cita', instruccion: 'Pedir nombre y teléfono', instruccion_ok: true }), tipo('Precio', { instruccion: 'Dar precios cerrados', instruccion_ok: false })])
    expect(t).toContain('INSTRUCCIÓN: Pedir nombre y teléfono')
    expect(t).not.toContain('Dar precios cerrados')
  })
  it('no lleva los archivados ni los fusionados', () => {
    const t = tiposTexto([tipo('Activo'), tipo('Archivado', { estado: 'archivado' }), tipo('Fusionado', { estado: 'fusionado' })])
    expect(t).toContain('Activo')
    expect(t).not.toContain('Archivado')
    expect(t).not.toContain('Fusionado')
  })
  it('sin tipos dice cómo empezar', () => {
    expect(tiposTexto([])).toContain('todavía no hay tipos')
  })
})

describe('lo que dice la IA de cada conversación', () => {
  const texto = 'AGENTE: Buenas tardes. Para darle cita necesito su nombre.\nPERSONA: Me llamo Ana.'
  const found = (q: string | null) => evidenceFound(q, texto)

  it('lee el tipo y limpia los datos personales del resumen', () => {
    const t = parseTipo({ nombre: 'Pedir cita', resumen: 'Ana (ana@correo.com) pidió cita con el 600123456', instruccion: null }, found)
    expect(t?.nombre).toBe('Pedir cita')
    expect(t?.resumen).not.toContain('@')
    expect(t?.resumen).not.toContain('600123456')
  })
  it('sin nombre no hay tipo', () => {
    expect(parseTipo({ nombre: '' }, found)).toBeNull()
    expect(parseTipo('hola', found)).toBeNull()
  })
  it('un «no» con una cita que existe se cuenta', () => {
    const t = parseTipo({ nombre: 'Pedir cita', instruccion: { cumple: 'no', porque: 'No pidió el teléfono', cita: 'Para darle cita necesito su nombre.' } }, found)
    expect(t?.instruccion?.cumple).toBe('no')
    expect(t?.instruccion?.cita).toContain('necesito su nombre')
  })
  it('un «no» con una cita inventada no se cuenta como fallo', () => {
    const t = parseTipo({ nombre: 'Pedir cita', instruccion: { cumple: 'no', porque: 'Fue grosero', cita: 'Qué pesado es usted, déjeme en paz' } }, found)
    expect(t?.instruccion?.cumple).toBeNull()
    expect(t?.instruccion?.porque).toContain('no aparece')
    expect(t?.instruccion?.cita).toBeNull()
  })
  it('un «sí» no necesita cita', () => {
    expect(parseTipo({ nombre: 'Pedir cita', instruccion: { cumple: 'sí', porque: 'Lo hizo' } }, found)?.instruccion?.cumple).toBe('si')
  })
  it('parseReview trae el tipo y lo comprueba contra la conversación', () => {
    const p = parseReview({ normas: [], veredicto: 'bien', nota: 4, tipo: { nombre: 'Pedir cita', resumen: 'Pidió cita', instruccion: { cumple: 'no', porque: 'x', cita: 'una frase que no está en la conversación' } } }, texto)
    expect(p.tipo?.nombre).toBe('Pedir cita')
    expect(p.tipo?.instruccion?.cumple).toBeNull()
  })
  it('lee los primeros tipos que propone la IA sin repetir ni pasarse', () => {
    const lista = Array.from({ length: 20 }, (_, i) => ({ nombre: `Tipo número ${i}`, descripcion: 'x', instruccion: '' }))
    const s = parseSemillas({ tipos: [{ nombre: 'Pedir cita' }, { nombre: 'pedir cita' }, { nombre: SIN_CONSULTA }, { nombre: OTRAS }, ...lista] })
    expect(s.map((x) => x.nombre).filter((x) => x === 'Pedir cita')).toHaveLength(1)
    expect(s.some((x) => clave(x.nombre) === clave(SIN_CONSULTA))).toBe(false)
    expect(s.length).toBe(12)
  })
})

describe('juntar los nombres nuevos', () => {
  const sin = (...nombres: [string, number][]): NombreSinAgrupar[] => nombres.map(([nombre, veces]) => ({ nombre, veces, ejemplos: [] }))

  it('une lo que significa lo mismo y crea lo que es nuevo', () => {
    const existentes = [tipo('Reclamar una deuda')]
    const lista = sin(['Reclamación de deuda', 5], ['Pedir presupuesto', 3])
    const plan = planAgrupar(
      { grupos: [{ tipo: 'Reclamar una deuda', nuevo: false, nombres: ['Reclamación de deuda'] }, { tipo: 'Pedir presupuesto', nuevo: true, descripcion: 'Quiere saber el precio', nombres: ['Pedir presupuesto'] }] },
      existentes,
      lista
    )
    expect(plan.alias).toEqual([{ nombre: 'Reclamación de deuda', tipo: 'Reclamar una deuda' }])
    expect(plan.crear).toEqual([{ nombre: 'Pedir presupuesto', descripcion: 'Quiere saber el precio' }])
  })
  it('un tipo nuevo conserva el nombre más usado del grupo, no el que se inventa la IA', () => {
    const plan = planAgrupar({ grupos: [{ tipo: 'Reclamación de deuda', nuevo: true, descripcion: 'x', nombres: ['Reclamar una deuda', 'Cobrar una factura'] }] }, [], sin(['Reclamar una deuda', 5], ['Cobrar una factura', 1]))
    expect(plan.crear.map((t) => t.nombre)).toEqual(['Reclamar una deuda'])
    expect(plan.alias).toEqual([{ nombre: 'Cobrar una factura', tipo: 'Reclamar una deuda' }])
  })
  it('«Sin consulta» y «Otras consultas» no se unen a otro tipo aunque la IA lo diga', () => {
    const plan = planAgrupar({ grupos: [{ tipo: 'Otras consultas', nuevo: false, nombres: [SIN_CONSULTA] }] }, [], sin([SIN_CONSULTA, 3]))
    expect(plan.alias).toEqual([])
    expect(plan.crear.map((t) => t.nombre)).toEqual([SIN_CONSULTA])
  })
  it('un nombre que la IA no puso en ningún grupo no se pierde: pasa a ser su propio tipo', () => {
    const plan = planAgrupar({ grupos: [] }, [], sin(['Cambiar de abogado', 2]))
    expect(plan.crear.map((t) => t.nombre)).toEqual(['Cambiar de abogado'])
  })
  it('si la IA falla del todo, cada nombre sigue teniendo tipo', () => {
    const plan = planAgrupar(null, [tipo('Pedir cita')], sin(['Pedir cita', 4], ['Queja por retraso', 2]))
    expect(plan.crear.map((t) => t.nombre)).toEqual(['Queja por retraso'])
  })
  it('ignora nombres que no estaban en la lista y no repite un nombre en dos grupos', () => {
    const plan = planAgrupar(
      { grupos: [{ tipo: 'A', nuevo: true, nombres: ['Uno', 'Inventado'] }, { tipo: 'B', nuevo: true, nombres: ['Uno', 'Dos'] }] },
      [],
      sin(['Uno', 1], ['Dos', 1])
    )
    expect(plan.crear.map((t) => t.nombre)).toEqual(['Uno', 'Dos'])
    expect([...plan.crear.map((t) => t.nombre), ...plan.alias.map((a) => a.nombre)].some((x) => x === 'Inventado')).toBe(false)
  })
  it('no pasa del máximo de tipos: los más raros van a «Otras consultas»', () => {
    const existentes = Array.from({ length: MAX_TIPOS - 3 }, (_, i) => tipo(`Existente ${i}`))
    const lista = sin(['Muy común', 50], ['Rara uno', 1], ['Rara dos', 1], ['Rara tres', 1])
    const plan = planAgrupar(null, existentes, lista)
    expect(existentes.length + plan.crear.length).toBeLessThanOrEqual(MAX_TIPOS)
    expect(plan.crear.map((t) => t.nombre)).toContain('Muy común')
    expect(plan.crear.map((t) => t.nombre)).toContain(OTRAS)
    expect(plan.alias.some((a) => a.tipo === OTRAS)).toBe(true)
    // ningún nombre se queda sin destino
    for (const x of lista) expect(plan.crear.some((t) => clave(t.nombre) === clave(x.nombre)) || plan.alias.some((a) => clave(a.nombre) === clave(x.nombre))).toBe(true)
  })
  it('el texto para la IA lleva los existentes y los nuevos', () => {
    const t = agruparInput([tipo('Pedir cita')], sin(['Queja', 2]))
    expect(t).toContain('Pedir cita')
    expect(t).toContain('«Queja» (2 veces)')
  })
  it('cuenta los nombres que todavía no llevan a ningún tipo', () => {
    const tipos = [tipo('Pedir cita', { alias: ['Cita'] })]
    const r = nombresSinAgrupar([conv('1', 'Cita'), conv('2', 'Queja'), conv('3', 'queja'), conv('4', null)], tipos)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ nombre: 'Queja', veces: 2 })
  })
})

describe('el mes por tipo', () => {
  it('calcula los meses', () => {
    expect(mesAnterior('2026-01')).toBe('2025-12')
    expect(mesSiguiente('2026-12')).toBe('2027-01')
    expect(limitesDelMes('2026-12')).toEqual({ desde: '2026-12-01', hasta: '2027-01-01' })
    expect(nombreMes('2026-03')).toBe('marzo de 2026')
  })

  const cita = tipo('Pedir cita', { instruccion: 'Pedir nombre y teléfono', instruccion_ok: true })
  const precio = tipo('Preguntar el precio')

  it('reparte cada conversación a su tipo y separa lo que no se sabe dónde va', () => {
    const cubos = repartir(
      [
        { c: conv('1', 'Pedir cita'), run_id: '1' },
        { c: conv('2', 'preguntar el precio'), run_id: '1' },
        { c: conv('3', 'Algo raro nuevo'), run_id: '1' },
        { c: conv('4', null), run_id: '1' },
      ],
      [cita, precio],
      new Map()
    )
    const nombres = cubos.map((c) => c.nombre).sort()
    expect(nombres).toEqual(['Antes de los tipos de consulta', 'Pedir cita', 'Preguntar el precio', 'Sin agrupar'])
  })
  it('lo cambiado a mano manda sobre lo que dijo la IA', () => {
    const cubos = repartir([{ c: conv('1', 'Pedir cita'), run_id: '1' }], [cita, precio], new Map([['whatsapp|1', precio.id]]))
    expect(cubos).toHaveLength(1)
    expect(cubos[0].nombre).toBe('Preguntar el precio')
  })

  const cubo = (convs: ConvReview[], t: Tipo = cita) => ({ id: t.id, nombre: t.nombre, estado: t.estado, tipo: t, convs: convs.map((c) => ({ c, run_id: '9' })) })

  it('suma las cuentas de un tipo', () => {
    const convs = [
      conv('1', 'Pedir cita'),
      conv('2', 'Pedir cita', { resuelta: 'no', detalle_resolucion: 'No le dieron cita' }),
      conv('3', 'Pedir cita', { satisfaccion_inicio: 0.2, satisfaccion_final: -0.5 }),
      conv('4', 'Pedir cita'),
    ]
    const f = filaDe(cubo(convs), 8)
    expect(f.total).toBe(4)
    expect(f.pct).toBe(50)
    expect(f.pct_resueltas).toBe(75)
    expect(f.pct_empeoran).toBe(25)
    expect(f.sin_resolver).toEqual(['No le dieron cita'])
    expect(f.poca_muestra).toBe(true)
    expect(f.instruccion).toBe('Pedir nombre y teléfono')
  })
  it('no da avisos con pocos casos', () => {
    const f = filaDe(cubo([conv('1', 'Pedir cita', { resuelta: 'no' }), conv('2', 'Pedir cita', { resuelta: 'no' })]), 2)
    expect(f.avisos).toEqual([])
  })
  it('da avisos con casos suficientes', () => {
    const malas = Array.from({ length: 6 }, (_, i) => conv(String(i), 'Pedir cita', { resuelta: 'no', naturalidad: 2, satisfaccion_inicio: 0.3, satisfaccion_final: -0.5 }))
    const f = filaDe(cubo(malas), 6)
    expect(f.avisos.join(' ')).toContain('se resuelve del todo')
    expect(f.avisos.join(' ')).toContain('sale peor')
    expect(f.avisos.join(' ')).toContain('robot')
  })
  it('avisa si no se sigue la instrucción y solo cuenta las evaluadas', () => {
    const c = (i: number, cumple: 'si' | 'no') => conv(String(i), 'Pedir cita', {}, { tipo: { nombre: 'Pedir cita', resumen: 'x', instruccion: { cumple, porque: 'x', cita: 'y' } } })
    const f = filaDe(cubo([c(1, 'si'), c(2, 'no'), c(3, 'no'), c(4, 'no'), c(5, 'no'), c(6, 'si'), conv('7', 'Pedir cita')]), 7)
    expect(f.instruccion_eval).toEqual({ si: 2, parcial: 0, no: 4 })
    expect(f.pct_cumple).toBe(33)
    expect(avisosDe(f).join(' ')).toContain('sigue la instrucción')
  })
  it('compara con el mes anterior', () => {
    const buenas = Array.from({ length: 6 }, (_, i) => conv(String(i), 'Pedir cita', i < 3 ? { resuelta: 'no' } : {}))
    const f = filaDe(cubo(buenas), 6, { total: 8, pct_resueltas: 90, satisfaccion: null, naturalidad: null, pct_cumple: null })
    expect(f.avisos.join(' ')).toContain('bajan del 90 %')
  })
  it('los ejemplos van sin datos personales y con el peor primero', () => {
    const convs = [
      conv('34600111222', 'Pedir cita', { resuelta: 'no' }, { tipo: { nombre: 'Pedir cita', resumen: 'Ana Pérez (ana@x.com) no consiguió cita', instruccion: null } }),
      conv('2', 'Pedir cita'),
    ]
    const f = filaDe(cubo(convs), 2)
    expect(f.ejemplos[0].clase).toBe('mal')
    expect(f.ejemplos[0].resumen).not.toContain('@')
    expect(f.ejemplos[0].por_que).toContain('No se resolvió')
    expect(f.ejemplos.some((e) => e.clase === 'bien')).toBe(true)
  })
  it('«Sin consulta» y lo sin agrupar no dan avisos', () => {
    const malas = Array.from({ length: 6 }, (_, i) => conv(String(i), SIN_CONSULTA, { resuelta: 'no' }))
    const f = filaDe(cubo(malas, tipo(SIN_CONSULTA)), 6)
    expect(f.avisos).toEqual([])
  })
})

describe('qué parte del mes se ha mirado', () => {
  const run = (day: string, desde: string, hasta: string, extra: Record<string, unknown> = {}) =>
    ({ id: day, day, status: 'ok', coverage: { desde, hasta, total: 10, revisadas: 9, sin_leer: 1, verificable: true, truncado: false, ...extra } }) as unknown as VigRun

  it('detecta los días que nadie ha revisado', () => {
    const runs = [
      run('2026-12-01', '2026-11-30T23:00:00.000Z', '2026-12-01T23:00:00.000Z'),
      run('2026-12-02', '2026-12-01T23:00:00.000Z', '2026-12-02T23:00:00.000Z'),
      // el 3 y el 4 sin revisar
      run('2026-12-05', '2026-12-04T23:00:00.000Z', '2026-12-05T23:00:00.000Z'),
    ]
    const c = coberturaDe(runs, '2026-12', '2026-12-07')
    expect(c.dias_revisados).toBe(3)
    expect(c.dias_sin_revisar).toEqual(['2026-12-06', '2026-12-04', '2026-12-03'])
    expect(c.encontradas).toBe(30)
    expect(c.sin_leer).toBe(3)
  })
  it('un día que cubre la revisión siguiente (tapó el hueco) no cuenta como sin revisar', () => {
    const runs = [run('2026-12-01', '2026-11-30T23:00:00.000Z', '2026-12-01T23:00:00.000Z'), run('2026-12-03', '2026-12-01T23:00:00.000Z', '2026-12-03T23:00:00.000Z')]
    expect(coberturaDe(runs, '2026-12', '2026-12-04').dias_sin_revisar).toEqual([])
  })
  it('avisa de los días con tope y del recuento aproximado', () => {
    const c = coberturaDe([run('2026-12-01', '2026-11-30T23:00:00.000Z', '2026-12-01T23:00:00.000Z', { recortado: true, aproximado: true, verificable: false })], '2026-12', '2026-12-02')
    expect(c.dias_recortados).toBe(1)
    expect(c.aproximado).toBe(true)
    expect(c.sin_verificar).toBe(1)
  })
})

describe('el Excel', () => {
  it('calcula bien el CRC', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })
  it('es un zip con todas las partes de un libro de Excel', () => {
    const z = construirXlsx([{ nombre: 'Prueba', columnas: [{ titulo: 'A', ancho: 10 }], filas: [['hola & <adiós>'], [3]] }])
    expect(z.readUInt32LE(0)).toBe(0x04034b50)
    const texto = z.toString('utf8')
    for (const parte of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) expect(texto).toContain(parte)
    expect(texto).toContain('hola &amp; &lt;adiós&gt;')
  })
  it('un zip vacío al menos tiene su final', () => {
    expect(zip([]).readUInt32LE(0)).toBe(0x06054b50)
  })
  it('las hojas del mes no llevan datos personales', () => {
    const t = tipo('Pedir cita', { instruccion: 'Pedir nombre', instruccion_ok: true })
    const convs = [conv('34600111222', 'Pedir cita', { resuelta: 'no', detalle_resolucion: 'No hubo cita' }), ...Array.from({ length: 5 }, (_, i) => conv(String(i), 'Pedir cita'))]
    const cubo = { id: t.id, nombre: t.nombre, estado: t.estado, tipo: t, convs: convs.map((c) => ({ c, run_id: '1' })) }
    const f = filaDe(cubo, 6)
    const d = {
      mes: '2026-12',
      nombre: 'diciembre de 2026',
      en_curso: false,
      total: 6,
      filas: [f],
      global: { ...f, nombre: 'Todas las consultas' },
      global_antes: null,
      cobertura: { encontradas: 6, revisadas: 6, sin_leer: 0, dias_revisados: 1, dias_sin_revisar: [], dias_recortados: 0, aproximado: false, sin_verificar: 0 },
      sin_agrupar: { conversaciones: 0, nombres: [] },
      tipos: [t],
      nuevos: [],
      informe: null,
    }
    const hojas = hojasDelMes('PREICO', d, null)
    expect(hojas.map((h) => h.nombre)).toEqual(['Resumen por tipo', 'Ejemplos', 'Lo que no se resolvió', 'Para la reunión', 'Cómo leerlo'])
    const todo = JSON.stringify(hojas)
    expect(todo).not.toContain('34600111222')
    expect(hojas[0].filas[1][0]).toBe('Pedir cita')
    expect(hojas[0].filas[1][2]).toBe('Pedir nombre')
  })
})
