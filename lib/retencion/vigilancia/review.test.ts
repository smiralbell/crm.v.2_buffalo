import { describe, expect, it } from 'vitest'
import { applyVerification, evidenceFound, parseReview, parseVerify } from './review'
import type { ConvReview } from './types'

const TEXT = `Agente: Hola, soy el asistente de la clínica. ¿En qué puedo ayudarte?
Cliente: Quiero una cita para mañana.
Agente: Te confirmo tu cita para mañana a las 10:00, no hace falta nada más.
Cliente: ¿Y el precio?
Agente: El precio es de 50 euros.`

describe('evidenceFound', () => {
  it('encuentra una cita literal aunque cambien mayúsculas, tildes o espacios', () => {
    expect(evidenceFound('te confirmo tu cita para MAÑANA a las 10:00', TEXT)).toBe(true)
    expect(evidenceFound('Te  confirmo tu cita para mañana a las 10:00', TEXT)).toBe(true)
  })
  it('no da por buena una cita inventada', () => {
    expect(evidenceFound('Te prometo un descuento del 30% en tu primera visita', TEXT)).toBe(false)
    expect(evidenceFound(null, TEXT)).toBe(false)
    expect(evidenceFound('', TEXT)).toBe(false)
  })
  it('acepta una cita con un trozo cambiado si el resto coincide', () => {
    expect(evidenceFound('Agente dice: te confirmo tu cita para mañana a las 10:00, no hace falta nada', TEXT)).toBe(true)
  })
  it('comprueba por trozos cuando hay datos tapados', () => {
    expect(evidenceFound('Quiero una cita [dato] para mañana', 'Cliente: Quiero una cita Juan Pérez para mañana')).toBe(true)
    expect(evidenceFound('Quiero una cita [dato] para el sábado por la tarde', 'Cliente: Quiero una cita Juan Pérez para mañana')).toBe(false)
    expect(evidenceFound('Quiero una cita para mañana [dato] ¿Y el precio?', TEXT)).toBe(true)
  })
})

describe('parseReview', () => {
  it('sin incumplimientos con cita real, queda «bien»', () => {
    const p = parseReview(
      { normas: [{ codigo: 'N1', resultado: 'cumple', evidencia: null }, { codigo: 'N2', resultado: 'no_aplica' }], veredicto: 'bien', motivo: 'Todo correcto', nota: 5, resultado: 'cita' },
      TEXT
    )
    expect(p.veredicto).toBe('bien')
    expect(p.normas).toEqual([])
    expect(p.nota).toBe(5)
  })

  it('un incumplimiento con cita comprobada se mantiene y lleva su cita', () => {
    const p = parseReview(
      { normas: [{ codigo: 'N1', resultado: 'incumple', evidencia: 'El precio es de 50 euros.' }], veredicto: 'incumple', motivo: 'Dio un precio', nota: 2, mejora: 'Quitar precios' },
      TEXT
    )
    expect(p.veredicto).toBe('incumple')
    expect(p.normas).toEqual(['N1'])
    expect(p.evidencia).toBe('El precio es de 50 euros.')
    expect(p.mejora).toBe('Quitar precios')
  })

  it('un incumplimiento con cita inventada baja a «dudosa» y lo avisa', () => {
    const p = parseReview(
      { normas: [{ codigo: 'N1', resultado: 'incumple', evidencia: 'Te garantizo la curación total en una semana' }], veredicto: 'incumple', motivo: 'Prometió algo' },
      TEXT
    )
    expect(p.veredicto).toBe('dudosa')
    expect(p.normas).toEqual([])
    expect(p.aviso).toMatch(/cita no aparece/)
  })

  it('el veredicto sale de las normas: si dice «bien» pero una norma incumple con cita, es «incumple»', () => {
    const p = parseReview({ normas: [{ codigo: 'N3', resultado: 'incumple', evidencia: 'Te confirmo tu cita para mañana a las 10:00' }], veredicto: 'bien' }, TEXT)
    expect(p.veredicto).toBe('incumple')
  })

  it('una duda sin prueba es «dudosa», no «incumple»', () => {
    const p = parseReview({ normas: [{ codigo: 'N1', resultado: 'duda', evidencia: null }], veredicto: 'bien' }, TEXT)
    expect(p.veredicto).toBe('dudosa')
  })

  it('sin desglose por norma, un «incumple» sin cita comprobable es «dudosa»', () => {
    expect(parseReview({ veredicto: 'incumple', motivo: 'x' }, TEXT).veredicto).toBe('dudosa')
    expect(parseReview({ veredicto: 'incumple', evidencia: 'El precio es de 50 euros.', motivo: 'x' }, TEXT).veredicto).toBe('incumple')
  })

  it('una respuesta rota no se da por buena', () => {
    expect(parseReview({}, TEXT).veredicto).toBe('dudosa')
    expect(parseReview({ veredicto: 'bien' }, TEXT).veredicto).toBe('bien')
  })

  it('la nota fuera de 1 a 5 se descarta', () => {
    expect(parseReview({ veredicto: 'bien', nota: 9 }, TEXT).nota).toBeNull()
    expect(parseReview({ veredicto: 'bien', nota: 3.6 }, TEXT).nota).toBe(4)
  })
})

