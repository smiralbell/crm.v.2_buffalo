import { describe, expect, it } from 'vitest'
import { aplicarChoques, conChoque, planChoque, puntosParaChoques } from './normas-choques'
import { arrastrarPendientes, paraLeer, type Fuente, type UnifItem } from './normas-filtro'

const punto = (id: string, regla: string, extra: Partial<UnifItem> = {}): UnifItem => ({
  id,
  tipo: 'norma',
  regla,
  area: '',
  canal: 'todos',
  gravedad: 'media',
  fecha: null,
  fuentes: ['1'],
  accion: 'nueva',
  norma: null,
  motivo: '',
  contexto: '',
  como_comprobar: '',
  original: null,
  decision: 'pendiente',
  ...extra,
})
const normas = [
  { code: 'N-1', estado: 'activa' as const, regla: 'El agente tutea.' },
  { code: 'N-2', estado: 'activa' as const, regla: 'El agente trata de usted.' },
  { code: 'N-3', estado: 'retirada' as const, regla: 'Vieja.' },
]

describe('contradicciones', () => {
  it('de usted contra de tú: se anota y pasa a sustituir esa norma', () => {
    const r = aplicarChoques([punto('i1', 'El agente habla de usted.')], { choques: [{ punto: 'i1', contra: 'N-1', explicacion: 'Una tutea y la otra no.' }] }, normas)
    expect(r.nuevos).toBe(1)
    expect(r.items[0]).toMatchObject({ accion: 'modificar', norma: 'N-1' })
    expect(r.items[0].choques).toEqual([{ norma: 'N-1', punto: null, texto: 'El agente tutea.', explicacion: 'Una tutea y la otra no.' }])
    expect(conChoque(r.items)).toHaveLength(1)
  })

  it('da igual el orden en que lo diga la IA, y no se repite la pareja', () => {
    const r = aplicarChoques(
      [punto('i1', 'El agente habla de usted.')],
      { choques: [{ punto: 'N-1', contra: 'i1' }, { punto: 'i1', contra: 'n-1' }] },
      normas
    )
    expect(r.nuevos).toBe(1)
    expect(r.items[0].choques?.[0].norma).toBe('N-1')
  })

  it('no vale una pareja inventada, retirada o consigo misma', () => {
    const r = aplicarChoques([punto('i1', 'Algo.'), punto('i2', 'Referencia.', { tipo: 'referencia' })], {
      choques: [{ punto: 'i1', contra: 'N-3' }, { punto: 'i1', contra: 'N-99' }, { punto: 'i1', contra: 'i1' }, { punto: 'i2', contra: 'N-1' }],
    }, normas)
    expect(r.nuevos).toBe(0)
  })

  it('entre dos puntos nuevos se anota en el más reciente', () => {
    const r = aplicarChoques(
      [punto('i1', 'Atiende hasta las 18 h.', { fecha: '2026-01-01' }), punto('i2', 'Atiende hasta las 20 h.', { fecha: '2026-03-01' })],
      { choques: [{ punto: 'i1', contra: 'i2' }] },
      normas
    )
    expect(r.items[0].choques).toBeUndefined()
    expect(r.items[1].choques?.[0]).toMatchObject({ punto: 'i1', texto: 'Atiende hasta las 18 h.' })
  })

  it('dos normas activas que se contradicen salen una sola vez', () => {
    const items = [punto('a-N-1', 'El agente tutea.', { accion: 'ya_existe', norma: 'N-1', fuentes: [] }), punto('a-N-2', 'El agente trata de usted.', { accion: 'ya_existe', norma: 'N-2', fuentes: [] })]
    expect(puntosParaChoques(items)).toHaveLength(2)
    const r = aplicarChoques(items, { choques: [{ punto: 'a-N-1', contra: 'N-2' }, { punto: 'a-N-2', contra: 'N-1' }] }, normas)
    expect(r.nuevos).toBe(1)
    expect(conChoque(r.items)).toHaveLength(1)
  })
})

