import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ query: vi.fn() }))

import { emptyFacts } from './brain-format'
import { filtrarContestados, quitarHuecosContestados } from './huecos'
import { soloDeLoTocado, type CambioCerebro } from './norma-avisos'
import { cerebroParaExamen, examinarCerebro } from './prueba'
import { aplicarGrupos, listaParaUnir, unirRepetidos } from './repetidos'
import { ocultarPersonales } from '../registro/contexto'
import type { Brain, BrainFacts, BrainPregunta } from './types'

const usage = { tokens_in: 1, tokens_out: 1, cost_usd: 0 }
const contesta = (...textos: string[]) => {
  let i = 0
  return vi.fn(async () => ({ text: textos[Math.min(i++, textos.length - 1)], usage, finish: 'stop' }))
}

const agente = (nombre: string, detalle: string, fuente: string, herramientas: string[] = []) => ({ nombre, detalle, fuentes: [fuente], rol: '', canal: '', modelo: '', herramientas })

const facts = (): BrainFacts => ({
  ...emptyFacts(),
  agentes: [
    agente('Asistente de voz (Retell)', 'Atiende las llamadas.', 'voz.ts', ['agendar']),
    agente('Asistente de chat web', 'Atiende el chat.', 'chat.ts'),
    agente('IA de voz del despacho', 'Habla de usted.', 'prompt.ts', ['derivar']),
  ],
})

describe('juntar lo repetido', () => {
  it('une lo que es lo mismo sin perder detalle, fuentes ni herramientas', () => {
    const { facts: f, juntados } = aplicarGrupos(facts(), { grupos: [{ seccion: 'agentes', numeros: [1, 3] }] })
    expect(f.agentes.map((a) => a.nombre)).toEqual(['Asistente de voz (Retell)', 'Asistente de chat web'])
    expect(f.agentes[0].detalle).toContain('Atiende las llamadas.')
    expect(f.agentes[0].detalle).toContain('Habla de usted.')
    expect(f.agentes[0].fuentes).toEqual(['voz.ts', 'prompt.ts'])
    expect(f.agentes[0].herramientas).toEqual(['agendar', 'derivar'])
    expect(juntados).toEqual([{ seccion: 'agentes', nombre: 'Asistente de voz (Retell)', otros: ['IA de voz del despacho'] }])
  })

  it('no toca los hechos originales (los que se guardan para el siguiente rastreo)', () => {
    const original = facts()
    aplicarGrupos(original, { grupos: [{ seccion: 'agentes', numeros: [1, 3] }] })
    expect(original.agentes.map((a) => a.nombre)).toEqual(['Asistente de voz (Retell)', 'Asistente de chat web', 'IA de voz del despacho'])
  })

  it('ignora grupos que no cuadran', () => {
    const { facts: f, juntados } = aplicarGrupos(facts(), { grupos: [{ seccion: 'inventada', numeros: [1, 2] }, { seccion: 'agentes', numeros: [2, 99] }, { seccion: 'agentes', numeros: 'todos' }] })
    expect(f.agentes).toHaveLength(3)
    expect(juntados).toEqual([])
  })

  it('si juntar recortaría datos, se quedan aparte', () => {
    const f = { ...emptyFacts(), conocimiento: [{ nombre: 'Precios', detalle: 'a'.repeat(8_000), fuentes: [] }, { nombre: 'Tarifas', detalle: 'b'.repeat(8_000), fuentes: [] }] }
    expect(aplicarGrupos(f, { grupos: [{ seccion: 'conocimiento', numeros: [1, 2] }] }).facts.conocimiento).toHaveLength(2)
  })

  it('manda a la IA las listas numeradas y, si falla, deja todo como estaba', async () => {
    expect(listaParaUnir(facts())).toContain('## agentes\n1. Asistente de voz (Retell)')
    const f = facts()
    const r = await unirRepetidos({ facts: f, chat: contesta('esto no es JSON') })
    expect(r.facts).toBe(f)
  })
})

describe('huecos falsos', () => {
  const cerebro = 'Las llamadas salientes se lanzan cuando llega un formulario de la web.'
  const huecos = ['No consta qué dispara las llamadas salientes.', 'No consta cómo se paga la consulta.']

  it('quita solo lo que está contestado con una frase que existe', () => {
    const raw = { contestados: [{ n: 1, frase: 'se lanzan cuando llega un formulario' }, { n: 2, frase: 'se paga con tarjeta en la web' }] }
    expect(filtrarContestados(raw, huecos, cerebro).quedan).toEqual([huecos[1]])
  })

  it('si la IA falla, se quedan todos', async () => {
    expect(await quitarHuecosContestados({ huecos, cerebro, chat: contesta('') })).toEqual(huecos)
  })
})

