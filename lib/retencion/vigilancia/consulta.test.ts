import { describe, expect, it } from 'vitest'
import { orchestratorTools, subagentTools } from '@/lib/telegram-agent/tools'
import { getModule } from '@/lib/telegram-agent/modules'
import { orchestratorPrompt } from '@/lib/telegram-agent/agent'
import { caso, coincide, elegirRevision, filtrarCasos, lineaContexto } from './consulta'
import { sinDatosPersonales } from './privacidad'
import type { ConvReview, VigRun } from './types'

// Datos inventados
const conv = (veredicto: ConvReview['veredicto'], extra: Partial<ConvReview> = {}): ConvReview => ({
  fuente: 'whatsapp',
  conv_id: '+34600001001',
  at: '2026-12-07T09:00:00Z',
  veredicto,
  normas: [],
  gravedad: null,
  motivo: 'Álvaro Inventado (DNI 00000000T, a@ejemplo.test, +34 600 00 10 01) pidió cita.',
  nota: 4,
  resultado: null,
  mejora: null,
  evidencia: 'Soy Álvaro',
  verificacion: null,
  experiencia: null,
  contacto: { nombre: 'Álvaro Inventado', telefono: '+34600001001', dni: '00000000T', email: 'a@ejemplo.test' },
  ...extra,
})

const run = (day: string, trigger: VigRun['trigger'], status: VigRun['status'] = 'ok') => ({ id: `${day}-${trigger}-${status}`, day, trigger, status }) as VigRun

describe('consultas de la vigilancia por WhatsApp', () => {
  it('coge la última revisión de verdad; las pruebas solo si no hay otra', () => {
    const runs = [run('2026-12-08', 'manual', 'running'), run('2026-12-07', 'prueba'), run('2026-12-07', 'cron'), run('2026-12-06', 'cron')]
    expect(elegirRevision(runs)?.id).toBe('2026-12-07-cron-ok')
    expect(elegirRevision(runs, '2026-12-06')?.id).toBe('2026-12-06-cron-ok')
    expect(elegirRevision([run('2026-12-07', 'prueba')])?.trigger).toBe('prueba')
    expect(elegirRevision(runs, '2026-12-01')).toBeNull()
  })

  it('filtra por resultado: por defecto, los problemas', () => {
    const convs = [conv('bien'), conv('incumple'), conv('dudosa'), conv('error')]
    expect(filtrarCasos(convs, 'problemas').map((c) => c.veredicto)).toEqual(['incumple', 'dudosa'])
    expect(filtrarCasos(convs, 'dudosas')).toHaveLength(1)
    expect(filtrarCasos(convs, 'sin_revisar')).toHaveLength(1)
    expect(filtrarCasos(convs, 'todas')).toHaveLength(4)
  })

  it('encuentra a una persona por nombre, teléfono, DNI o correo', () => {
    const c = conv('bien')
    expect(['alvaro', 'inventado álvaro', '600001001', '00000000t', 'a@ejemplo'].map((q) => coincide(c, q))).toEqual([true, true, true, true, true])
    expect(coincide(c, 'Berta')).toBe(false)
    expect(coincide(c, '999999')).toBe(false)
  })

  it('un caso lleva nombre, DNI y la norma con su cita', () => {
    const x = caso(conv('incumple', { hallazgos: [{ codigo: 'N-1', regla: 'No prometer.', resultado: 'incumple', porque: 'Prometió.', cita: 'seguro' }] }))
    expect(x).toMatchObject({ nombre: 'Álvaro Inventado', dni: '00000000T', resultado: 'incumple' })
    expect(x.normas).toEqual([{ codigo: 'N-1', norma: 'No prometer.', resultado: 'incumple', por_que: 'Prometió.', cita: 'seguro' }])
  })

  it('la memoria del agente resume la última revisión', () => {
    const r = { ...run('2026-12-07', 'cron'), estado: 'naranja', razones: [], coverage: { total: 67, revisadas: 66, sin_leer: 1 }, metrics: { incumplen: 0, dudosas: 2 } } as unknown as VigRun
    expect(lineaContexto('Ejemplo', r)).toBe('- Ejemplo: lunes, 7 de diciembre, Mejorar cuando podáis. 66 de 67 contactos revisados, 0 incumplen, 2 dudosas, 1 sin revisar.')
  })

  it('los socios tienen las consultas y un subagente de vigilancia que no manda PDF', () => {
    const orq = orchestratorTools().map((t) => t.function.name)
    expect(orq).toEqual(expect.arrayContaining(['vigilancia_estado', 'vigilancia_casos', 'vigilancia_pdf']))
    const sub = subagentTools(getModule('vigilancia')!).map((t) => t.function.name)
    expect(sub).toEqual(expect.arrayContaining(['vigilancia_casos', 'mcp_usar']))
    expect(sub).not.toContain('vigilancia_pdf')
    const prompt = orchestratorPrompt({ chatId: 'wa:34600000000', userName: 'Socio' } as unknown as Parameters<typeof orchestratorPrompt>[0], [], [], '- Ejemplo: sin revisiones todavía.')
    expect(prompt).toContain('MEMORIA DE VIGILANCIA')
  })
})

describe('sin datos personales para quien no es administrador', () => {
  it('quita el contacto y limpia nombre, DNI, correo y teléfono de los textos', () => {
    const x = sinDatosPersonales(conv('dudosa', { hallazgos: [{ codigo: 'N-1', regla: 'r', resultado: 'duda', porque: 'Álvaro insistió', cita: 'mi DNI es 00000000T' }] }))
    expect(x.contacto).toBeNull()
    expect(x.conv_id).toBe('…1001')
    expect(JSON.stringify(x)).not.toMatch(/Álvaro|Inventado|00000000T|ejemplo\.test|600001001|600 00 10 01/)
    expect(x.hallazgos?.[0].cita).toBe('mi DNI es [DNI]')
  })
})
