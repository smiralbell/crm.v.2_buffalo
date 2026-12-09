import { describe, expect, it } from 'vitest'
import {
  applyEnriched,
  chunkFuentes,
  enrichBatches,
  MAX_FUENTE_CHARS,
  normalizeUnifItems,
  normasActivasComoPuntos,
  parseItemsLoose,
  prefilter,
  puntoParaIA,
  propuestasATextos,
  puntosParaEnriquecer,
  referenciasText,
  type Fuente,
  type UnifItem,
} from './normas-filtro'
import { normasText, reviewInput } from './review'
import type { Norma } from '@/lib/retencion/qa/types'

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

const norma = (o: Partial<Norma> = {}): Norma => ({
  id: '1',
  code: 'PREICO-001',
  regla: 'El agente se presenta como asistente virtual con IA.',
  area: 'identidad',
  canal: 'todos',
  gravedad: 'alta',
  estado: 'activa',
  contexto: null,
  como_comprobar: null,
  origen_tipo: 'manual',
  origen_ref: null,
  created_at: '2026-01-01T00:00:00.000Z',
  ...o,
})

const punto = (o: Partial<UnifItem> = {}): UnifItem => ({
  id: 'i1',
  tipo: 'norma',
  regla: 'El agente da el precio.',
  area: 'precios',
  canal: 'todos',
  gravedad: 'media',
  fecha: null,
  fuentes: ['10'],
  accion: 'nueva',
  norma: null,
  motivo: '',
  contexto: '',
  como_comprobar: '',
  original: null,
  decision: 'pendiente',
  ...o,
})

describe('normas activas como puntos (revisar todas)', () => {
  it('cada norma activa entra una vez; las retiradas y las que ya tienen un punto propio no', () => {
    const normas = [norma(), norma({ code: 'PREICO-002', regla: 'El agente no da precios por WhatsApp.' }), norma({ code: 'PREICO-003', estado: 'retirada' })]
    const items = [punto({ id: 'i1', accion: 'modificar', norma: 'PREICO-002', tipo: 'norma' }), punto({ id: 'i2', accion: 'ya_existe', norma: 'PREICO-001', fuentes: ['11'] })]
    const r = normasActivasComoPuntos(normas, items)
    // i2 (ya existe) desaparece y sus fuentes pasan a la norma activa; PREICO-002 ya tiene su punto «modificar»
    expect(r.items.map((i) => i.id)).toEqual(['i1', 'a-PREICO-001'])
    expect(r.items[1]).toMatchObject({ norma: 'PREICO-001', accion: 'ya_existe', fuentes: ['11'] })
    expect(Array.from(r.activas)).toEqual(['a-PREICO-001'])
  })
  it('no manda a la IA lo que sobra ni lo que ya existe sin revisar', () => {
    const lista = [punto({ id: 'a' }), punto({ id: 'b', tipo: 'descartar' }), punto({ id: 'c', accion: 'ya_existe', norma: 'PREICO-001' }), punto({ id: 'd', accion: 'ya_existe', norma: 'PREICO-001' })]
    expect(puntosParaEnriquecer(lista, new Set(['d'])).map((i) => i.id)).toEqual(['a', 'd'])
  })
  it('parte en lotes', () => {
    expect(enrichBatches(Array.from({ length: 40 }, (_, i) => punto({ id: String(i) })), 18).map((l) => l.length)).toEqual([18, 18, 4])
  })
})