describe('falsos avisos de normas viejas', () => {
  const cambios: CambioCerebro[] = [
    { seccion: 'Flujo', tipo: 'quitado', nombre: 'Derivación a abogado', fuentes: ['dueño/repo/lib/derivar.ts'] },
    { seccion: 'Flujo', tipo: 'nuevo', nombre: 'Cita', fuentes: ['dueño/repo/lib/citas.ts'] },
  ]
  it('sin nada cambiado en el sistema no hay cambios, aunque los nombres sean otros', () => {
    expect(soloDeLoTocado(cambios, [])).toEqual([])
  })
  it('solo cuenta lo que sale de un archivo cambiado', () => {
    expect(soloDeLoTocado(cambios, ['lib/citas.ts']).map((c) => c.nombre)).toEqual(['Cita'])
  })
  it('si no se puede saber qué cambió, se revisa todo', () => {
    expect(soloDeLoTocado(cambios, null)).toHaveLength(2)
  })
})

describe('examen: un fallo de la IA no es un fallo del cerebro', () => {
  const brain = { ...emptyFacts(), resumen: '', identidad: { negocio: '', asistente: '', tono: '', horario: '', contacto: '' }, huecos: [] } as unknown as Brain
  const preguntas = [{ id: '1', pregunta: '¿A qué hora abrís los viernes?', esperada: 'A las 9.', origen: 'auto' }] as unknown as BrainPregunta[]

  it('si la respuesta sale vacía, se repite', async () => {
    const chat = contesta('', 'A las 9.', '{"resultado":"si","motivo":"igual"}')
    const r = await examinarCerebro({ brain, preguntas, anterior: null, chat })
    expect(r).toMatchObject({ nota: 100, aciertos: 1, total: 1 })
  })

  it('si la corrección no llega ni a la segunda, la pregunta no puntúa', async () => {
    const chat = contesta('A las 9.', '', '')
    const r = await examinarCerebro({ brain, preguntas, anterior: null, chat })
    expect(r).toMatchObject({ total: 0, fallos: 0 })
  })

  it('de la respuesta en JSON se queda solo lo contestado', async () => {
    const chat = contesta('{"dato":"Horario: de 9 a 15","respuesta":"A las 9."}', '{"resultado":"si","motivo":"igual"}')
    const r = await examinarCerebro({ brain, preguntas, anterior: null, chat })
    expect(r.items[0].respuesta).toBe('A las 9.')
  })

  it('si dice «No consta», lo busca otra vez antes de darlo por perdido', async () => {
    const chat = contesta('{"dato":"","respuesta":"No consta."}', '{"dato":"de 9 a 15","respuesta":"A las 9."}', '{"resultado":"si","motivo":"igual"}')
    const r = await examinarCerebro({ brain, preguntas, anterior: null, chat })
    expect(r).toMatchObject({ nota: 100 })
    expect(r.items[0].respuesta).toBe('A las 9.')
  })
})

describe('el cerebro que se examina', () => {
  it('lo que la IA debe y no debe hacer va antes que el detalle técnico', () => {
    const brain = {
      ...emptyFacts(),
      resumen: '',
      identidad: { negocio: '', asistente: '', tono: '', horario: '', contacto: '' },
      huecos: [],
      flujos: [{ nombre: 'Cita', pasos: ['pide hora'], detalle: '', fuentes: [] }],
      normas_propuestas: [{ regla: 'Nunca decir que ha habido un error.' }],
    } as unknown as Brain
    const texto = cerebroParaExamen(brain)
    expect(texto.indexOf('Nunca decir que ha habido un error')).toBeGreaterThan(-1)
    expect(texto.indexOf('Nunca decir que ha habido un error')).toBeLessThan(texto.indexOf('## Flujos'))
  })
})

describe('teléfonos escritos de otras formas', () => {
  it.each(['91.123.45.67', '915 71 17 87', '91 571 17 87', '915-711-787'])('tacha %s', (t) => {
    expect(ocultarPersonales(`Llame al ${t} por la mañana`)).toBe('Llame al [teléfono] por la mañana')
  })
  it.each(['Hasta 95.862,67 euros', 'De 28.758,82 a 57.517,60', 'versión 9.10.11', 'el 2026-12-11 a las 11:02'])('no toca «%s»', (t) => {
    expect(ocultarPersonales(t)).toBe(t)
  })
})
