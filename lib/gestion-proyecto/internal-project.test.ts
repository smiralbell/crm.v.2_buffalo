import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: string[] = []
let failInsert = false
const sqlOf = (parts: TemplateStringsArray, values: unknown[]) =>
  parts.reduce((out, p, i) => out + p + (i < values.length ? `<${String(values[i])}>` : ''), '')

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $executeRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      calls.push(sqlOf(parts, values))
      if (failInsert) throw new Error('sin conexión')
      return 1
    },
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      calls.push(sqlOf(parts, values))
      return [{ id: INTERNAL_PROJECT_ID, name: 'Buffalo AI', open_tasks: 3 }]
    },
  },
}))

import { INTERNAL_PROJECT_ID, isInternalProject } from './internal-project'

beforeEach(() => {
  calls.length = 0
  failInsert = false
  vi.resetModules()
})

describe('proyecto interno', () => {
  it('se reconoce por su id', () => {
    expect(isInternalProject(INTERNAL_PROJECT_ID)).toBe(true)
    expect(isInternalProject(INTERNAL_PROJECT_ID.toUpperCase())).toBe(true)
    expect(isInternalProject('3d6f0a0e-5a0c-4e0e-9d55-2f1f7a1f0c11')).toBe(false)
    expect(isInternalProject(null)).toBe(false)
  })

  it('su id es un uuid válido (la ficha de usuario lo valida con zod)', async () => {
    const { z } = await import('zod')
    expect(z.string().uuid().safeParse(INTERNAL_PROJECT_ID).success).toBe(true)
  })

  it('se crea una sola vez, sin lead ni importes', async () => {
    const { ensureInternalProject } = await import('./internal-project-db')
    await Promise.all([ensureInternalProject(), ensureInternalProject()])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('ON CONFLICT (id) DO NOTHING')
    expect(calls[0]).not.toMatch(/lead_id|setup_fee_eur|monthly_fee_eur/)
    // Tantos valores como columnas
    const [, cols, vals] = calls[0].match(/proyectos \(([\s\S]*?)\) VALUES \(([\s\S]*?)\)\s*ON CONFLICT/)!
    expect(vals.split(',').length).toBe(cols.split(',').length)
  })

  it('si falla, la lista sigue sin él y se reintenta después', async () => {
    const { getInternalProjectSummary } = await import('./internal-project-db')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    failInsert = true
    expect(await getInternalProjectSummary()).toBeNull()
    failInsert = false
    expect(await getInternalProjectSummary()).toMatchObject({ open_tasks: 3 })
    log.mockRestore()
  })
})