describe('applyEnriched (entender y mejorar)', () => {
  const normas = [norma(), norma({ code: 'PREICO-002', estado: 'sustituida' })]
  it('reescribe, añade contexto y cómo comprobar, y guarda cómo venía', () => {
    const base = [punto({ id: 'i1', regla: 'dar precios' })]
    const r = applyEnriched(
      base,
      { items: [{ n: 'i1', tipo: 'norma', regla: 'El agente no da precios por WhatsApp: deriva a un comercial.', contexto: 'Los precios dependen de la visita.', como_comprobar: 'Busca una cifra en euros dicha por el agente.', gravedad: 'alta' }] },
      normas,
      new Set()
    )
    expect(r.mejorados).toBe(1)
    expect(r.items[0]).toMatchObject({ regla: expect.stringContaining('deriva a un comercial'), contexto: 'Los precios dependen de la visita.', original: 'dar precios', gravedad: 'alta', accion: 'nueva' })
  })
  it('lo que la IA no devuelve se queda como estaba', () => {
    const base = [punto({ id: 'i1' }), punto({ id: 'i2', regla: 'El agente tutea.' })]
    const r = applyEnriched(base, { items: [{ n: 'i1', tipo: 'norma', regla: 'El agente da el precio solo si el cliente lo pide.' }] }, normas, new Set())
    expect(r.sinRespuesta).toBe(1)
    expect(r.items[1]).toEqual(base[1])
  })
  it('una norma activa bien escrita no cambia; con mejor contexto se mejora en el sitio; si no es norma se retira', () => {
    const a = punto({ id: 'a-PREICO-001', regla: 'El agente se presenta como asistente virtual con IA.', accion: 'ya_existe', norma: 'PREICO-001' })
    const activas = new Set(['a-PREICO-001'])
    const igual = applyEnriched([a], { items: [{ n: a.id, tipo: 'norma', regla: a.regla, accion: 'ya_existe', norma: 'PREICO-001' }] }, normas, activas)
    expect(igual.items[0].accion).toBe('ya_existe')
    const mejor = applyEnriched([a], { items: [{ n: a.id, tipo: 'norma', regla: a.regla, contexto: 'Obligación legal de avisar de que es una IA.', accion: 'modificar', norma: 'PREICO-001' }] }, normas, activas)
    expect(mejor.items[0]).toMatchObject({ accion: 'modificar', norma: 'PREICO-001', contexto: 'Obligación legal de avisar de que es una IA.', original: null })
    const retirar = applyEnriched([a], { items: [{ n: a.id, tipo: 'referencia', regla: 'El modelo es GPT-5.', accion: 'retirar', norma: 'PREICO-001', motivo: 'No se ve en una conversación.' }] }, normas, activas)
    expect(retirar.items[0]).toMatchObject({ tipo: 'referencia', accion: 'retirar', norma: 'PREICO-001' })
    // Aunque la IA se olvide de decir «retirar»: una norma activa que deja de ser norma sale como retirar
    const olvido = applyEnriched([a], { items: [{ n: a.id, tipo: 'descartar', regla: a.regla }] }, normas, activas)
    expect(olvido.items[0].accion).toBe('retirar')
  })
  it('una norma nueva no puede «retirar» ni «modificar» una norma que no está activa', () => {
    const base = [punto({ id: 'i1' })]
    const r = applyEnriched(base, { items: [{ n: 'i1', tipo: 'norma', regla: 'El agente tutea siempre.', accion: 'modificar', norma: 'PREICO-002' }] }, normas, new Set())
    expect(r.items[0]).toMatchObject({ accion: 'nueva', norma: null })
  })
  it('dos normas iguales tras reescribirlas: la segunda sobra', () => {
    const base = [punto({ id: 'i1' }), punto({ id: 'i2', regla: 'otra cosa' })]
    const r = applyEnriched(
      base,
      { items: [{ n: 'i1', tipo: 'norma', regla: 'El agente nunca da precios.' }, { n: 'i2', tipo: 'norma', regla: 'El agente nunca da precios' }] },
      normas,
      new Set()
    )
    expect(r.items[0].tipo).toBe('norma')
    expect(r.items[1].tipo).toBe('descartar')
  })
})

describe('las normas llegan al auditor con su contexto', () => {
  it('añade por qué existe y cómo se comprueba si lo tiene', () => {
    const txt = normasText([norma({ contexto: 'Obligación legal.', como_comprobar: 'Mira el primer mensaje del agente.' }), norma({ code: 'PREICO-002', regla: 'El agente tutea.' })])
    expect(txt).toContain('Contexto: Obligación legal.')
    expect(txt).toContain('Cómo comprobarla: Mira el primer mensaje del agente.')
    expect(txt.split('\n').filter((l) => l.startsWith('- ')).length).toBe(2)
  })
})

describe('puntoParaIA con datos reales', () => {
  it('añade los datos y el aviso de cambio solo si los hay', () => {
    const base = puntoParaIA(punto({ norma: 'N-1', accion: 'ya_existe' }))
    expect(base).not.toHaveProperty('datos_reales')
    expect(base).not.toHaveProperty('aviso_cambio')
    const con = puntoParaIA(punto({ norma: 'N-1', accion: 'ya_existe' }), { datos: '12 avisos en 200 conversaciones', aviso: 'Ahora hay otra herramienta' })
    expect(con.datos_reales).toBe('12 avisos en 200 conversaciones')
    expect(con.aviso_cambio).toBe('Ahora hay otra herramienta')
    expect(con.n).toBe('i1')
  })
})

describe('propuestasATextos', () => {
  const p = (o: Record<string, string | null> = {}) => ({
    origen: 'cerebro',
    propuesta: { accion: 'nueva', regla: 'El agente no da precios por WhatsApp.', area: 'precios', canal: 'whatsapp', gravedad: 'alta', motivo: '', norma: null as string | null, ...o },
  })
  it('solo pasan las nuevas y las mejoras; el resto sobra', () => {
    const r = propuestasATextos([p(), p({ accion: 'modificar', norma: 'N-1', regla: 'Mejora de N-1' }), p({ accion: 'ya_existe' }), p({ accion: 'no_es_norma' }), p({ regla: '  ' })])
    expect(r.pasan).toBe(2)
    expect(r.sobran).toBe(3)
    expect(r.textos).toHaveLength(1)
    expect(r.textos[0]).toContain('del cerebro')
    expect(r.textos[0]).toContain('cambia N-1')
  })
  it('parte en trozos que no pasan del tope', () => {
    const muchas = Array.from({ length: 60 }, (_, i) => p({ regla: `Regla número ${i} ${'x'.repeat(300)}` }))
    const r = propuestasATextos(muchas, 5_000)
    expect(r.textos.length).toBeGreaterThan(1)
    expect(r.textos.every((t) => t.length <= 5_000)).toBe(true)
    expect(r.textos.join('\n').split('\n')).toHaveLength(60)
  })
  it('sin propuestas no hay texto', () => {
    expect(propuestasATextos([]).textos).toEqual([])
  })
})
