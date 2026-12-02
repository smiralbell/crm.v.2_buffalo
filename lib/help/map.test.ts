import { describe, expect, it } from 'vitest'
import { CRM_MAP, agentMap } from '@/components/help/help-map-data'
import { computeLayout } from '@/components/help/radial-layout'

describe('mapa radial', () => {
  it('el CRM tiene tres anillos y todos los nodos colocados', () => {
    const l = computeLayout(CRM_MAP)
    expect(l.placed).toHaveLength(CRM_MAP.nodes.length)
    expect(l.radius[1]).toBeGreaterThan(0)
    expect(l.radius[2]).toBeGreaterThan(l.radius[1])
    expect(l.radius[3]).toBeGreaterThan(l.radius[2])
  })

  it('cada submódulo apunta a un módulo principal y los ids no se repiten', () => {
    const ids = new Set(CRM_MAP.nodes.map((n) => n.id))
    expect(ids.size).toBe(CRM_MAP.nodes.length)
    const mains = new Set(CRM_MAP.nodes.filter((n) => n.ring === 1).map((n) => n.id))
    for (const n of CRM_MAP.nodes.filter((x) => x.ring === 2)) expect(mains.has(n.parent || '')).toBe(true)
  })

  it('los enlaces apuntan a nodos que existen', () => {
    for (const spec of [CRM_MAP, agentMap(null)]) {
      const ids = new Set(spec.nodes.map((n) => n.id))
      for (const n of spec.nodes) for (const id of n.links || []) expect([n.id, id, ids.has(id)]).toEqual([n.id, id, true])
    }
  })

  it('el agente con MCP de clientes coloca un nodo por cliente', () => {
    const spec = agentMap([
      { id: 1, nombre: 'Voz', proyecto: 'Cliente A', herramientas: 3 },
      { id: 2, nombre: 'Chat', proyecto: 'Cliente B', herramientas: 5 },
    ])
    const l = computeLayout(spec)
    expect(l.placed).toHaveLength(spec.nodes.length)
    expect(spec.nodes.filter((n) => n.id.startsWith('mcp-'))).toHaveLength(2)
  })
})
