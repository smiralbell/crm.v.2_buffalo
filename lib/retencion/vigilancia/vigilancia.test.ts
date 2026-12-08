import { describe, expect, it } from 'vitest'
import { daysToList, dma, fillArgs, hasNextPage, findItems, inPeriod, itemsFromPage, keepNewest, parseDate, parseLoose, reviewFrom, unverifiableReason } from './census-parse'
import { digestLine, semaforo } from './semaforo'
import { cleanPhones, type Coverage, type DayMetrics, type SourceMap } from './types'

const src: SourceMap = {
  fuente: 'conversaciones',
  servidor: 'agentes',
  list_tool: 'listar_conversaciones',
  list_args: { desde: '{desde}', hasta: '{hasta_fecha}', pagina: '{pagina}' },
  items_path: null,
  id_field: 'id',
  date_field: 'created_at',
  date_filter: true,
  page_mode: 'page',
  page_size: 50,
  detail_tool: 'ver_conversacion',
  detail_id_arg: 'id',
}

const cov = (o: Partial<Coverage> = {}): Coverage => ({
  verificable: true,
  motivo: null,
  total: 10,
  revisadas: 10,
  sin_leer: 0,
  truncado: false,
  por_fuente: {},
  ...o,
})
const met = (o: Partial<DayMetrics> = {}): DayMetrics => ({
  conversaciones: 10,
  revisadas: 10,
  bien: 10,
  incumplen: 0,
  dudosas: 0,
  sin_leer: 0,
  nota_media: 4.5,
  normas_comprobadas: 6,
  incidencias_abiertas: 0,
  incidencias_nuevas: 0,
  tickets_abiertos: 0,
  tickets_urgentes: 0,
  por_resultado: {},
  ...o,
})

describe('parte: lo que no es conversación y lo que no se pudo leer', () => {
  it('lo dice en la línea del cliente', () => {
    const c = { verificable: true, motivo: null, total: 23, revisadas: 22, sin_leer: 1, truncado: false, por_fuente: {}, sin_conversacion: 3, error_ejemplo: 'No se pudo leer: tardó demasiado' }
    const m = { incumplen: 0, dudosas: 0, normas_comprobadas: 68, incidencias_abiertas: 0 } as unknown as Parameters<typeof digestLine>[3]
    const l = digestLine('Ejemplo', 'naranja', c, m, ['1 sin poder leer'])
    expect(l).toContain('3 teléfonos sin conversación (aviso vacío)')
    expect(l).toContain('sin revisar porque: No se pudo leer: tardó demasiado')
  })
})

describe('recuento: leer lo que devuelve el MCP', () => {
  it('saca el JSON aunque venga con texto alrededor', () => {
    expect(parseLoose('Resultado:\n[{"id":1}]\nfin')).toEqual([{ id: 1 }])
  })

  it('encuentra la lista dentro de la respuesta', () => {
    expect(findItems({ total: 2, data: { items: [{ id: 'a' }, { id: 'b' }] } }, null)).toHaveLength(2)
    expect(findItems({ conversaciones: [{ id: 1 }] }, 'conversaciones')).toHaveLength(1)
  })

  it('cada elemento con su id y su fecha', () => {
    const { items, parsed } = itemsFromPage(JSON.stringify({ items: [{ id: 7, created_at: '2026-11-29T10:00:00Z' }, { nombre: 'sin id' }] }), src)
    expect(parsed).toBe(true)
    expect(items).toEqual([{ fuente: 'conversaciones', id: '7', at: '2026-11-29T10:00:00.000Z', raw: { id: 7, created_at: '2026-11-29T10:00:00Z' } }])
  })

  it('entiende fechas españolas y marcas de tiempo', () => {
    expect(parseDate('29/11/2026 10:30')?.getDate()).toBe(29)
    expect(parseDate(1764410400)?.getUTCFullYear()).toBe(2025)
  })

  it('rellena desde/hasta, página y límite', () => {
    const a = fillArgs(src.list_args, { desde: new Date('2026-11-29T00:00:00Z'), hasta: new Date('2026-11-30T00:00:00Z'), pagina: 2, offset: 50, limite: 50 })
    expect(a).toEqual({ desde: '2026-11-29T00:00:00.000Z', hasta: '2026-11-30', pagina: 2 })
  })

  it('filtra por el día con la fecha de cada elemento', () => {
    const d = new Date('2026-11-29T00:00:00Z')
    const h = new Date('2026-11-30T00:00:00Z')
    expect(inPeriod({ fuente: 'c', id: '1', at: '2026-11-29T12:00:00Z', raw: null }, d, h, false)).toBe(true)
    expect(inPeriod({ fuente: 'c', id: '1', at: '2026-11-28T12:00:00Z', raw: null }, d, h, false)).toBe(false)
    expect(inPeriod({ fuente: 'c', id: '1', at: null, raw: null }, d, h, false)).toBe(false)
  })

  it('sin filtro de fecha ni fecha en la lista, no se puede verificar', () => {
    expect(unverifiableReason({ ...src, date_filter: false, date_field: null })).toMatch(/no se puede saber/)
    expect(unverifiableReason(src)).toBeNull()
  })
})

