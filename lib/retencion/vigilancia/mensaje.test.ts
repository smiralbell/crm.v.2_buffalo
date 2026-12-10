import { describe, expect, it } from 'vitest'
import { ponerNombres } from '@/lib/retencion/empresa'
import { aTelegram, avisoContradicciones, mensajeParte, normasQueMasFallan, pieParte, recortar } from './mensaje'
import type { ConvReview, VigRun } from './types'

const conv = (p: Partial<ConvReview> = {}): ConvReview => ({
  fuente: 'conversaciones',
  conv_id: Math.random().toString(),
  at: null,
  veredicto: 'incumple',
  normas: ['SISTEMA-001'],
  gravedad: 'alta',
  motivo: '',
  nota: 2,
  resultado: null,
  mejora: 'Que la primera respuesta incluya siempre la presentación como asistente de IA. Además, revisar otra cosa muy larga.',
  hallazgos: [{ codigo: 'SISTEMA-001', regla: 'El agente se presenta siempre como asistente virtual con IA.', resultado: 'incumple', porque: null, cita: 'Hola' }],
  ...p,
})

const run = (p: Record<string, unknown> = {}) =>
  ({
    id: 'r1',
    day: '2026-12-09',
    status: 'ok',
    estado: 'rojo',
    razones: ['2 incumplimientos graves'],
    coverage: { total: 90, revisadas: 90, verificable: true },
    metrics: {
      bien: 15,
      incumplen: 35,
      dudosas: 40,
      incidencias_nuevas: 0,
      tickets_urgentes: 0,
      experiencia: { analizadas: 90, participan: 88, pct_resueltas: 2, con_friccion: 54, friccion: { repite_lo_mismo: 30 }, al_equipo: 55 },
    },
    ...p,
  }) as unknown as VigRun

describe('el mensaje de WhatsApp de un cliente', () => {
  const texto = mensajeParte({ empresa: 'PREICO Jurídicos', day: '2026-12-09', run: run(), convs: [conv(), conv(), conv({ veredicto: 'dudosa' })] })

  it('empieza por la empresa y el día, y dice cómo fue en pocas cifras', () => {
    expect(texto.split('\n')[0]).toBe('🔴 *PREICO Jurídicos*')
    expect(texto).toContain('Miércoles 9 de diciembre')
    expect(texto).toContain('La IA atendió a 90 personas')
    expect(texto).toContain('✅ 15 bien')
    expect(texto).toContain('❌ 35 con algún fallo (2 graves)')
    expect(texto).toContain('🤔 40 que no tengo claras')
  })

  it('dice qué falla con palabras (no con el código) y qué cambiar, en una frase', () => {
    expect(texto).toContain('1. El agente se presenta siempre como asistente virtual con IA → 2 personas')
    expect(texto).not.toContain('SISTEMA-001')
    expect(texto).toContain('• Que la primera respuesta incluya siempre la presentación como asistente de IA')
    expect(texto).not.toContain('otra cosa muy larga')
  })

  it('cuenta cómo se fue la gente y cabe en una pantalla', () => {
    expect(texto).toContain('Consiguió lo que buscaba el 2 %')
    expect(texto).toContain('A 54 de 88 les costó')
    expect(texto).toContain('55 acabaron hablando con alguien del equipo')
    expect(texto.length).toBeLessThan(900)
  })

  it('sin fallos pero con dudas, dice dónde duda', () => {
    const duda = conv({ veredicto: 'dudosa', hallazgos: [{ codigo: 'N-2', regla: 'No promete plazos', resultado: 'duda', porque: null, cita: null }] })
    const t = mensajeParte({ empresa: 'Clínica', day: '2026-12-09', run: run({ estado: 'naranja', metrics: { bien: 8, incumplen: 0, dudosas: 1 }, coverage: { total: 9, revisadas: 9 } }), convs: [duda] })
    expect(t).toContain('*Donde más dudo*')
    expect(t).toContain('No promete plazos → 1 persona')
    expect(t).toContain('*Qué hacer*')
    expect(t).toContain('Mira las dudosas')
    expect(t).not.toContain('presentación como asistente')
  })

  it('si no se revisó o falló, lo dice claro y qué hacer', () => {
    expect(mensajeParte({ empresa: 'X', day: '2026-12-09', run: null, convs: [] })).toContain('Revisar ayer')
    expect(mensajeParte({ empresa: 'X', day: '2026-12-09', run: run({ status: 'error', error: 'MCP caído' }), convs: [] })).toContain('No pude revisarlo: MCP caído')
  })

  it('las órdenes al agente solo van a quien puede contestarle', () => {
    expect(pieParte({ empresa: 'PREICO Jurídicos', run: run(), puedePreguntar: true })).toContain('«fallos PREICO»')
    expect(pieParte({ empresa: 'PREICO Jurídicos', run: run(), puedePreguntar: true })).toContain('«informe PREICO»')
    expect(pieParte({ empresa: 'PREICO Jurídicos', run: run(), puedePreguntar: false })).toBe('')
  })

  it('en Telegram la negrita pasa a <b>', () => {
    expect(aTelegram('*Hola* <x>')).toBe('<b>Hola</b> &lt;x&gt;')
  })

  it('cuenta personas por norma, no avisos', () => {
    const doble = conv({ hallazgos: [...conv().hallazgos!, ...conv().hallazgos!] })
    expect(normasQueMasFallan([doble], 'incumple')[0].personas).toBe(1)
  })

  it('recorta por palabras enteras', () => {
    expect(recortar('uno dos tres cuatro', 12)).toBe('uno dos tres…')
  })
})

describe('el nombre de cada cliente', () => {
  it('es la empresa; sin empresa, el título del proyecto', () => {
    const r = ponerNombres([
      { proyecto_id: 'a', proyecto: 'Sistema Integral Omnicanal', empresa: 'PREICO Jurídicos' },
      { proyecto_id: 'b', proyecto: 'Agente de voz', empresa: '  ' },
    ])
    expect(r.map((x) => x.name)).toEqual(['PREICO Jurídicos', 'Agente de voz'])
  })

  it('dos proyectos de la misma empresa se distinguen', () => {
    const r = ponerNombres([
      { proyecto_id: 'a', proyecto: 'Voz', empresa: 'Elías' },
      { proyecto_id: 'b', proyecto: 'Chat', empresa: 'Elías' },
    ])
    expect(r.map((x) => x.name)).toEqual(['Elías (Voz)', 'Elías (Chat)'])
  })
})

describe('aviso de normas que se contradicen', () => {
  it('sin contradicciones no dice nada', () => {
    expect(avisoContradicciones([])).toBe('')
  })

  it('dice cuántas hay, en qué chocan y dónde decidirlo, sin repetir la misma frase', () => {
    const t = avisoContradicciones(['Usted contra tú.', 'Usted contra tú.', 'Dos precios.', 'Dos horarios.', 'Dos direcciones.'])
    expect(t).toContain('5 contradicciones en las normas por decidir')
    expect(t.match(/Usted contra tú/g)).toHaveLength(1)
    expect(t).toContain('…y 1 más')
    expect(t).toContain('Sistema → Configurar → Normas')
  })
})
