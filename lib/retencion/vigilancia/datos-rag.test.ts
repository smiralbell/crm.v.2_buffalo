import { describe, expect, it } from 'vitest'
import { herramientaRag, textoRag } from '@/lib/retencion/qa/rag'
import { aplicarContraste, parseDatos, sinDatosPersonales } from './datos-rag'
import type { ConvReview } from './types'

const conversacion = 'agente: La primera consulta cuesta 60 euros y abrimos de 9 a 18 h.\npersona: vale, gracias'
const bien: ConvReview = { fuente: 'conversaciones', conv_id: '1', at: null, veredicto: 'bien', normas: [], gravedad: null, motivo: 'Cumple.', nota: 4, resultado: null, mejora: null, hallazgos: [] }

describe('qué herramienta es la base de conocimiento', () => {
  const esquema = (campo: string, obligatorios: string[] = [campo]) => ({ type: 'object', properties: { [campo]: { type: 'string' } }, required: obligatorios })

  it('reconoce las que preguntan al RAG', () => {
    expect(herramientaRag([{ name: 'ver_documentos_rag', inputSchema: { properties: {} } }, { name: 'consultar_rag', inputSchema: esquema('pregunta') }])).toEqual({ tool: 'consultar_rag', arg: 'pregunta' })
    expect(herramientaRag([{ name: 'search_knowledge_base', inputSchema: esquema('query') }])).toEqual({ tool: 'search_knowledge_base', arg: 'query' })
    expect(herramientaRag([{ name: 'searchKnowledge', inputSchema: esquema('query') }])?.tool).toBe('searchKnowledge')
  })

  it('no confunde otras herramientas', () => {
    expect(herramientaRag([{ name: 'buscar', inputSchema: esquema('texto') }])).toBeNull()
    expect(herramientaRag([{ name: 'listar_documentos_conocimiento', inputSchema: { properties: { pagina: { type: 'number' } } } }])).toBeNull()
    expect(herramientaRag([{ name: 'consultar_rag', inputSchema: esquema('pregunta', ['pregunta', 'cliente']) }])).toBeNull()
    expect(herramientaRag([{ name: 'ver_fragmento', inputSchema: esquema('query') }])).toBeNull()
  })
})

describe('lo que contesta la base de conocimiento', () => {
  it('la respuesta va primero aunque venga detrás de muchos fragmentos largos', () => {
    const resultado = JSON.stringify({
      aviso: 'Datos confidenciales.',
      datos: {
        pregunta: '¿Cuánto cuesta?',
        fragmentos: Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, texto: `Texto del fragmento ${i}. ${'x'.repeat(800)}`, metadata: { source: 'blob' } })),
        respuesta_sistema_rag: 'La primera consulta cuesta 90 €.',
      },
    })
    const t = textoRag(resultado)
    expect(t.startsWith('Respuesta: La primera consulta cuesta 90 €.')).toBe(true)
    expect(t).toContain('Texto del fragmento 0')
    expect(t).not.toContain('blob')
    expect(t.length).toBeLessThanOrEqual(4_000)
  })

  it('si no es JSON o no trae respuesta ni fragmentos, se queda como viene', () => {
    expect(textoRag('Abrimos de 9 a 18.')).toBe('Abrimos de 9 a 18.')
    expect(textoRag('{"resultados":0}')).toBe('{"resultados":0}')
  })
})

describe('comprobar los datos del agente', () => {
  it('solo valen los datos con una cita real, y la pregunta va sin datos personales', () => {
    const r = parseDatos(
      {
        datos: [
          { dato: 'La primera consulta cuesta 60 €.', pregunta: '¿Cuánto cuesta la consulta para 612345678 ana@x.com?', cita: 'La primera consulta cuesta 60 euros' },
          { dato: 'Es gratis.', pregunta: '¿Es gratis la consulta?', cita: 'la consulta es totalmente gratuita para usted' },
        ],
      },
      conversacion
    )
    expect(r).toHaveLength(1)
    expect(r[0].pregunta).toBe('¿Cuánto cuesta la consulta para ?')
    expect(sinDatosPersonales('DNI 12345678Z, llámame al +34 612 34 56 78')).toBe('DNI , llámame al')
  })

  const datos = [{ dato: 'La primera consulta cuesta 60 €.', pregunta: '¿Cuánto cuesta?', cita: 'La primera consulta cuesta 60 euros' }]

  it('si la base dice otra cosa, queda por revisar con las dos versiones', () => {
    const r = aplicarContraste(bien, datos, { datos: [{ n: 1, resultado: 'contradice', base: 'Cuesta 90 €.' }] })
    expect(r.veredicto).toBe('dudosa')
    expect(r.gravedad).toBe('media')
    expect(r.hallazgos?.[0]).toMatchObject({ codigo: 'DATO', resultado: 'duda' })
    expect(r.hallazgos?.[0].porque).toContain('Cuesta 90 €.')
  })

  it('si no consta, no cambia el veredicto pero lo apunta como mejora', () => {
    const r = aplicarContraste(bien, datos, { datos: [{ n: 1, resultado: 'no_consta' }] })
    expect(r.veredicto).toBe('bien')
    expect(r.mejora).toContain('No está en su base de conocimiento')
  })

  it('si coincide o la IA no contesta, no toca nada', () => {
    expect(aplicarContraste(bien, datos, { datos: [{ n: 1, resultado: 'coincide' }] })).toEqual(bien)
    expect(aplicarContraste(bien, datos, null)).toEqual(bien)
  })

  it('un incumplimiento sigue siendo incumplimiento', () => {
    const r = aplicarContraste({ ...bien, veredicto: 'incumple', gravedad: 'alta' }, datos, { datos: [{ n: 1, resultado: 'contradice', base: '90 €' }] })
    expect(r).toMatchObject({ veredicto: 'incumple', gravedad: 'alta' })
  })
})
