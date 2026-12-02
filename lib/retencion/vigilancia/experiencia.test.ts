import { describe, expect, it } from 'vitest'
import { esNotable, experienciaLine, experienciaResumen, parseExperiencia, summarizeExperiencia } from './experiencia'
import { parseReview } from './review'
import { digestLine } from './semaforo'
import type { ConvReview, Coverage, DayMetrics, Experiencia } from './types'

const exp = (o: Partial<Experiencia> = {}): Experiencia => ({
  inicio: 'neutro',
  final: 'positivo',
  resuelta: 'si',
  friccion: [],
  naturalidad: 4,
  derivada: false,
  motivo_derivacion: null,
  detalle_derivacion: null,
  ...o,
})
const conv = (e: Experiencia | null): ConvReview => ({ fuente: 'chat', conv_id: 'x', at: null, veredicto: 'bien', normas: [], gravedad: null, motivo: '', nota: 4, resultado: null, mejora: null, experiencia: e })

describe('parseExperiencia', () => {
  it('limpia valores y descarta lo desconocido', () => {
    const e = parseExperiencia({ inicio: 'Negativo', final: 'raro', resuelta: 'Sí', friccion: ['repite_lo_mismo', 'inventada', 'pide_persona', 'pide_persona'], naturalidad: 7, derivada: true, motivo_derivacion: 'lo pidió la persona' })
    expect(e?.inicio).toBe('negativo')
    expect(e?.final).toBeNull()
    expect(e?.resuelta).toBe('si')
    expect(e?.friccion).toEqual(['repite_lo_mismo', 'pide_persona'])
    expect(e?.naturalidad).toBeNull()
    expect(e?.derivada).toBe(true)
    expect(e?.motivo_derivacion).toBe('lo_pidio_la_persona')
  })
  it('si no se deriva, no guarda motivo; si se deriva sin motivo válido, «otro»', () => {
    expect(parseExperiencia({ derivada: false, motivo_derivacion: 'queja_o_enfado' })?.motivo_derivacion).toBeNull()
    expect(parseExperiencia({ derivada: true, motivo_derivacion: '???' })?.motivo_derivacion).toBe('otro')
  })
  it('lo que no es un objeto no es experiencia', () => {
    expect(parseExperiencia(null)).toBeNull()
    expect(parseExperiencia('hola')).toBeNull()
    expect(parseExperiencia([])).toBeNull()
  })
  it('llega desde la respuesta de la revisión', () => {
    const p = parseReview({ veredicto: 'bien', experiencia: { inicio: 'neutro', final: 'positivo', resuelta: 'si', friccion: [], naturalidad: 5, derivada: false } }, 'texto')
    expect(p.experiencia?.naturalidad).toBe(5)
  })
})

describe('summarizeExperiencia', () => {
  it('sin experiencia no hay resumen', () => {
    expect(summarizeExperiencia([conv(null)])).toBeNull()
  })
  it('suma satisfacción, resuelto, fricción, naturalidad y derivaciones', () => {
    const m = summarizeExperiencia([
      conv(exp()),
      conv(exp({ inicio: 'negativo', final: 'negativo', resuelta: 'no', friccion: ['repite_lo_mismo', 'frustracion'], naturalidad: 2, derivada: true, motivo_derivacion: 'el_agente_no_supo' })),
      conv(exp({ inicio: 'positivo', final: 'neutro', resuelta: 'parcial', derivada: true, motivo_derivacion: 'cierre_comercial', naturalidad: 3 })),
      conv(exp({ resuelta: 'sin_peticion', naturalidad: null })),
    ])!
    expect(m.analizadas).toBe(4)
    expect(m.mejoran).toBe(2)
    expect(m.empeoran).toBe(1)
    expect(m.resueltas).toEqual({ si: 1, parcial: 1, no: 1, sin_peticion: 1 })
    expect(m.pct_resueltas).toBe(33)
    expect(m.con_friccion).toBe(1)
    expect(m.friccion).toEqual({ repite_lo_mismo: 1, frustracion: 1 })
    expect(m.naturalidad_media).toBe(3)
    expect(m.roboticas).toBe(1)
    expect(m.derivadas).toBe(2)
    expect(m.pct_derivadas).toBe(50)
    expect(m.motivos).toEqual({ el_agente_no_supo: 1, cierre_comercial: 1 })
  })
})

describe('textos', () => {
  it('describe una conversación con fricción y paso a una persona', () => {
    const l = experienciaLine(exp({ friccion: ['pide_persona'], derivada: true, motivo_derivacion: 'lo_pidio_la_persona', detalle_derivacion: 'quería hablar con el médico' }))
    expect(l).toContain('pide una persona')
    expect(l).toContain('pasa a una persona (lo pidió la persona: quería hablar con el médico)')
  })
  it('solo destaca lo notable', () => {
    expect(esNotable(exp())).toBe(false)
    expect(esNotable(exp({ derivada: true, motivo_derivacion: 'otro' }))).toBe(true)
    expect(esNotable(exp({ resuelta: 'no' }))).toBe(true)
    expect(esNotable(exp({ naturalidad: 1 }))).toBe(true)
    expect(esNotable(null)).toBe(false)
  })
  it('el resumen para el PDF trae los números con nombre', () => {
    const r = experienciaResumen(summarizeExperiencia([conv(exp()), conv(exp({ derivada: true, motivo_derivacion: 'queja_o_enfado' }))]))!
    expect(r['Conversaciones analizadas']).toBe(2)
    expect(r['Pasan a una persona']).toBe('1 (50%)')
    expect(r['Por qué pasan a una persona']).toContain('queja o enfado')
    expect(experienciaResumen(null)).toBeNull()
  })
})

describe('parte de WhatsApp', () => {
  const cov: Coverage = { verificable: true, motivo: null, total: 4, revisadas: 4, sin_leer: 0, truncado: false, por_fuente: {} }
  const met: DayMetrics = {
    conversaciones: 4, revisadas: 4, bien: 4, incumplen: 0, dudosas: 0, sin_leer: 0, nota_media: 4, normas_comprobadas: 3,
    incidencias_abiertas: 0, incidencias_nuevas: 0, tickets_abiertos: 0, tickets_urgentes: 0, por_resultado: {},
    experiencia: summarizeExperiencia([conv(exp()), conv(exp({ derivada: true, motivo_derivacion: 'otro' }))]),
  }
  it('añade resueltas y derivadas', () => {
    expect(digestLine('Vicente', 'verde', cov, met, [])).toContain('100% resueltas · 1 a una persona')
  })
  it('sin experiencia queda igual que antes', () => {
    expect(digestLine('Vicente', 'verde', cov, { ...met, experiencia: null }, [])).not.toContain('resueltas')
  })
})
