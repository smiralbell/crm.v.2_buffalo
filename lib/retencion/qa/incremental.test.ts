import { describe, expect, it } from 'vitest'
import { changedBlocks, factsOrNull, fuenteAfectada, hashText, parseState, pruneFacts, repoRef } from './incremental'

const base = (o: Record<string, unknown> = {}) => factsOrNull({ entradas: [], agentes: [], herramientas: [], flujos: [], modelos: [], integraciones: [], modos: [], conocimiento: [], normas_propuestas: [], identidad: [], objetivos: [], ...o })!

describe('rastreo incremental', () => {
  it('distingue los bloques que cambiaron de los que siguen igual', () => {
    const prev = { 'MCP A · x': hashText('uno'), 'MCP A · y': hashText('dos'), 'MCP A · z': hashText('tres'), 'CRM · p': hashText('crm') }
    const r = changedBlocks(
      [
        { label: 'MCP A · x', text: 'uno' },
        { label: 'MCP A · y', text: 'dos cambiado' },
        { label: 'MCP A · nuevo', text: 'cuatro' },
      ],
      prev,
      'MCP '
    )
    expect(r.cambiados.map((b) => b.label)).toEqual(['MCP A · y', 'MCP A · nuevo'])
    expect(r.iguales).toBe(1)
    expect(r.quitados).toEqual(['MCP A · z'])
  })
  it('la primera vez todo cuenta como nuevo', () => {
    expect(changedBlocks([{ label: 'CRM', text: 'x' }], {}, 'CRM').cambiados).toHaveLength(1)
  })
  it('quita del conocimiento anterior solo lo que venía de archivos cambiados', () => {
    const facts = base({
      agentes: [
        { nombre: 'WhatsApp', detalle: '', fuentes: ['src/agents/whatsapp.ts'], rol: '', canal: '', modelo: '', herramientas: [] },
        { nombre: 'Voz', detalle: '', fuentes: ['src/agents/voz.ts', 'docs/voz.md'], rol: '', canal: '', modelo: '', herramientas: [] },
        { nombre: 'Sin fuente', detalle: '', fuentes: [], rol: '', canal: '', modelo: '', herramientas: [] },
      ],
      normas_propuestas: [{ regla: 'x', area: '', canal: '', gravedad: 'media', origen: 'src/agents/whatsapp.ts' }],
    })
    const r = pruneFacts(facts, ['src/agents/whatsapp.ts', 'src/agents/voz.ts'])
    expect(r.facts.agentes.map((a) => a.nombre)).toEqual(['Voz', 'Sin fuente'])
    expect(r.facts.agentes[0].fuentes).toEqual(['docs/voz.md'])
    expect(r.facts.normas_propuestas).toHaveLength(0)
    expect(r.quitados).toBe(2)
  })
  it('una fuente genérica como «src» no tira nada', () => {
    expect(fuenteAfectada('src', ['src/agents/whatsapp.ts'])).toBe(false)
    expect(fuenteAfectada('PREICO/src/agents/whatsapp.ts', ['src/agents/whatsapp.ts'])).toBe(true)
  })
  it('lee el estado guardado aunque falte o esté roto', () => {
    expect(parseState(null)).toEqual({ repo_ref: null, repo_sha: null, blocks: {} })
    expect(parseState({ repo_sha: 'abc', blocks: { a: 'h', b: 3 } })).toEqual({ repo_ref: null, repo_sha: 'abc', blocks: { a: 'h' } })
    expect(repoRef('org/repo', null)).toBe('org/repo#')
  })
})
