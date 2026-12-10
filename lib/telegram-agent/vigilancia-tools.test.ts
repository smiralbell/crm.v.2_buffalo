import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  findVigProject: vi.fn(),
  pdfForProject: vi.fn(),
  statusLines: vi.fn(),
  getPrograma: vi.fn(),
  savePrograma: vi.fn(),
  listVigRuns: vi.fn(),
  listConvReviews: vi.fn(),
  marcarCorrecta: vi.fn(),
  deshacerCorreccion: vi.fn(),
  aclararNorma: vi.fn(),
}))

vi.mock('@/lib/retencion/vigilancia/delivery', () => ({ findVigProject: m.findVigProject, pdfForProject: m.pdfForProject, statusLines: m.statusLines }))
vi.mock('@/lib/retencion/vigilancia/store', () => ({ getPrograma: m.getPrograma, savePrograma: m.savePrograma, listVigRuns: m.listVigRuns, listConvReviews: m.listConvReviews }))
vi.mock('@/lib/retencion/vigilancia/correcciones', () => ({ marcarCorrecta: m.marcarCorrecta, deshacerCorreccion: m.deshacerCorreccion, aclararNorma: m.aclararNorma }))
vi.mock('@/lib/retencion/vigilancia/weekly', () => ({ experienciaSemana: vi.fn() }))
vi.mock('@/lib/retencion/vigilancia/consulta', () => ({
  consultarCasos: vi.fn(),
  FILTROS: ['problemas'],
  resumenRevision: (r: { day: string }) => ({ dia: r.day }),
  elegirRevision: (runs: unknown[]) => runs[0] || null,
  coincide: (c: { contacto: { nombre: string; telefono: string } }, q: string) => c.contacto.telefono.includes(q) || c.contacto.nombre.toLowerCase().includes(q.toLowerCase()),
}))

import { DEFAULT_PROGRAMA, normalizaPrograma } from '@/lib/retencion/vigilancia/programa'
import { runVigilanciaTool, VIGILANCIA_TOOLS } from './vigilancia-tools'

const A = { proyecto_id: 'a', name: 'Vicente' }
const B = { proyecto_id: 'b', name: 'Clínica Sol' }
const pdf = (name: string) => ({ buffer: Buffer.from('x'), filename: `${name}.pdf`, caption: name })

beforeEach(() => {
  vi.clearAllMocks()
  m.findVigProject.mockImplementation(async (q: string) => [A, B].filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase())))
  m.pdfForProject.mockImplementation(async (id: string) => pdf(id === 'a' ? 'vicente' : 'clinica'))
  m.getPrograma.mockResolvedValue(DEFAULT_PROGRAMA)
  m.savePrograma.mockImplementation(async (patch: object) => normalizaPrograma({ ...DEFAULT_PROGRAMA, ...patch }))
})

describe('«informe» desde WhatsApp', () => {
  it('sin decir el cliente manda el de todos, sin preguntar cuál', async () => {
    const docs: { filename: string }[] = []
    const r = (await runVigilanciaTool('vigilancia_pdf', {}, docs as never)) as { ok: boolean; adjuntos: string[] }
    expect(r.ok).toBe(true)
    expect(r.adjuntos).toEqual(['vicente.pdf', 'clinica.pdf'])
    expect(docs.map((d) => d.filename)).toEqual(['vicente.pdf', 'clinica.pdf'])
  })

  it('con un cliente manda solo el suyo y con un día concreto lo pasa', async () => {
    const docs: unknown[] = []
    await runVigilanciaTool('vigilancia_pdf', { cliente: 'vicente', dia: '2026-12-07' }, docs as never)
    expect(docs).toHaveLength(1)
    expect(m.pdfForProject).toHaveBeenCalledWith('a', 'dia', '2026-12-07')
  })

  it('el informe de la semana no lleva día', async () => {
    await runVigilanciaTool('vigilancia_pdf', { tipo: 'semana', dia: '2026-12-07' }, [] as never)
    expect(m.pdfForProject).toHaveBeenCalledWith('a', 'semana', null)
  })

  it('si a un cliente le falta el informe, manda los demás y lo dice', async () => {
    m.pdfForProject.mockImplementation(async (id: string) => (id === 'a' ? { error: 'Todavía no hay ninguna revisión terminada de este cliente.' } : pdf('clinica')))
    const docs: unknown[] = []
    const r = (await runVigilanciaTool('vigilancia_pdf', {}, docs as never)) as { ok: boolean; sin_informe: string[] }
    expect(r.ok).toBe(true)
    expect(docs).toHaveLength(1)
    expect(r.sin_informe[0]).toContain('Vicente')
  })

  it('si no hay ninguno, da el motivo en vez de fallar', async () => {
    m.pdfForProject.mockResolvedValue({ error: 'No se pudo generar el PDF.' })
    const r = (await runVigilanciaTool('vigilancia_pdf', {}, [] as never)) as { ok: boolean; error: string }
    expect(r.ok).toBe(false)
    expect(r.error).toContain('No se pudo generar')
  })

  it('con un nombre que encaja con varios, pregunta cuál', async () => {
    m.findVigProject.mockResolvedValue([A, B])
    const r = (await runVigilanciaTool('vigilancia_pdf', { cliente: 'c' }, [] as never)) as { ok: boolean; opciones: string[] }
    expect(r.ok).toBe(false)
    expect(r.opciones).toEqual(['Vicente', 'Clínica Sol'])
  })

  it('si la herramienta se cae por un cliente, no tumba a los demás', async () => {
    m.pdfForProject.mockImplementation(async (id: string) => {
      if (id === 'a') throw new Error('boom')
      return pdf('clinica')
    })
    const docs: unknown[] = []
    const r = (await runVigilanciaTool('vigilancia_pdf', {}, docs as never)) as { ok: boolean; sin_informe: string[] }
    expect(r.ok).toBe(true)
    expect(docs).toHaveLength(1)
    expect(r.sin_informe[0]).toContain('boom')
  })
})