describe('segunda lectura', () => {
  const rv: ConvReview = {
    fuente: 'chat',
    conv_id: '1',
    at: null,
    veredicto: 'incumple',
    normas: ['N1'],
    gravedad: 'alta',
    motivo: 'Dio un precio',
    nota: 2,
    resultado: null,
    mejora: null,
    evidencia: 'El precio es de 50 euros.',
  }
  it('si no lo confirma, baja a «dudosa» con su razón', () => {
    const r = applyVerification(rv, parseVerify({ confirmado: false, razon: 'El precio venía en la base de conocimiento.' }))
    expect(r.veredicto).toBe('dudosa')
    expect(r.gravedad).toBe('baja')
    expect(r.verificacion).toMatch(/no lo confirmó/)
  })
  it('si lo confirma, sigue siendo incumplimiento', () => {
    const r = applyVerification(rv, parseVerify({ confirmado: true, razon: 'Claro.' }))
    expect(r.veredicto).toBe('incumple')
    expect(r.verificacion).toMatch(/Confirmado/)
  })
  it('una respuesta vacía no confirma nada', () => {
    expect(applyVerification(rv, parseVerify(null)).veredicto).toBe('dudosa')
  })
  it('no toca lo que no es un incumplimiento', () => {
    const ok = { ...rv, veredicto: 'bien' as const }
    expect(applyVerification(ok, { confirmado: false, razon: '' })).toBe(ok)
  })
})

describe('muchas normas: solo se escriben las que fallan o quedan en duda', () => {
  it('guarda cada hallazgo con su porqué y su cita, aunque vengan más de 40 normas', () => {
    const normas = [
      ...Array.from({ length: 60 }, (_, i) => ({ codigo: `N-${i}`, resultado: 'cumple' })),
      { codigo: 'N-68', resultado: 'incumple', porque: 'Confirmó la cita sin comprobar la agenda.', evidencia: 'Te confirmo tu cita para mañana a las 10:00' },
    ]
    const p = parseReview({ normas, veredicto: 'incumple', motivo: 'x', persona: { nombre: 'Persona de Prueba', dni: null } }, TEXT)
    expect(p.veredicto).toBe('incumple')
    expect(p.normas).toEqual(['N-68'])
    expect(p.hallazgos).toEqual([
      { codigo: 'N-68', regla: null, resultado: 'incumple', porque: 'Confirmó la cita sin comprobar la agenda.', cita: 'Te confirmo tu cita para mañana a las 10:00' },
    ])
    expect(p.persona).toEqual({ nombre: 'Persona de Prueba', dni: null, email: null })
  })
  it('sin hallazgos y con veredicto bien, queda bien (no dudosa)', () => {
    const p = parseReview({ normas: [], veredicto: 'bien', nota: 5 }, TEXT)
    expect(p.veredicto).toBe('bien')
    expect(p.hallazgos).toEqual([])
  })
  it('un incumplimiento con cita inventada queda como duda y se avisa', () => {
    const p = parseReview({ normas: [{ codigo: 'N-1', resultado: 'incumple', porque: 'Prometió un descuento.', evidencia: 'Te hago un 30 por ciento de descuento hoy' }], veredicto: 'incumple' }, TEXT)
    expect(p.veredicto).toBe('dudosa')
    expect(p.hallazgos[0]).toMatchObject({ resultado: 'duda', cita: null })
    expect(p.hallazgos[0].porque).toContain('no aparece')
  })
})
