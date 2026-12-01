import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Bot, X } from 'lucide-react'
import type { HelpStatus } from '@/lib/help/status'
import type { MapGroup, MapLogo, MapNode, MapSpec } from './help-map-data'

/**
 * Grafo radial de la Ayuda: un círculo en el centro con el logo y, alrededor,
 * cada pieza como una tarjeta tipo icono de app. Anillo 1 cerca del centro,
 * anillo 2 por fuera; cada grupo ocupa un sector con su color suave.
 */

type Props = {
  spec: MapSpec
  status: Record<string, HelpStatus> | null
  selected: string | null
  onSelect: (id: string | null) => void
}

type Placed = MapNode & { angle: number; r: number }
type Sector = { group: MapGroup; ring: 1 | 2; a0: number; a1: number }

/** Radios en unidades del lienzo (después se escalan al tamaño de la pantalla). */
const R1_MIN = 215
const SLOT1 = 112 // separación mínima entre tarjetas del anillo interior
const GAP = 200 // distancia mínima entre los dos anillos
const SLOT2 = 108 // separación mínima entre tarjetas del anillo exterior

function layout(spec: MapSpec): { placed: Placed[]; sectors: Sector[]; r1: number; r2: number; slots: Record<1 | 2, number> } {
  const placed: Placed[] = []
  const sectors: Sector[] = []
  const ring2Count = spec.nodes.filter((n) => n.ring === 2).length
  const ring1Count = spec.nodes.filter((n) => n.ring === 1).length
  const r1 = Math.max(R1_MIN, (ring1Count * SLOT1) / (2 * Math.PI))
  const r2 = Math.max(r1 + GAP, (ring2Count * SLOT2) / (2 * Math.PI))
  const slots = { 1: (2 * Math.PI * r1) / Math.max(1, ring1Count), 2: (2 * Math.PI * r2) / Math.max(1, ring2Count) }
  for (const ring of [1, 2] as const) {
    const ordered = spec.groups.flatMap((g) => spec.nodes.filter((n) => n.ring === ring && n.group === g.id))
    const total = ordered.length
    if (!total) continue
    const step = (Math.PI * 2) / total
    // El anillo exterior empieza a medio paso para no alinear sus rayos con el interior.
    const start = -Math.PI / 2 + (ring === 2 ? step / 2 : 0)
    let i = 0
    for (const g of spec.groups) {
      const items = ordered.filter((n) => n.group === g.id)
      if (!items.length) continue
      sectors.push({ group: g, ring, a0: start + (i - 0.5) * step, a1: start + (i + items.length - 0.5) * step })
      for (const n of items) {
        placed.push({ ...n, angle: start + i * step, r: ring === 1 ? r1 : r2 })
        i++
      }
    }
  }
  return { placed, sectors, r1, r2, slots }
}