describe('resolver una contradicción', () => {
  const choque = (norma: string | null, p: string | null = null) => ({ norma, punto: p, texto: 't', explicacion: 'e' })

  it('vale lo nuevo: sustituye la antigua', () => {
    const it1 = punto('i1', 'De usted.', { accion: 'modificar', norma: 'N-1', choques: [choque('N-1'), choque('N-4')] })
    expect(planChoque(it1, 'nueva')).toEqual({ retirar: ['N-4'], descartar: [], aprobar: { accion: 'modificar', norma: 'N-1' } })
  })

  it('vale lo de antes: no se crea nada ni se retira nada', () => {
    expect(planChoque(punto('i1', 'x', { choques: [choque('N-1')] }), 'anterior')).toEqual({ retirar: [], descartar: [], aprobar: null })
  })

  it('no se contradicen: entra como norma nueva y la antigua se queda', () => {
    const it1 = punto('i1', 'x', { accion: 'modificar', norma: 'N-1', choques: [choque('N-1')] })
    expect(planChoque(it1, 'las_dos')).toEqual({ retirar: [], descartar: [], aprobar: { accion: 'nueva', norma: null } })
  })

  it('entre dos puntos nuevos, quedarse con este descarta el otro', () => {
    expect(planChoque(punto('i2', 'x', { choques: [choque(null, 'i1')] }), 'nueva')).toEqual({ retirar: [], descartar: ['i1'], aprobar: { accion: 'nueva', norma: null } })
  })

  it('entre dos activas, se retira la que pierde', () => {
    const a = punto('a-N-1', 'x', { accion: 'ya_existe', norma: 'N-1', choques: [choque('N-2')] })
    expect(planChoque(a, 'nueva')).toEqual({ retirar: ['N-2'], descartar: [], aprobar: null })
    expect(planChoque(a, 'anterior')).toEqual({ retirar: ['N-1'], descartar: [], aprobar: null })
  })
})

describe('cambios del repositorio en el filtro', () => {
  const fuente = (id: string, tipo: Fuente['tipo'], filtrada_at: string | null = null): Fuente => ({ id, tipo, ref: id, titulo: id, texto: 'texto', incluida: true, filtrada_at, created_at: '2026-01-01' })

  it('un cambio ya filtrado no se vuelve a leer, y «cambios» solo lee los nuevos', () => {
    const todas = [fuente('m', 'manual', '2026-01-02'), fuente('r1', 'repo', '2026-01-02'), fuente('r2', 'repo')]
    expect(paraLeer(todas).map((f) => f.id)).toEqual(['m', 'r2'])
    expect(paraLeer(todas, 'cambios').map((f) => f.id)).toEqual(['r2'])
  })

  it('lo que seguía sin decidir se arrastra, con id propio y sus contradicciones', () => {
    const previos = [
      punto('i1', 'Sin decidir de antes.', { fuentes: ['r1'] }),
      punto('i2', 'Choca con la primera.', { fuentes: ['r1'], choques: [{ norma: null, punto: 'i1', texto: 't', explicacion: 'e' }] }),
      punto('i3', 'Ya decidida.', { fuentes: ['r1'], decision: 'norma' }),
      punto('i4', 'Se vuelve a leer.', { fuentes: ['m'] }),
      punto('i5', 'Lo mismo que lo nuevo.', { fuentes: ['r1'] }),
    ]
    const r = arrastrarPendientes(previos, '7', new Set(['m']), [punto('i1', 'Lo mismo que lo nuevo.')])
    expect(r.map((i) => i.id)).toEqual(['p7-i1', 'p7-i2'])
    expect(r[1].choques?.[0].punto).toBe('p7-i1')
    // Arrastrado otra vez, conserva su id
    expect(arrastrarPendientes(r, '9', new Set(), []).map((i) => i.id)).toEqual(['p7-i1', 'p7-i2'])
  })
})
