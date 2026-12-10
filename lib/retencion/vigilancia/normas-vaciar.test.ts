import { beforeEach, describe, expect, it, vi } from 'vitest'

type Llamada = { sql: string; params: unknown[] }
const llamadas: Llamada[] = []
let respuestas: [RegExp, unknown[]][] = []

vi.mock('@/lib/db', () => ({
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    llamadas.push({ sql, params })
    const r = respuestas.find(([re]) => re.test(sql))
    return { rows: r ? r[1] : [], rowCount: r ? r[1].length : 0 }
  }),
}))
vi.mock('@/lib/retencion/qa/store', () => ({ ensureQaTables: vi.fn(async () => undefined) }))
vi.mock('./normas-store', () => ({ ensureNormasTables: vi.fn(async () => undefined) }))
const cerrar = vi.fn(async () => ['9'])
const reabrir = vi.fn(async (_p: string, _ids: string[]) => undefined)
vi.mock('@/lib/retencion/qa/norma-avisos', () => ({ cerrarAvisosAbiertos: () => cerrar(), reabrirAvisos: (p: string, ids: string[]) => reabrir(p, ids) }))

import { VaciarError, deshacerVaciado, vaciarNormas } from './normas-vaciar'

const punto = (id: string, decision: string) => ({ id, decision, regla: 'El agente…' })

const datos = {
  normas: [
    { id: '1', estado: 'activa' },
    { id: '2', estado: 'retirada' },
  ],
  propuestas: [{ id: '5', estado: 'pendiente', origen_ref: 'abc' }],
  referencias: [{ texto: 'Los errores llegan por correo', fuentes: [], unif_id: null, created_at: '2026-12-01T10:00:00Z' }],
  filtro: { id: '3', items: [punto('a', 'pendiente'), punto('b', 'norma')] },
  fuentes: ['7'],
  avisos: ['9'],
}

const hecho = (re: RegExp) => llamadas.filter((l) => re.test(l.sql))

beforeEach(() => {
  llamadas.length = 0
  respuestas = []
  cerrar.mockClear()
  reabrir.mockClear()
})

describe('vaciar todas las normas', () => {
  it('apunta cómo estaba todo antes de tocar nada y no borra las normas', async () => {
    respuestas = [
      [/INSERT INTO retencion_norma_vaciados/, [{ id: '1', autor: 'Sara', created_at: new Date('2026-12-10T10:00:00Z'), datos }]],
      [/SELECT id::text, estado FROM retencion_qa_rules/, datos.normas],
      [/FROM retencion_qa_inbox/, datos.propuestas],
      [/FROM retencion_norma_refs/, datos.referencias],
      [/FROM retencion_norma_unif WHERE proyecto_id = \$1 ORDER BY/, [datos.filtro]],
      [/FROM retencion_norma_fuentes/, [{ id: '7' }]],
      [/FROM retencion_qa_norma_avisos/, [{ id: '9' }]],
    ]
    const r = await vaciarNormas('p', 'Sara')
    expect(r).toMatchObject({ normas: 1, referencias: 1, propuestas: 2, autor: 'Sara' })
    const i = llamadas.findIndex((l) => /INSERT INTO retencion_norma_vaciados/.test(l.sql))
    const primerCambio = llamadas.findIndex((l) => /^\s*(UPDATE|DELETE)/.test(l.sql))
    expect(i).toBeLessThan(primerCambio)
    expect(JSON.parse(llamadas[i].params[1] as string)).toMatchObject({ normas: datos.normas, avisos: ['9'], fuentes: ['7'] })
    expect(hecho(/DELETE FROM retencion_qa_rules/)).toHaveLength(0)
    expect(hecho(/UPDATE retencion_qa_rules SET estado = 'vaciada'/)).toHaveLength(1)
    // Los puntos del filtro por decidir quedan descartados; lo ya decidido no cambia
    const items = JSON.parse(hecho(/UPDATE retencion_norma_unif SET items/)[0].params[2] as string)
    expect(items.map((x: { decision: string }) => x.decision)).toEqual(['descartada', 'norma'])
    expect(cerrar).toHaveBeenCalled()
  })

  it('si no hay nada, lo dice y no apunta nada', async () => {
    await expect(vaciarNormas('p', 'Sara')).rejects.toThrow('No hay nada que vaciar.')
    expect(hecho(/INSERT INTO retencion_norma_vaciados/)).toHaveLength(0)
  })

  it('no vacía mientras el filtro está trabajando', async () => {
    respuestas = [[/status = 'running'/, [{}]]]
    await expect(vaciarNormas('p', 'Sara')).rejects.toThrow(VaciarError)
  })

  it('deshacer devuelve cada norma a su estado y recupera referencias, filtro y avisos', async () => {
    respuestas = [[/UPDATE retencion_norma_vaciados SET deshecho_at = NOW\(\)/, [{ datos }]]]
    await deshacerVaciado('p', '1')
    expect(hecho(/UPDATE retencion_qa_rules SET estado = \$3/).map((l) => [l.params[1], l.params[2]])).toEqual([
      [['1'], 'activa'],
      [['2'], 'retirada'],
    ])
    expect(hecho(/INSERT INTO retencion_norma_refs/)).toHaveLength(1)
    expect(JSON.parse(hecho(/UPDATE retencion_norma_unif SET items/)[0].params[2] as string)[0].decision).toBe('pendiente')
    expect(reabrir).toHaveBeenCalledWith('p', ['9'])
  })

  it('no se puede deshacer dos veces', async () => {
    await expect(deshacerVaciado('p', '1')).rejects.toThrow('ya estaba deshecho')
  })
})