function annulus(cx: number, cy: number, rIn: number, rOut: number, a0: number, a1: number): string {
  const full = a1 - a0 >= Math.PI * 2 - 1e-6
  if (full) {
    // Dos medias coronas para el anillo completo.
    const m = a0 + Math.PI
    return `${annulus(cx, cy, rIn, rOut, a0, m)} ${annulus(cx, cy, rIn, rOut, m, a0 + Math.PI * 2 - 1e-4)}`
  }
  const p = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M ${p(rOut, a0)} A ${rOut} ${rOut} 0 ${large} 1 ${p(rOut, a1)} L ${p(rIn, a1)} A ${rIn} ${rIn} 0 ${large} 0 ${p(rIn, a0)} Z`
}

export function LogoTile({ logo, size, rounded = 0.28 }: { logo: MapLogo; size: number; rounded?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center bg-white shadow-[0_1px_2px_rgba(16,24,40,0.06),0_4px_14px_rgba(16,24,40,0.08)] ring-1 ring-black/[0.04]"
      style={{ width: size, height: size, borderRadius: size * rounded }}
    >
      {'icon' in logo ? (
        <logo.icon style={{ width: size * 0.48, height: size * 0.48, color: logo.color }} strokeWidth={2.2} />
      ) : (
        <span style={{ color: logo.color, fontSize: size * (logo.text.length > 1 ? 0.36 : 0.5), fontWeight: 800, letterSpacing: '-0.02em' }}>
          {logo.text}
        </span>
      )}
    </span>
  )
}

export const STATUS_DOT: Record<HelpStatus['estado'], string> = { ok: '#10b981', aviso: '#f59e0b', off: '#d1d5db' }

export function StatusBadge({ s }: { s: HelpStatus | undefined | null }) {
  if (!s) return <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">Sin comprobar</span>
  const map = {
    ok: 'bg-emerald-50 text-emerald-700',
    aviso: 'bg-amber-50 text-amber-700',
    off: 'bg-gray-100 text-gray-500',
  } as const
  const text = { ok: 'Conectado', aviso: 'Revisar', off: 'Sin configurar' }[s.estado]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${map[s.estado]}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOT[s.estado] }} />
      {text}
    </span>
  )
}

function CenterLogo({ kind, size }: { kind: MapSpec['center']['kind']; size: number }) {
  if (kind === 'crm') {
    return (
      <span
        className="flex items-center justify-center rounded-full bg-white shadow-[0_8px_30px_rgba(5,150,105,0.18)] ring-[6px] ring-emerald-50"
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/buffalo-mark.png" alt="Buffalo" style={{ width: size * 0.62, height: size * 0.62 }} />
      </span>
    )
  }
  return (
    <span
      className="relative flex items-center justify-center rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 shadow-[0_8px_30px_rgba(5,150,105,0.28)] ring-[6px] ring-emerald-50"
      style={{ width: size, height: size }}
    >
      <Bot className="text-white" style={{ width: size * 0.46, height: size * 0.46 }} strokeWidth={1.8} />
      <span
        className="absolute -bottom-1 -right-1 flex items-center justify-center rounded-full bg-white shadow ring-2 ring-white"
        style={{ width: size * 0.34, height: size * 0.34 }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/buffalo-mark.png" alt="" style={{ width: size * 0.24, height: size * 0.24 }} />
      </span>
    </span>
  )
}

export default function RadialMap({ spec, status, selected, onSelect }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState<string | null>(null)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { placed, sectors, r1, r2, slots } = useMemo(() => layout(spec), [spec])
  const byId = useMemo(() => new Map(placed.map((n) => [n.id, n])), [placed])

  const extent = r2 + 92 // radio del anillo exterior + tarjeta + etiqueta
  const k = box.w && box.h ? Math.min(box.w, box.h) / 2 / extent : 0
  const cx = box.w / 2
  const cy = box.h / 2
  const compact = k < 0.62
  const tile = Math.round(Math.max(30, Math.min(58, 64 * k)))
  const centerSize = Math.round(Math.max(64, Math.min(128, 140 * k)))

  const focus = hover || selected
  const focusNode = focus ? byId.get(focus) : undefined
  const related = new Set<string>(focusNode ? [focusNode.id, ...(focusNode.links || [])] : [])
  // Los enlaces van en las dos direcciones.
  if (focusNode) for (const n of placed) if (n.links?.includes(focusNode.id)) related.add(n.id)

  const pos = (n: Placed) => ({ x: cx + Math.cos(n.angle) * n.r * k, y: cy + Math.sin(n.angle) * n.r * k })
  const orbit = (r1 + 70) * k

  return (
    <div ref={boxRef} className="relative h-full w-full select-none" onClick={() => onSelect(null)}>
      {k > 0 && (
        <>
          <svg className="pointer-events-none absolute inset-0" width={box.w} height={box.h} aria-hidden>
            {sectors.map((s) => {
              const r = s.ring === 1 ? r1 : r2
              const inner = (r - 52) * k
              const outer = (r + 60) * k
              return (
                <path
                  key={`${s.ring}-${s.group.id}`}
                  d={annulus(cx, cy, inner, outer, s.a0 + 0.012, s.a1 - 0.012)}
                  fill={s.group.soft}
                  stroke={s.group.strong}
                  strokeOpacity={0.08}
                />
              )
            })}
            <circle cx={cx} cy={cy} r={orbit} fill="none" stroke="#e5e7eb" strokeDasharray="3 5" />
            {/* Rayos: anillo 1 desde el centro; anillo 2 desde la órbita */}
            {placed.map((n) => {
              const p = pos(n)
              const from = n.ring === 1 ? 0 : orbit
              const lit = !focusNode || related.has(n.id)
              return (
                <line
                  key={`ray-${n.id}`}
                  x1={cx + Math.cos(n.angle) * from}
                  y1={cy + Math.sin(n.angle) * from}
                  x2={p.x}
                  y2={p.y}
                  stroke={lit && focusNode ? '#9ca3af' : '#d9dce1'}
                  strokeWidth={1}
                  opacity={lit ? 1 : 0.35}
                />
              )
            })}
            {/* Relaciones del nodo enfocado */}
            {focusNode &&
              Array.from(related)
                .filter((id) => id !== focusNode.id && byId.has(id))
                .map((id) => {
                  const a = pos(focusNode)
                  const b = pos(byId.get(id)!)
                  const qx = cx + ((a.x + b.x) / 2 - cx) * 0.35
                  const qy = cy + ((a.y + b.y) / 2 - cy) * 0.35
                  return (
                    <path
                      key={`rel-${id}`}
                      d={`M ${a.x} ${a.y} Q ${qx} ${qy} ${b.x} ${b.y}`}
                      fill="none"
                      stroke="#059669"
                      strokeWidth={1.6}
                      strokeDasharray="5 4"
                      opacity={0.85}
                    />
                  )
                })}
          </svg>

          <div
            className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 text-center"
            style={{ left: cx, top: cy }}
          >
            <CenterLogo kind={spec.center.kind} size={centerSize} />
            {!compact && (
              <div className="rounded-xl bg-[#f4f5f7]/90 px-2 py-0.5">
                <p className="text-sm font-semibold text-gray-900">{spec.center.title}</p>
                <p className="text-[11px] text-gray-500">{spec.center.sub}</p>
              </div>
            )}
          </div>

          {placed.map((n) => {
            const p = pos(n)
            const st = n.statusKey ? status?.[n.statusKey] : undefined
            const dim = focusNode && !related.has(n.id)
            const isSel = selected === n.id
            return (
              <button
                key={n.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(isSel ? null : n.id)
                }}
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                aria-label={n.label}
                className="group absolute flex -translate-x-1/2 flex-col items-center outline-none transition-opacity duration-150"
                style={{ left: p.x, top: p.y - tile / 2, width: compact ? tile + 8 : Math.round(Math.max(tile + 8, Math.min(96, slots[n.ring] * k - 4))), opacity: dim ? 0.3 : 1 }}
              >
                <span
                  className={`relative block rounded-[30%] transition-transform duration-150 group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-emerald-500 ${
                    isSel ? 'ring-2 ring-emerald-500 ring-offset-2' : ''
                  }`}
                >
                  <LogoTile logo={n.logo} size={tile} />
                  {st && (
                    <span
                      className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white"
                      style={{ background: STATUS_DOT[st.estado] }}
                    />
                  )}
                </span>
                {!compact && (
                  <span className="mt-1.5 line-clamp-2 text-center text-[11px] font-medium leading-tight text-gray-800">{n.label}</span>
                )}
              </button>
            )
          })}
        </>
      )}
    </div>
  )
}

/** Panel con lo que hace la pieza pulsada. En el móvil sale desde abajo. */
export function NodeSheet({
  node,
  group,
  status,
  nodes,
  onSelect,
}: {
  node: MapNode
  group: MapGroup | undefined
  status: HelpStatus | undefined | null
  nodes: MapNode[]
  onSelect: (id: string | null) => void
}) {
  const relatedIds = new Set([...(node.links || []), ...nodes.filter((n) => n.links?.includes(node.id)).map((n) => n.id)])
  const related = nodes.filter((n) => relatedIds.has(n.id) && n.id !== node.id)
  return (
    <aside
      className="fixed inset-x-0 bottom-0 z-30 max-h-[78dvh] overflow-y-auto rounded-t-3xl border border-gray-200 bg-white shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:max-h-[calc(100%-2rem)] sm:w-[360px] sm:rounded-3xl"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-gray-200 sm:hidden" />
      <div className="flex items-start gap-3 p-5 pb-3">
        <LogoTile logo={node.logo} size={52} />
        <div className="min-w-0 flex-1">
          {group && (
            <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: group.strong }}>
              {group.label}
            </p>
          )}
          <h2 className="text-base font-semibold leading-tight text-gray-900">{node.label}</h2>
          <p className="text-xs text-gray-500">{node.sub}</p>
        </div>
        <button
          type="button"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200"
          onClick={() => onSelect(null)}
          aria-label="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-4 px-5 pb-5">
        {node.statusKey && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 px-3 py-2">
            <StatusBadge s={status} />
            {status && <span className="text-xs text-gray-600">{status.detalle}</span>}
          </div>
        )}
        <p className="text-sm leading-relaxed text-gray-700">{node.what}</p>
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Qué datos mueve</p>
          <ul className="space-y-1.5">
            {node.data.map((d) => (
              <li key={d} className="flex gap-2 text-sm leading-relaxed text-gray-600">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                {d}
              </li>
            ))}
          </ul>
        </div>
        {node.config && (
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Dónde se configura</p>
            <p className="break-words font-mono text-xs text-gray-600">{node.config}</p>
          </div>
        )}
        {related.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Conectado con</p>
            <div className="flex flex-wrap gap-1.5">
              {related.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelect(r.id)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white py-0.5 pl-0.5 pr-2.5 text-xs text-gray-700 hover:border-gray-300 hover:bg-gray-50"
                >
                  <LogoTile logo={r.logo} size={20} />
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {node.href && (
          <Link
            href={node.href}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-800"
          >
            {node.hrefLabel || `Abrir ${node.label}`}
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </aside>
  )
}