describe('cambiar el horario del parte desde WhatsApp', () => {
  it('lo tiene el agente de los socios', () => {
    expect(VIGILANCIA_TOOLS.map((t) => t.function.name)).toContain('vigilancia_programa')
  })

  it('«ver» cuenta cuándo sale y no cambia nada', async () => {
    const r = (await runVigilanciaTool('vigilancia_programa', { accion: 'ver' }, [])) as { programacion: string }
    expect(r.programacion).toBe('Cada día a las 08:30')
    expect(m.savePrograma).not.toHaveBeenCalled()
  })

  it('«cambiar» guarda solo lo pedido', async () => {
    const r = (await runVigilanciaTool('vigilancia_programa', { accion: 'cambiar', modo: 'dias', dias: [1, 2, 3, 4, 5], hora: '9:00' }, [])) as { programacion: string }
    expect(m.savePrograma).toHaveBeenCalledWith({ parte_modo: 'dias', parte_dias: [1, 2, 3, 4, 5], parte_hora: '9:00' })
    expect(r.programacion).toBe('De lunes a viernes a las 09:00')
  })

  it('«cada N días» empieza a contar hoy', async () => {
    await runVigilanciaTool('vigilancia_programa', { accion: 'cambiar', modo: 'cada_n', cada: 3 }, [])
    const patch = m.savePrograma.mock.calls[0][0]
    expect(patch).toMatchObject({ parte_modo: 'cada_n', parte_cada: 3 })
    expect(patch.parte_ancla).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('sin decir qué cambiar, no toca nada', async () => {
    const r = (await runVigilanciaTool('vigilancia_programa', { accion: 'cambiar' }, [])) as { ok: boolean }
    expect(r.ok).toBe(false)
    expect(m.savePrograma).not.toHaveBeenCalled()
  })
})

describe('«eso estaba bien» desde WhatsApp', () => {
  const caso = (nombre: string, telefono: string) => ({ fuente: 'conversaciones', conv_id: telefono, veredicto: 'incumple', contacto: { nombre, telefono }, correccion: null })
  const run = { id: '7', day: '2026-12-09', status: 'ok' }

  beforeEach(() => {
    m.listVigRuns.mockResolvedValue([run])
    m.listConvReviews.mockResolvedValue([caso('Ana López', '34600000001'), caso('Ana Pérez', '34600000002'), caso('Luis', '34600000003')])
    m.marcarCorrecta.mockResolvedValue({ run, sugerencias: [{ codigo: 'N-1', regla: 'Se presenta', aclaracion: 'ya se presentó' }] })
  })

  it('marca a quien dice el socio, con su motivo, y propone aclarar la norma', async () => {
    const r = (await runVigilanciaTool('vigilancia_corregir', { cliente: 'vicente', personas: ['34600000003'], motivo: 'ya se presentó' }, [], { autor: 'Sergi' })) as Record<string, unknown>
    expect(m.marcarCorrecta).toHaveBeenCalledWith(expect.objectContaining({ proyectoId: 'a', runId: '7', convId: '34600000003', explicacion: 'ya se presentó', autor: 'Sergi' }))
    expect(r.marcadas_como_correctas).toEqual(['Luis'])
    expect(r.normas_para_aclarar).toHaveLength(1)
  })

  it('si el nombre vale para dos personas, no toca nada y pregunta cuál', async () => {
    const r = (await runVigilanciaTool('vigilancia_corregir', { cliente: 'vicente', personas: ['ana'] }, [])) as { ok: boolean; ambiguas: { opciones: string[] }[] }
    expect(r.ok).toBe(false)
    expect(r.ambiguas[0].opciones).toHaveLength(2)
    expect(m.marcarCorrecta).not.toHaveBeenCalled()
  })

  it('un aviso programado (sin un socio delante) no puede corregir ni tocar normas', async () => {
    for (const nombre of ['vigilancia_corregir', 'vigilancia_aclarar_norma']) {
      const r = (await runVigilanciaTool(nombre, { cliente: 'vicente', personas: ['Luis'], norma: 'N-1', aclaracion: 'x' }, [], { programado: true })) as { ok: boolean }
      expect(r.ok).toBe(false)
    }
    expect(m.marcarCorrecta).not.toHaveBeenCalled()
    expect(m.aclararNorma).not.toHaveBeenCalled()
  })
})
