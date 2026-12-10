import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post, Slot } from './types'

const db = vi.hoisted(() => ({ slots: new Map<string, unknown>(), n: 0 }))

vi.mock('./store', () => ({
  list: async () => Array.from(db.slots.values()).map((s) => ({ ...(s as object) })),
  put: async (_col: string, doc: { id: string }) => void db.slots.set(doc.id, { ...doc }),
  remove: async (_col: string, id: string) => void db.slots.delete(id),
  newId: (prefix: string) => prefix + ++db.n,
}))

import { moveToDate } from './schedule'

const NOW = new Date('2026-12-10T12:00:00Z')
const post = () => ({ id: 'post-1' }) as Post
const seed = (...slots: Partial<Slot>[]) => slots.forEach((s) => db.slots.set(s.id!, { week: '', kind: 'normal', ...s }))
const all = () => Array.from(db.slots.values()) as Slot[]

beforeEach(() => {
  db.slots.clear()
  db.n = 0
})

describe('moveToDate', () => {
  it('lleva el artículo a la hora de Madrid elegida y fija la fecha', async () => {
    seed({ id: 'a', at: '2026-11-20T09:00:00.000Z', postId: 'post-1' })
    const p = post()
    await moveToDate(p, '2027-01-05', '09:30', NOW)
    expect(p.scheduledAt).toBe('2027-01-05T08:30:00.000Z') // invierno: Madrid = UTC+1
    expect(all()).toEqual([expect.objectContaining({ id: 'a', at: p.scheduledAt, postId: 'post-1', locked: true, week: '2027-W01' })])
  })

  it('respeta el horario de verano y las horas de madrugada', async () => {
    const p = post()
    await moveToDate(p, '2027-07-01', '00:15', NOW)
    expect(p.scheduledAt).toBe('2027-06-30T22:15:00.000Z')
  })

  it('ocupa el hueco libre de ese día y borra el hueco pasado que deja', async () => {
    seed({ id: 'viejo', at: '2026-11-20T09:00:00.000Z', postId: 'post-1' }, { id: 'libre', at: '2026-12-17T15:00:00.000Z' })
    await moveToDate(post(), '2026-12-17', '11:00', NOW)
    expect(all()).toEqual([expect.objectContaining({ id: 'libre', at: '2026-12-17T10:00:00.000Z', postId: 'post-1' })])
  })

  it('deja libre (sin borrarlo) el hueco futuro que tenía', async () => {
    seed({ id: 'futuro', at: '2026-12-15T09:00:00.000Z', postId: 'post-1' }, { id: 'libre', at: '2026-12-17T15:00:00.000Z' })
    await moveToDate(post(), '2026-12-17', '11:00', NOW)
    expect(all().find((s) => s.id === 'futuro')?.postId).toBeUndefined()
  })

  it('no quita el sitio a otro artículo del mismo día', async () => {
    seed({ id: 'otro', at: '2026-12-17T09:00:00.000Z', postId: 'post-2' })
    await moveToDate(post(), '2026-12-17', '11:00', NOW)
    expect(all().find((s) => s.id === 'otro')?.postId).toBe('post-2')
    expect(all().filter((s) => s.postId === 'post-1')).toHaveLength(1)
  })

  it('rechaza fechas pasadas o mal escritas sin tocar el calendario', async () => {
    seed({ id: 'a', at: '2026-11-20T09:00:00.000Z', postId: 'post-1' })
    for (const [date, time] of [['2026-12-01', '10:00'], ['2026-02-31', '10:00'], ['2027-01-05', '25:00'], ['', '']]) {
      await expect(moveToDate(post(), date, time, NOW)).rejects.toThrow()
    }
    expect(all()[0].at).toBe('2026-11-20T09:00:00.000Z')
  })
})
