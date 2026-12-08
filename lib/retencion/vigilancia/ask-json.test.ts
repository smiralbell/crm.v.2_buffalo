import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ answers: [] as { text: string; finish: string }[], asked: [] as { maxTokens?: number }[] }))

vi.mock('@/lib/db', () => ({ query: async () => ({ rows: [] }) }))
vi.mock('@/lib/retencion/qa/llm', () => ({
  qaModel: () => 'modelo',
  qaChat: async (_m: unknown, opts: { maxTokens?: number }) => {
    state.asked.push(opts)
    const a = state.answers.shift()!
    return { ...a, usage: { tokens_in: 10, tokens_out: 5, cost_usd: 0.001 } }
  },
}))

import { askJson } from './runner'

describe('askJson: respuestas cortadas', () => {
  it('si llega cortada, repite con el doble de margen y cuenta el coste de las dos', async () => {
    state.asked = []
    state.answers = [
      { text: '{"normas":[{"codigo":"N-1","resul', finish: 'length' },
      { text: '```json\n{"veredicto":"bien"}\n```', finish: 'stop' },
    ]
    let llamadas = 0
    const j = await askJson('k', [], { model: 'm', maxTokens: 8000 }, () => llamadas++)
    expect(j).toEqual({ veredicto: 'bien' })
    expect(state.asked.map((o) => o.maxTokens)).toEqual([8000, 16000])
    expect(llamadas).toBe(2)
  })
  it('si falla dos veces, dice por qué', async () => {
    state.answers = [
      { text: '{"a', finish: 'length' },
      { text: '{"a', finish: 'length' },
    ]
    await expect(askJson('k', [], { model: 'm', maxTokens: 100 }, () => {})).rejects.toThrow('se cortó')
  })
})