describe('semáforo con reglas fijas', () => {
  it('verde solo si se han leído todas y no hay nada', () => {
    expect(semaforo({ coverage: cov(), metrics: met(), incumpleAlta: 0 }).estado).toBe('verde')
  })

  it('naranja si queda alguna sin leer, aunque todo lo leído esté bien', () => {
    const r = semaforo({ coverage: cov({ revisadas: 9, sin_leer: 1 }), metrics: met(), incumpleAlta: 0 })
    expect(r.estado).toBe('naranja')
    expect(r.razones).toContain('1 sin poder leer')
  })

  it('gris si no se pueden contar las conversaciones: nunca verde', () => {
    expect(semaforo({ coverage: cov({ verificable: false, motivo: 'sin fecha' }), metrics: met(), incumpleAlta: 0 }).estado).toBe('gris')
  })

  it('rojo con un incumplimiento grave o una incidencia nueva, aunque no se pueda verificar', () => {
    expect(semaforo({ coverage: cov(), metrics: met({ incumplen: 1 }), incumpleAlta: 1 }).estado).toBe('rojo')
    expect(semaforo({ coverage: cov({ verificable: false }), metrics: met({ incidencias_nuevas: 1 }), incumpleAlta: 0 }).estado).toBe('rojo')
  })

  it('la línea del parte dice cuántos contactos se han revisado de cuántos', () => {
    expect(digestLine('Vicente', 'verde', cov({ total: 47, revisadas: 47 }), met(), [])).toBe(
      '🟢 Vicente: 47 de 47 contactos revisados · 0 incumplen · 0 dudosas · 6 normas'
    )
    // Detrás de las cifras no se repiten: solo lo que no dicen
    expect(digestLine('Vicente', 'naranja', cov({ total: 47, revisadas: 40 }), met({ incumplen: 1, dudosas: 2 }), ['1 incumplimiento', '2 dudosas', '7 sin poder leer'])).toBe(
      '🟠 Vicente: 40 de 47 contactos revisados · 1 incumple · 2 dudosas · 6 normas → 7 sin poder leer'
    )
  })
})

describe('cada revisión: las nuevas desde la anterior, como mucho las 200 más recientes', () => {
  const hasta = new Date('2026-11-30T23:00:00Z')

  it('arranca donde llegó la revisión anterior', () => {
    const ayer = new Date('2026-11-29T23:00:00Z')
    expect(reviewFrom(ayer, hasta)).toEqual(ayer)
  })

  it('sin revisión anterior, o si hace mucho, mira como mucho 7 días', () => {
    const tope = new Date('2026-11-23T23:00:00Z')
    expect(reviewFrom(null, hasta)).toEqual(tope)
    expect(reviewFrom(new Date('2026-10-01T00:00:00Z'), hasta)).toEqual(tope)
  })

  it('se queda con las más recientes y dice cuántas había', () => {
    const items = Array.from({ length: 250 }, (_, i) => ({
      fuente: 'conversaciones',
      id: String(i),
      at: new Date(Date.UTC(2026, 10, 30, 0, i)).toISOString(),
      raw: null,
    }))
    const r = keepNewest([{ fuente: 'conversaciones', id: 'sin-fecha', at: null, raw: null }, ...items], 200)
    expect(r.items).toHaveLength(200)
    expect(r.encontradas).toBe(251)
    expect(r.recortado).toBe(true)
    expect(r.items[0].id).toBe('249')
    expect(r.items.some((x) => x.id === 'sin-fecha')).toBe(false)
    expect(keepNewest(items.slice(0, 10), 200)).toMatchObject({ encontradas: 10, recortado: false })
  })
})

describe('fechas a la española y recuento aproximado', () => {
  it('dma da DD-MM-AAAA y los marcadores _dma se rellenan', () => {
    expect(dma(new Date('2026-12-03T10:00:00Z'))).toBe('03-12-2026')
    const a = fillArgs({ fecha_desde: '{desde_dma}', fecha_hasta: '{hasta_dma}', texto: 'del {desde_dma}' }, {
      desde: new Date('2026-12-01T00:00:00Z'),
      hasta: new Date('2026-12-03T00:00:00Z'),
      pagina: 1,
      offset: 0,
      limite: 50,
    })
    expect(a).toEqual({ fecha_desde: '01-12-2026', fecha_hasta: '03-12-2026', texto: 'del 01-12-2026' })
  })

  it('un recuento aproximado nunca da verde', () => {
    const r = semaforo({ coverage: cov({ aproximado: true }), metrics: met(), incumpleAlta: 0 })
    expect(r.estado).toBe('naranja')
    expect(r.razones.join(' ')).toContain('aproximado')
  })
})

