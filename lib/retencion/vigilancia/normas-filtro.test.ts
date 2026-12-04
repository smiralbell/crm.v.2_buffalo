import { describe, expect, it } from 'vitest'
import { chunkFuentes, MAX_FUENTE_CHARS, normalizeUnifItems, parseItemsLoose, prefilter, referenciasText, type Fuente } from './normas-filtro'
import { reviewInput } from './review'

let n = 0
const f = (o: Partial<Fuente> = {}): Fuente => ({
  id: String(++n),
  tipo: 'manual',
  ref: null,
  titulo: 'Nota',
  texto: 'La IA se presenta siempre como asistente virtual.',
  incluida: true,
  created_at: `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00.000Z`,
  ...o,
})

describe('prefilter (sin IA)', () => {
  it('quita las repetidas aunque cambien tildes, mayúsculas o espacios, y se queda con la más reciente', () => {
    const a = f({ texto: 'Se tutea al cliente.' })
    const b = f({ texto: 'SE   TÚTEA al cliente' })
    const pf = prefilter([a, b])
    expect(pf.usadas.map((x) => x.id)).toEqual([b.id])
    expect(pf.repetidas).toEqual([{ id: a.id, igual_a: b.id }])
  })
  it('quita las apagadas y las vacías', () => {
    const pf = prefilter([f({ incluida: false }), f({ titulo: '', texto: ' . ' })])
    expect(pf.usadas).toHaveLength(0)
    expect(pf.vacias).toHaveLength(1)
  })
  it('recorta las muy largas', () => {
    const pf = prefilter([f({ texto: 'x'.repeat(MAX_FUENTE_CHARS + 50) })])
    expect(pf.usadas[0].texto.length).toBe(MAX_FUENTE_CHARS)
    expect(pf.recortadas).toHaveLength(1)
  })
  it('devuelve las usadas de la más antigua a la más reciente', () => {
    const a = f({ texto: 'primera regla del cliente' })
    const b = f({ texto: 'segunda regla del cliente' })
    expect(prefilter([b, a]).usadas.map((x) => x.id)).toEqual([a.id, b.id])
  })
})

describe('chunkFuentes', () => {
  it('junta fuentes pequeñas y parte las grandes por párrafos, con su etiqueta', () => {
    const small = f({ texto: 'corta' })
    const big = f({ titulo: 'Registro', texto: Array.from({ length: 40 }, (_, i) => `Párrafo ${i} ${'y'.repeat(90)}`).join('\n\n') })
    const labels = new Map([
      [small.id, 'F1'],
      [big.id, 'F2'],
    ])
    const chunks = chunkFuentes([small, big], labels, 1500)
    expect(chunks.length).toBeGreaterThan(2)
    expect(chunks[0]).toContain('[F1]')
    expect(chunks.every((c) => c.length <= 1500)).toBe(true)
    expect(chunks.slice(1).every((c) => c.includes('[F2]'))).toBe(true)
  })
})

describe('normalizeUnifItems', () => {
  const labels = new Map([
    ['10', 'F1'],
    ['11', 'F2'],
  ])
  const normas = [
    { code: 'PREICO-001', estado: 'activa' as const },
    { code: 'PREICO-002', estado: 'sustituida' as const },
  ]
  it('traduce las etiquetas a ids, limpia tipos y quita repetidos', () => {
    const items = normalizeUnifItems(
      {
        items: [
          { tipo: 'norma', regla: 'El agente se presenta como asistente virtual con IA.', fuentes: ['F1', '[F2]', 'F9'], gravedad: 'alta', accion: 'ya_existe', norma: 'preico-001', fecha: '2026-10-30' },
          { tipo: 'norma', regla: 'El agente se presenta como asistente virtual con IA', fuentes: ['F2'] },
          { tipo: 'raro', regla: 'Los logs pasan a SQLite.', fuentes: ['F2'] },
          { tipo: 'norma', regla: 'x' },
        ],
      },
      labels,
      normas
    )
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ tipo: 'norma', fuentes: ['10', '11'], gravedad: 'alta', accion: 'ya_existe', norma: 'PREICO-001', fecha: '2026-10-30', decision: 'pendiente' })
    expect(items[1].tipo).toBe('referencia')
  })
  it('una norma que dice modificar una norma que no está activa pasa a nueva', () => {
    const [it] = normalizeUnifItems({ items: [{ tipo: 'norma', regla: 'El agente tutea siempre.', accion: 'modificar', norma: 'PREICO-002' }] }, labels, normas)
    expect(it.accion).toBe('nueva')
    expect(it.norma).toBeNull()
  })
  it('una respuesta rota no da puntos', () => {
    expect(normalizeUnifItems(null, labels, normas)).toEqual([])
    expect(normalizeUnifItems({ items: 'no' }, labels, normas)).toEqual([])
  })
})

describe('parseItemsLoose (respuesta de la IA)', () => {
  it('lee el JSON normal, con ```json o con texto alrededor', () => {
    expect(parseItemsLoose('{"items":[{"tipo":"norma"}]}')).toEqual({ items: [{ tipo: 'norma' }], completo: true })
    expect(parseItemsLoose('```json\n{"items":[{"a":1}]}\n```').items).toHaveLength(1)
    expect(parseItemsLoose('Aquí tienes: {"items":[{"a":1},{"a":2}]} Espero que sirva').items).toHaveLength(2)
    expect(parseItemsLoose('[{"a":1}]').completo).toBe(true)
  })
  it('rescata los puntos completos de una respuesta cortada', () => {
    const cut = '{"items":[{"tipo":"norma","regla":"Con } y \\" dentro","fuentes":["F1"]},{"tipo":"referencia","regla":"Otra"},{"tipo":"norma","regla":"cort'
    const r = parseItemsLoose(cut)
    expect(r.completo).toBe(false)
    expect(r.items).toHaveLength(2)
    expect((r.items[0] as { regla: string }).regla).toBe('Con } y " dentro')
  })
  it('una respuesta vacía o sin JSON no rompe nada', () => {
    expect(parseItemsLoose('')).toEqual({ items: [], completo: false })
    expect(parseItemsLoose('Lo siento, no puedo').items).toEqual([])
  })
})

describe('referencias para el auditor', () => {
  it('se pasan al revisar, separadas de las normas', () => {
    const refs = referenciasText([{ texto: 'Los correos al equipo salen 10 minutos después del último mensaje.' }])
    const input = reviewInput('PREICO', 'sistema', [], 'CHAT 1', 'hola', refs)
    expect(input).toContain('REFERENCIAS DEL SISTEMA')
    expect(input.indexOf('REFERENCIAS')).toBeLessThan(input.indexOf('NORMAS'))
    expect(reviewInput('PREICO', 'sistema', [], 'CHAT 1', 'hola')).not.toContain('REFERENCIAS')
  })
  it('respeta el tope de longitud', () => {
    expect(referenciasText(Array.from({ length: 100 }, () => ({ texto: 'z'.repeat(100) })), 500).length).toBeLessThanOrEqual(500)
  })
})
