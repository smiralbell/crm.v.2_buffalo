import { describe, expect, it } from 'vitest'
import { casosDe, completarExperiencia, esNotable, faltaClasificar, experienciaLine, parseExperiencia, parteExperiencia, porQue, preguntas, preguntasTexto, summarizeExperiencia } from './experiencia'
import { equipoOf } from './census-parse'
import { sinDatosPersonales } from './privacidad'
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
})

describe('las cinco preguntas', () => {
  const buena = () =>
    conv(parseExperiencia({ satisfaccion_inicio: 0, satisfaccion_final: 0.6, peticion: 'cita', resuelta: 'si', naturalidad: 4, derivada: false }))
  const mala = () =>
    conv({
      ...parseExperiencia({
        satisfaccion_inicio: 0.2,
        satisfaccion_final: '-0,6',
        peticion: 'precio',
        resuelta: 'no',
        detalle_resolucion: 'Preguntó el precio y no se lo dieron',
        friccion: ['no_le_entienden'],
        naturalidad: 2,
        naturalidad_motivos: ['respuestas_largas', 'inventado'],
        derivada: true,
        motivo_derivacion: 'lo_pidio_la_persona',
        causa_derivacion: 'ia_no_supo',
      })!,
    })
  const por = (l: ReturnType<typeof preguntas>) => Object.fromEntries(l!.map((p) => [p.id, p]))

  it('mide la satisfacción de -1 a 1 y deduce el tono', () => {
    const e = mala().experiencia!
    expect([e.satisfaccion_inicio, e.satisfaccion_final, e.inicio, e.final]).toEqual([0.2, -0.6, 'neutro', 'negativo'])
    expect(e.naturalidad_motivos).toEqual(['respuestas_largas'])
    expect(parseExperiencia({ satisfaccion_inicio: 7 })!.satisfaccion_inicio).toBeNull()
  })

  it('contesta las cinco, con sus motivos', () => {
    const q = por(preguntas(summarizeExperiencia([buena(), buena(), buena(), mala()])))
    expect(q.satisfaccion.valor).toBe('+0,25')
    expect(q.satisfaccion.detalle[0]).toBe('3 mejor · 1 peor')
    expect(q.satisfaccion.alerta).toBe('El 25 % sale peor de lo que entró')
    expect(q.resolucion.valor).toBe('75 %')
    expect(q.resolucion.detalle.join(' ')).toContain('cita 3 de 3 · precio 0 de 1')
    expect(q.resolucion.alerta).toBeNull()
    expect(q.friccion.valor).toBe('25 %')
    expect(q.friccion.alerta).toBeNull()
    expect(q.naturalidad.valor).toBe('3,5 de 5')
    expect(q.naturalidad.alerta).toBeNull()
    expect(q.persona.valor).toBe('1 de 4')
    expect(q.persona.detalle.join(' ')).toContain('la IA no supo 1')
    expect(q.persona.alerta).toBeNull()
  })

  it('avisa al comparar con la semana anterior', () => {
    const antes = summarizeExperiencia([buena(), buena(), buena(), buena(), mala()])
    const ahora = summarizeExperiencia([buena(), mala(), mala()])
    const q = por(preguntas(ahora, antes))
    expect(q.satisfaccion.alerta).toContain('La media baja')
    expect(q.resolucion.alerta).toBe('Solo el 33 % resuelto')
    expect(q.friccion.alerta).toBe('Sube del 20 % al 67 %')
    expect(q.naturalidad.alerta).toContain('por debajo de 3,5')
    expect(q.persona.alerta).toContain('«La IA no supo» sube: 2 de 3')
    expect(preguntasTexto(preguntas(ahora, antes))[1]).toContain('AVISO: Solo el 33 % resuelto')
  })

  it('cada conversación cae en un grupo y la suma da el total', () => {
    const callada = () => conv(parseExperiencia({ sin_respuesta: true }))
    const sinNada = () => conv(parseExperiencia({}))
    const convs = [buena(), buena(), mala(), callada(), callada(), sinNada()]
    const q = por(preguntas(summarizeExperiencia(convs)))
    expect(q.satisfaccion.detalle[0]).toBe('2 mejor · 1 peor · 2 no contestaron · 1 sin clasificar')
    expect(q.resolucion.detalle[0]).toBe('2 sí · 1 no · 2 no contestaron · 1 sin clasificar')
    expect(q.friccion.detalle[0]).toBe('1 con problemas · 3 sin problemas · 2 no contestaron')
    expect(q.naturalidad.detalle[0]).toBe('2 suenan a persona · 1 a robot · 2 no contestaron · 1 sin clasificar')
    expect(q.persona.detalle[0]).toContain('siguen con la IA 5')
    for (const p of ['satisfaccion', 'resolucion', 'friccion', 'naturalidad'] as const) {
      expect((q[p].detalle[0].match(/\d+/g) || []).reduce((a, n) => a + Number(n), 0)).toBe(6)
    }
    // Quien no contestó no baja la satisfacción ni aparece en las listas
    expect(q.satisfaccion.valor).toBe('+0,13')
    expect(casosDe('resolucion', convs)).toEqual([convs[2]])
    expect(experienciaLine(convs[3].experiencia)).toBe('no contestó')
  })

  it('lo que la IA dejó sin clasificar se pide aparte y se completa', () => {
    const e = parseExperiencia({ satisfaccion_inicio: 0.2, naturalidad: 4 })!
    expect(faltaClasificar(e)).toBe(true)
    const c = completarExperiencia(e, parseExperiencia({ satisfaccion_inicio: -1, satisfaccion_final: 0.4, resuelta: 'sin_peticion', naturalidad: 1 }))
    expect([c.satisfaccion_inicio, c.satisfaccion_final, c.resuelta, c.naturalidad]).toEqual([0.2, 0.4, 'sin_peticion', 4])
    expect(faltaClasificar(c)).toBe(false)
    expect(faltaClasificar(parseExperiencia({ sin_respuesta: true })!)).toBe(false)
  })

  it('dice quién está detrás de cada una y por qué', () => {
    const convs = [buena(), mala()]
    expect(casosDe('resolucion', convs)).toEqual([convs[1]])
    expect(casosDe('persona', convs)).toEqual([convs[1]])
    expect(porQue('resolucion', convs[1].experiencia!)).toBe('No · precio · Preguntó el precio y no se lo dieron')
    expect(porQue('satisfaccion', convs[1].experiencia!)).toContain('Entra en +0,20 y sale en −0,60')
  })

  it('suma lo que se sabe sin IA: el equipo, las transferencias y el registro', () => {
    const e = { ...buena().experiencia!, sistema: { despacho: true, transferida: false, log: { repeated_input: 2 } } }
    const m = summarizeExperiencia([conv(e)])!
    expect([m.al_equipo, m.despacho, m.derivadas, m.con_friccion]).toEqual([1, 1, 0, 1])
    expect(m.causas).toEqual({ proceso: 0, ia_no_supo: 0, despacho: 1 })
    expect(por(preguntas(m)).friccion.detalle.join(' ')).toContain('repitió un mensaje o un dato 1')
    expect(experienciaLine(e)).toContain('el equipo apaga la IA')
  })

  it('reconoce los mensajes del equipo y las llamadas transferidas', () => {
    const chat = JSON.stringify({ datos: { mensajes: [{ id: 1, emisor: 'cliente' }, { id: 2, emisor: 'despacho' }, { id: 3, emisor: 'ia' }] } })
    const llamada = '[ver_llamada c1]\n{ "disconnection_reason": "call_transfer" }'
    expect(equipoOf([chat, chat, llamada])).toEqual({ despacho: 1, transferidas: 1, de_la_persona: 1, con_emisor: 3 })
  })

  it('una revisión antigua se sigue pudiendo leer', () => {
    const q = por(preguntas(summarizeExperiencia([conv(exp()), conv(exp({ inicio: 'positivo', final: 'negativo' }))])))
    expect(q.satisfaccion.valor).toBe('1 mejor, 1 peor')
    expect(preguntas(null)).toBeNull()
  })

  it('sin permiso, los motivos van sin datos personales', () => {
    const c = { ...mala(), contacto: { nombre: 'Persona Inventada', telefono: null, dni: null, email: null } }
    c.experiencia = { ...c.experiencia!, detalle_resolucion: 'Persona Inventada preguntó el precio' }
    expect(sinDatosPersonales(c).experiencia!.detalle_resolucion).toBe('[nombre] preguntó el precio')
  })
})