describe('números de WhatsApp del parte', () => {
  it('deja solo cifras, quita repetidos y lo que no es un móvil', () => {
    expect(cleanPhones(['+34 600 11 22 33', '34600112233', '123', 'abc'])).toEqual(['34600112233'])
    expect(cleanPhones('34600112233, 34611223344')).toEqual(['34600112233', '34611223344'])
    expect(cleanPhones(null)).toEqual([])
  })
})

describe('listado por actividad día a día (logs por contacto)', () => {
  const logs: SourceMap = {
    ...src,
    fuente: 'conversaciones y llamadas',
    list_tool: 'listar_logs',
    list_args: { fecha: '{fecha_dma}' },
    items_path: 'datos.archivos',
    id_field: 'nombre',
    id_pattern: '^([0-9]{8,15})_',
    date_field: null,
    date_filter: true,
    por_dia: true,
    page_mode: 'none',
  }
  const page = JSON.stringify({
    aviso: 'x',
    datos: {
      total: 4,
      archivos: [
        { nombre: '03-12-2026.log', lineas: 670 },
        { nombre: '34600000001_03-12-2026.log', lineas: 15 },
        { nombre: '34600000002_03-12-2026.log', lineas: 114 },
        { nombre: 'emails_03-12-2026.log', lineas: 53 },
      ],
    },
  })

  it('saca el teléfono del nombre del archivo y descarta el log general y el de correos', () => {
    const dia = new Date('2026-12-03T00:00:00Z')
    const { items, parsed } = itemsFromPage(page, logs, dia)
    expect(parsed).toBe(true)
    expect(items.map((i) => i.id)).toEqual(['34600000001', '34600000002'])
    expect(items[0].at).toBe('2026-12-03T00:00:00.000Z')
  })

  it('rellena {fecha_dma} con el día que se lista', () => {
    const a = fillArgs(logs.list_args, { desde: new Date('2026-12-01T05:30:00Z'), hasta: new Date('2026-12-04T05:30:00Z'), pagina: 1, offset: 0, limite: 50, dia: new Date('2026-12-03T00:00:00Z') })
    expect(a).toEqual({ fecha: '03-12-2026' })
  })

  it('lista los días del periodo, del más reciente al más antiguo, y el primero desde la hora de inicio', () => {
    const d = daysToList(new Date('2026-12-02T05:30:00Z'), new Date('2026-12-04T05:30:00Z'))
    expect(d.map((x) => x.toISOString())).toEqual(['2026-12-04T00:00:00.000Z', '2026-12-03T00:00:00.000Z', '2026-12-02T05:30:00.000Z'])
    // Los del periodo siempre cuentan
    for (const x of d) expect(inPeriod({ fuente: 'c', id: '1', at: x.toISOString(), raw: {} }, new Date('2026-12-02T05:30:00Z'), new Date('2026-12-04T05:30:00Z'), true)).toBe(true)
  })

  it('un listado día a día cuenta como filtrado por fecha', () => {
    expect(unverifiableReason({ ...logs, date_filter: false })).toBeNull()
  })

  it('sabe si el detalle trae otra página', () => {
    expect(hasNextPage(JSON.stringify({ datos: { paginacion: { hay_siguiente: true } } }))).toBe(true)
    expect(hasNextPage(JSON.stringify({ datos: { paginacion: { hay_siguiente: false } } }))).toBe(false)
  })
})

describe('daysToList con rangos largos', () => {
  it('en 90 días se quedan los 31 más recientes, empezando por hoy', () => {
    const d = daysToList(new Date('2026-09-05T00:00:00Z'), new Date('2026-12-04T05:30:00Z'))
    expect(d).toHaveLength(31)
    expect(d[0].toISOString()).toBe('2026-12-04T00:00:00.000Z')
    expect(d[30].toISOString()).toBe('2026-11-04T00:00:00.000Z')
  })

  it('un periodo que acaba justo a las 00:00 no incluye ese día', () => {
    const d = daysToList(new Date('2026-12-02T00:00:00Z'), new Date('2026-12-04T00:00:00Z'))
    expect(d.map((x) => x.toISOString().slice(0, 10))).toEqual(['2026-12-03', '2026-12-02'])
  })
})
