import type { MapNode, MapSpec } from './help-map-data'

/**
 * Colocación de los nodos del mapa radial (en unidades del lienzo; la pantalla
 * los escala). Dos modos:
 *  · Árbol (CRM): anillo 1 = módulos principales, anillo 2 = submódulos
 *    alineados con su módulo, anillo 3 = conexiones.
 *  · Uniforme (Agente): cada anillo reparte sus nodos a partes iguales.
 */

export type Placed = MapNode & { angle: number; r: number }
export type Sector = { key: string; ring: 1 | 2 | 3; a0: number; a1: number; soft: string; strong: string }
export type Layout = {
  placed: Placed[]
  sectors: Sector[]
  /** Radio de cada anillo (0 si no existe) */
  radius: Record<1 | 2 | 3, number>
  /** Separación (arco) entre tarjetas de cada anillo */
  slots: Record<1 | 2 | 3, number>
  /** Radio al que acaba el dibujo, con la tarjeta y su etiqueta */
  extent: number
}

/** Colores suaves para cada módulo principal y sus submódulos. */
export const MODULE_PALETTE: { soft: string; strong: string }[] = [
  { soft: '#ecfdf5', strong: '#047857' },
  { soft: '#eff6ff', strong: '#1d4ed8' },
  { soft: '#fdf2f8', strong: '#be185d' },
  { soft: '#fff7ed', strong: '#c2410c' },
  { soft: '#f5f3ff', strong: '#6d28d9' },
  { soft: '#f0f9ff', strong: '#0369a1' },
  { soft: '#fefce8', strong: '#a16207' },
  { soft: '#f0fdf4', strong: '#15803d' },
  { soft: '#fff1f2', strong: '#be123c' },
  { soft: '#f0fdfa', strong: '#0f766e' },
  { soft: '#faf5ff', strong: '#7e22ce' },
  { soft: '#f8fafc', strong: '#475569' },
]

const TAU = Math.PI * 2
const START = -Math.PI / 2
const R1_MIN = 215
const SLOT_UNIFORM = 112
const SLOT_SUB = 80
const SLOT_OUTER = 108
const MIN_SPAN = 2 // un módulo sin submódulos ocupa al menos 2 huecos
const MIN_PARENT_ARC = 130
const GAP_SUB = 150
const GAP_OUTER = 165
const MARGIN = 92

function uniformRing(spec: MapSpec, ring: 1 | 2 | 3, r: number, offsetHalf: boolean, sectors: Sector[], placed: Placed[]) {
  const ordered = spec.groups.flatMap((g) => spec.nodes.filter((n) => n.ring === ring && n.group === g.id))
  if (!ordered.length) return
  const step = TAU / ordered.length
  const start = START + (offsetHalf ? step / 2 : 0)
  let i = 0
  for (const g of spec.groups) {
    const items = ordered.filter((n) => n.group === g.id)
    if (!items.length) continue
    sectors.push({ key: `${ring}-${g.id}`, ring, a0: start + (i - 0.5) * step, a1: start + (i + items.length - 0.5) * step, soft: g.soft, strong: g.strong })
    for (const n of items) {
      placed.push({ ...n, angle: start + i * step, r })
      i++
    }
  }
}

export function computeLayout(spec: MapSpec): Layout {
  const placed: Placed[] = []
  const sectors: Sector[] = []
  const radius: Layout['radius'] = { 1: 0, 2: 0, 3: 0 }
  const slots: Layout['slots'] = { 1: 0, 2: 0, 3: 0 }
  const count = (ring: 1 | 2 | 3) => spec.nodes.filter((n) => n.ring === ring).length
  const tree = spec.nodes.some((n) => n.ring === 2 && n.parent)

  if (tree) {
    const parents = spec.nodes.filter((n) => n.ring === 1)
    const kids = (id: string) => spec.nodes.filter((n) => n.ring === 2 && n.parent === id)
    const totalSlots = parents.reduce((a, p) => a + Math.max(MIN_SPAN, kids(p.id).length), 0)
    const step = TAU / totalSlots
    radius[1] = Math.max(R1_MIN, MIN_PARENT_ARC / (MIN_SPAN * step))
    radius[2] = Math.max(radius[1] + GAP_SUB, (totalSlots * SLOT_SUB) / TAU)
    slots[1] = MIN_SPAN * step * radius[1]
    slots[2] = step * radius[2]
    let cursor = 0
    parents.forEach((p, idx) => {
      const children = kids(p.id)
      const span = Math.max(MIN_SPAN, children.length)
      const a0 = START + cursor * step
      const a1 = a0 + span * step
      const color = MODULE_PALETTE[idx % MODULE_PALETTE.length]
      const offset = (span - children.length) / 2
      sectors.push({ key: `1-${p.id}`, ring: 1, a0, a1, ...color })
      sectors.push({ key: `2-${p.id}`, ring: 2, a0, a1, ...color })
      placed.push({ ...p, angle: (a0 + a1) / 2, r: radius[1] - (idx % 2 ? 56 : 0) })
      children.forEach((c, j) => placed.push({ ...c, angle: a0 + (offset + j + 0.5) * step, r: radius[2] }))
      cursor += span
    })
    const n3 = count(3)
    if (n3) {
      radius[3] = Math.max(radius[2] + GAP_OUTER, (n3 * SLOT_OUTER) / TAU)
      slots[3] = (TAU * radius[3]) / n3
      uniformRing(spec, 3, radius[3], true, sectors, placed)
    }
  } else {
    const n1 = count(1)
    const n2 = count(2)
    radius[1] = Math.max(R1_MIN, (n1 * SLOT_UNIFORM) / TAU)
    slots[1] = n1 ? (TAU * radius[1]) / n1 : 0
    uniformRing(spec, 1, radius[1], false, sectors, placed)
    if (n2) {
      radius[2] = Math.max(radius[1] + 200, (n2 * SLOT_OUTER) / TAU)
      slots[2] = (TAU * radius[2]) / n2
      uniformRing(spec, 2, radius[2], true, sectors, placed)
    }
  }

  const outer = radius[3] || radius[2] || radius[1]
  return { placed, sectors, radius, slots, extent: outer + MARGIN }
}