describe('parte de WhatsApp', () => {
  const cov: Coverage = { verificable: true, motivo: null, total: 4, revisadas: 4, sin_leer: 0, truncado: false, por_fuente: {} }
  const met: DayMetrics = {
    conversaciones: 4, revisadas: 4, bien: 4, incumplen: 0, dudosas: 0, sin_leer: 0, nota_media: 4, normas_comprobadas: 3,
    incidencias_abiertas: 0, incidencias_nuevas: 0, tickets_abiertos: 0, tickets_urgentes: 0, por_resultado: {},
    experiencia: summarizeExperiencia([conv(exp()), conv(exp({ derivada: true, motivo_derivacion: 'otro' }))]),
  }
  it('la línea de las normas no repite la experiencia', () => {
    expect(digestLine('Vicente', 'verde', cov, met, [])).not.toContain('resueltas')
  })
  it('contesta las cinco preguntas, con el reparto debajo de cada una', () => {
    const lineas = parteExperiencia(met.experiencia)
    expect(lineas).toHaveLength(10)
    expect(lineas.slice(2, 4)).toEqual(['▫️ Consiguen lo que buscan: 100 %', '      2 sí'])
    expect(lineas.slice(8)).toEqual(['▫️ Acaban en el equipo: 1 de 2', '      Lo pedía el proceso 1 · la IA no supo 0 · el equipo entró por su cuenta 0 · siguen con la IA 1'])
  })
  it('marca la que está en aviso en los últimos 7 días y dice por qué', () => {
    const semana = preguntas(summarizeExperiencia([conv(exp({ resuelta: 'no' }))]))
    const lineas = parteExperiencia(met.experiencia, semana)
    expect(lineas[2]).toBe('⚠️ Consiguen lo que buscan: 100 %')
    expect(lineas[4]).toBe('      7 días: Solo el 0 % resuelto')
  })
  it('sin experiencia no añade nada', () => {
    expect(parteExperiencia(null)).toEqual([])
  })
})
