import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  query: vi.fn(),
  listNormas: vi.fn(),
  enrichNorma: vi.fn(),
  getVigRun: vi.fn(),
  listConvReviews: vi.fn(),
}))

vi.mock('@/lib/db', () => ({ query: m.query }))
vi.mock('@/lib/retencion/qa/store', () => ({ listNormas: m.listNormas, enrichNorma: m.enrichNorma }))
vi.mock('./store', () => ({ ensureVigTables: vi.fn(async () => undefined), getVigRun: m.getVigRun, listConvReviews: m.listConvReviews }))

import { aclararNorma, aclararTexto, aplicarCorrecciones, aprendidoTexto, marcarCorrecta, quitarFallos, recontar, type Correccion } from './correcciones'
import { reviewPrefix } from './review'
import { statsDesdeFilas } from './normas-stats'
import type { ConvReview, Hallazgo, VigRun } from './types'

const h = (codigo: string, resultado: Hallazgo['resultado'] = 'incumple', cita = 'Hola, ¿en qué puedo ayudarte hoy?'): Hallazgo => ({ codigo, regla: 'Se presenta como IA', resultado, porque: 'No se presentó', cita })

const conv = (p: Partial<ConvReview> = {}): ConvReview => ({
  fuente: 'conversaciones',
  conv_id: '34600111222',
  at: null,
  veredicto: 'incumple',
  normas: ['N-1'],
  gravedad: 'alta',
  motivo: 'No se presentó',
  nota: 2,
  resultado: null,
  mejora: 'Presentarse',
  hallazgos: [h('N-1')],
  ...p,
})

const correccion = (p: Partial<Correccion> = {}): Correccion => ({
  id: '1',
  fuente: 'conversaciones',
  conv_id: '34600111222',
  quitados: [h('N-1')],
  explicacion: 'Ya se había presentado el día anterior',
  autor: 'Sergi',
  created_at: '2026-12-10T10:00:00Z',
  ...p,
})

const run = (p: Record<string, unknown> = {}) =>
  ({
    id: '7',
    proyecto_id: 'p1',
    status: 'ok',
    estado: 'rojo',
    razones: ['1 incumplimiento grave'],
    coverage: { total: 2, revisadas: 2, verificable: true },
    metrics: { bien: 1, incumplen: 1, dudosas: 0, incidencias_nuevas: 0, tickets_urgentes: 0 },
    ...p,
  }) as unknown as VigRun

describe('quitar un fallo', () => {
  it('sin más fallos, la conversación pasa a correcta', () => {
    const { conv: c, quitados } = quitarFallos(conv(), null)
    expect(c).toMatchObject({ veredicto: 'bien', normas: [], gravedad: null, hallazgos: null, mejora: null })
    expect(quitados.map((x) => x.codigo)).toEqual(['N-1'])
  })

  it('si queda otro fallo, sigue incumpliendo con su gravedad', () => {
    const dos = conv({ normas: ['N-1', 'N-2'], hallazgos: [h('N-1'), h('N-2')] })
    const { conv: c } = quitarFallos(dos, ['n-1'], new Map([['n-2', 'media']]))
    expect(c).toMatchObject({ veredicto: 'incumple', normas: ['N-2'], gravedad: 'media' })
  })

  it('si solo queda una duda, pasa a dudosa', () => {
    const c = quitarFallos(conv({ normas: ['N-1', 'N-2'], hallazgos: [h('N-1'), h('N-2', 'duda')] }), ['N-1']).conv
    expect(c.veredicto).toBe('dudosa')
  })

  it('funciona con revisiones antiguas sin detalle por norma', () => {
    const { conv: c, quitados } = quitarFallos(conv({ hallazgos: null, evidencia: 'Hola' }), null)
    expect(c.veredicto).toBe('bien')
    expect(quitados[0]).toMatchObject({ codigo: 'N-1', cita: 'Hola' })
  })
})

