import { describe, expect, it } from 'vitest'
import { leerRango } from './rango'
import { conservarHablantes, Frases, horaReal, mezclar, mismaSala, siguienteSesion, sufijoDeSesion, type Segmento, type TokenSoniox } from './segmentos'
import { emparejar } from './fireflies-vivo'

const tk = (text: string, o: Partial<TokenSoniox> = {}): TokenSoniox => ({ text, is_final: true, speaker: '1', language: 'es', ...o })
const seg = (id: number, rev: number, en: string, texto = 'x'): Segmento => ({ id, rev, fuente: 'soniox', hablante: 'Persona 1', texto, idioma: null, en })

describe('frases a partir de las palabras de Soniox', () => {
  const nueva = () => new Frases('p', (ms) => 1000 + ms)

  it('cierra la frase al cambiar de persona y conserva cuándo empezó', () => {
    const f = nueva()
    expect(f.recibir([tk('Hola', { start_ms: 500 }), tk(' a todos.')])).toEqual([])
    const s = f.recibir([tk('Bon', { speaker: '2', language: 'ca', start_ms: 2000 }), tk(' dia', { speaker: '2', language: 'ca' }), tk('<end>')])
    expect(s.map((x) => [x.clave, x.hablante, x.texto, x.idioma, x.en])).toEqual([
      ['p:0', 'Persona 1', 'Hola a todos.', 'es', new Date(1500).toISOString()],
      ['p:1', 'Persona 2', 'Bon dia', 'ca', new Date(3000).toISOString()],
    ])
  })

  it('lo provisional se enseña pero no se guarda', () => {
    const f = nueva()
    expect(f.recibir([tk('Son'), tk(' veinte', { is_final: false })])).toEqual([])
    expect(f.parcial).toBe('Son veinte')
    f.recibir([tk(' treinta', { is_final: false })])
    expect(f.parcial).toBe('Son treinta')
    expect(f.fin().map((s) => s.texto)).toEqual(['Son'])
    expect(f.parcial).toBe('')
  })

  it('parte los monólogos por un punto', () => {
    const f = nueva()
    const s = f.recibir(Array.from({ length: 60 }, (_, i) => tk(i % 10 === 9 ? ' fin.' : ' palabra')))
    expect(s.length).toBeGreaterThan(1)
    expect(s.every((x) => x.texto.endsWith('.'))).toBe(true)
  })

  it('tras un corte no confunde a las personas', () => {
    const f = new Frases('p', (ms) => ms, sufijoDeSesion(1))
    f.recibir([tk('Hola')])
    expect(f.fin()[0].hablante).toBe('Persona 1b')
    expect(siguienteSesion([])).toBe(0)
    expect(siguienteSesion(['Persona 1', 'Marta'])).toBe(1)
    expect(siguienteSesion(['Persona 2b', 'Persona 1'])).toBe(2)
    expect(siguienteSesion([`Persona 1${sufijoDeSesion(30)}`])).toBe(31)
  })
})

it('las pausas se suman a la hora real', () => {
  const pausas: [number, number][] = [
    [1000, 60_000],
    [5000, 30_000],
  ]
  expect(horaReal(0, pausas, 999)).toBe(999)
  expect(horaReal(0, pausas, 1000)).toBe(61_000)
  expect(horaReal(0, pausas, 6000)).toBe(96_000)
})

it('al repasar el audio, cada persona conserva su etiqueta', () => {
  const t = (s: number) => new Date(s * 1000).toISOString()
  const viejos = [
    { hablante: 'Persona 1', en: t(0) },
    { hablante: 'Persona 2', en: t(10) },
    { hablante: 'Persona 1', en: t(20) },
  ]
  const nuevos = [
    { hablante: 'Persona 2', en: t(0), texto: 'aaaa' },
    { hablante: 'Persona 1', en: t(11), texto: 'bbbb' },
    { hablante: 'Persona 2', en: t(20), texto: 'cccc' },
    { hablante: 'Persona 3', en: t(300), texto: 'dddd' },
  ]
  expect(conservarHablantes(viejos, nuevos).map((n) => n.hablante)).toEqual(['Persona 1', 'Persona 2', 'Persona 1', 'Persona 3'])
  // Alguien que no se oyó en directo no hereda la etiqueta de otro
  expect(conservarHablantes([viejos[0]], [{ hablante: 'Persona 1', en: t(300), texto: 'z' }])[0].hablante).toBe('Persona 1 (nueva)')
  expect(conservarHablantes([], nuevos)).toBe(nuevos)
})

it('mezcla lo nuevo por versión, en orden y sin repetir', () => {
  const a = [seg(1, 1, '2026-01-01T10:00:00Z'), seg(2, 2, '2026-01-01T10:01:00Z')]
  const r = mezclar(a, [seg(1, 5, '2026-01-01T10:00:00Z', 'corregido'), seg(2, 1, '2026-01-01T10:01:00Z', 'viejo'), seg(3, 6, '2026-01-01T09:00:00Z')], [])
  expect(r.map((s) => [s.id, s.texto])).toEqual([[3, 'x'], [1, 'corregido'], [2, 'x']])
  expect(mezclar(r, [], [3]).map((s) => s.id)).toEqual([1, 2])
  expect(mezclar(a, [])).toBe(a)
})

describe('Fireflies: qué videollamada es cuál', () => {
  it('reconoce la misma sala con enlaces distintos', () => {
    expect(mismaSala('https://meet.google.com/abc-defg-hij?authuser=1', 'https://meet.google.com/abc-defg-hij')).toBe(true)
    expect(mismaSala('https://us02web.zoom.us/j/12345678901?pwd=x', 'https://zoom.us/wc/12345678901/join')).toBe(true)
    expect(mismaSala('https://meet.google.com/abc-defg-hij', 'https://meet.google.com/zzz-defg-hij')).toBe(false)
    expect(mismaSala(null, null)).toBe(false)
  })
  it('primero por la sala; por el título solo si falta un enlace', () => {
    const nuestras = [
      { id: 'a', enlace: 'https://meet.google.com/aaa', titulo: 'Reunión' },
      { id: 'b', enlace: null, titulo: 'Auditoría Marta' },
      { id: 'c', enlace: 'https://meet.google.com/ccc', titulo: 'Otra' },
    ]
    const ff = [
      { id: '1', title: 'auditoría marta', meeting_link: 'https://meet.google.com/bbb' },
      { id: '2', title: 'x', meeting_link: 'https://meet.google.com/aaa' },
      { id: '3', title: 'Otra', meeting_link: 'https://meet.google.com/ddd' },
    ]
    expect(Array.from(emparejar(nuestras, ff))).toEqual([['a', '2'], ['b', '1']])
  })
})

it('lee los saltos dentro del audio', () => {
  expect(leerRango(undefined, 100)).toBeNull()
  expect(leerRango('bytes=0-', 100)).toEqual({ desde: 0, hasta: 99 })
  expect(leerRango('bytes=10-500', 100)).toEqual({ desde: 10, hasta: 99 })
  expect(leerRango('bytes=-20', 100)).toEqual({ desde: 80, hasta: 99 })
  expect(leerRango('bytes=100-', 100)).toBe('fuera')
})