describe('aprender', () => {
  it('el auditor recibe el caso y el porqué, solo de normas activas', () => {
    const texto = aprendidoTexto([correccion(), correccion({ id: '2', quitados: [h('VIEJA-9')] })], [{ code: 'N-1' }])
    expect(texto).toContain('N-1:')
    expect(texto).toContain('está BIEN porque: Ya se había presentado el día anterior')
    expect(texto).not.toContain('VIEJA-9')
    expect(reviewPrefix('X', 'cerebro', [], '', texto)).toContain('CORRECCIONES DE LA DIRECCIÓN')
    expect(reviewPrefix('X', 'cerebro', [])).not.toContain('CORRECCIONES')
  })

  it('la misma frase de la misma conversación ya no vuelve a contar', () => {
    const otraVez = aplicarCorrecciones(conv(), [correccion()])
    expect(otraVez.veredicto).toBe('bien')
    expect(otraVez.verificacion).toContain('Ya lo habías dado por bueno')
  })

  it('una frase distinta u otra persona sí cuentan', () => {
    expect(aplicarCorrecciones(conv({ hallazgos: [h('N-1', 'incumple', 'Te prometo que mañana lo tienes resuelto')] }), [correccion()]).veredicto).toBe('incumple')
    expect(aplicarCorrecciones(conv({ conv_id: '34999' }), [correccion()]).veredicto).toBe('incumple')
  })

  it('cuenta como falsa alarma en las estadísticas de la norma', () => {
    const s = statsDesdeFilas([{ veredicto: 'bien', verificacion: null, hallazgos: null, at: null, corregidas: ['N-1'] }])
    expect(s.porNorma['N-1']).toMatchObject({ avisos: 1, falsas_alarmas: 1, confirmados: 0 })
  })
})

describe('aclarar la norma', () => {
  it('añade la excepción sin pasarse del tamaño ni repetirla', () => {
    expect(aclararTexto(null, 'ya se había presentado.')).toBe('No es fallo si: ya se había presentado.')
    const largo = aclararTexto('a'.repeat(600), 'ya se había presentado')
    expect(largo.length).toBeLessThanOrEqual(600)
    expect(largo).toContain('ya se había presentado')
    expect(aclararTexto('Mirar el saludo. No es fallo si: ya se había presentado.', 'ya se había presentado')).toBe('Mirar el saludo. No es fallo si: ya se había presentado.')
  })

  it('escribe en la norma activa sin cambiar lo que exige', async () => {
    m.listNormas.mockResolvedValue([{ code: 'N-1', estado: 'activa', como_comprobar: 'Mirar el saludo.', regla: 'Se presenta' }])
    const r = await aclararNorma('p1', 'n-1', 'ya se había presentado antes')
    expect(r.como_comprobar).toContain('No es fallo si: ya se había presentado antes.')
    expect(m.enrichNorma).toHaveBeenCalledWith('p1', 'N-1', { como_comprobar: r.como_comprobar })
  })
})

describe('marcar como correcta', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.getVigRun.mockResolvedValue(run())
    m.listNormas.mockResolvedValue([{ code: 'N-1', estado: 'activa', gravedad: 'alta', regla: 'Se presenta como IA' }])
    m.listConvReviews.mockResolvedValueOnce([conv()]).mockResolvedValueOnce([conv({ veredicto: 'bien', gravedad: null }), conv({ conv_id: 'b', veredicto: 'bien', gravedad: null })])
    m.query.mockResolvedValue({ rows: [{ id: '5' }] })
  })

  it('las cifras del día se rehacen: de rojo a verde', async () => {
    const r = await marcarCorrecta({ proyectoId: 'p1', runId: '7', fuente: 'conversaciones', convId: '34600111222', explicacion: 'Ya se presentó', autor: 'Sergi' })
    expect(r.conv.veredicto).toBe('bien')
    expect(r.conv.correccion).toMatchObject({ id: '5', codigos: ['N-1'] })
    expect(r.run.estado).toBe('verde')
    expect(r.run.metrics).toMatchObject({ bien: 2, incumplen: 0 })
    expect(r.sugerencias).toEqual([{ codigo: 'N-1', regla: 'Se presenta como IA', aclaracion: 'Ya se presentó' }])
  })

  it('no deja tocar la revisión de otro cliente', async () => {
    m.getVigRun.mockResolvedValue(run({ proyecto_id: 'otro' }))
    await expect(marcarCorrecta({ proyectoId: 'p1', runId: '7', fuente: 'conversaciones', convId: '34600111222', autor: 'x' })).rejects.toThrow('Revisión no encontrada')
    expect(m.query).not.toHaveBeenCalled()
  })

  it('recontar deja las cifras como están las conversaciones', () => {
    expect(recontar(run(), [conv()])).toMatchObject({ estado: 'rojo', metrics: { incumplen: 1, bien: 0 } })
  })
})
