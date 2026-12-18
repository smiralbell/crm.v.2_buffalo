import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Bot, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { HelpStatus } from '@/lib/help/status'
import type { MapGroup, MapLogo, MapNode, MapSpec } from './help-map-data'
import { computeLayout } from './radial-layout'

/**
 * Mapa radial de la Ayuda: un círculo en el centro con el logo y, alrededor,
 * cada pieza como una tarjeta tipo icono de app, en anillos. Se puede acercar
 * y arrastrar. El reparto de nodos está en radial-layout.ts.
 */

type Props = {
  spec: MapSpec
  status: Record<string, HelpStatus> | null
  selected: string | null
  onSelect: (id: string | null) => void
}

const ZOOM_MIN = 0.8
const ZOOM_MAX = 3.5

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

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const BAND_IN = { 1: 50, 2: 46, 3: 50 } as const
const BAND_OUT = { 1: 58, 2: 48, 3: 62 } as const

export default function RadialMap({ spec, status, selected, onSelect }: Props) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    // Ctrl/⌘ + rueda acerca y aleja; la rueda sola sigue haciendo scroll en la página.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom((z) => clamp(z * (e.deltaY > 0 ? 0.9 : 1.1), ZOOM_MIN, ZOOM_MAX))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  const layout = useMemo(() => computeLayout(spec), [spec])
  const { placed, sectors, radius, slots, extent } = layout
  const byId = useMemo(() => new Map(placed.map((n) => [n.id, n])), [placed])
  const tree = radius[3] > 0 && spec.nodes.some((n) => n.parent)

  const k = box.w && box.h ? Math.min(box.w, box.h) / 2 / extent : 0
  const kz = k * zoom
  const cx = box.w / 2 + pan.x
  const cy = box.h / 2 + pan.y
  const tileFor = (ring: 1 | 2 | 3) => (tree && ring === 1 ? Math.round(clamp(slots[1] * kz * 0.6, 40, 64)) : Math.round(clamp(slots[ring] * kz * 0.54, 26, 58)))
  const labelFor = (ring: 1 | 2 | 3) => (tree && ring === 1 ? true : slots[ring] * kz >= 58)
  const labelWidth = (ring: 1 | 2 | 3) => Math.round(clamp(slots[ring] * kz - 4, tree && ring === 1 ? 64 : 40, 96))
  const centerSize = Math.round(clamp(150 * kz, 64, 140))

  const focus = hover || selected
  const focusNode = focus ? byId.get(focus) : undefined
  const related = new Set<string>(focusNode ? [focusNode.id, ...(focusNode.links || [])] : [])
  if (focusNode) for (const n of placed) if (n.links?.includes(focusNode.id)) related.add(n.id)

  const pos = (n: { angle: number; r: number }) => ({ x: cx + Math.cos(n.angle) * n.r * kz, y: cy + Math.sin(n.angle) * n.r * kz })
  const orbitOf = (ring: 1 | 2 | 3) => (radius[(ring - 1) as 1 | 2] + 62) * kz

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false }
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    if (!d.moved) {
      d.moved = true
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    setPan({ x: d.px + dx, y: d.py + dy })
  }
  const onPointerUp = () => {
    justDragged.current = Boolean(drag.current?.moved)
    drag.current = null
  }
  const reset = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  return (
    <div
      ref={boxRef}
      className="relative h-full w-full select-none overflow-hidden"
      style={{ touchAction: zoom > 1 ? 'none' : 'pan-y', cursor: drag.current?.moved ? 'grabbing' : 'grab' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={() => {
        if (justDragged.current) {
          justDragged.current = false
          return
        }
        onSelect(null)
      }}
    >
      {k > 0 && (
        <>
          <svg className="pointer-events-none absolute inset-0" width={box.w} height={box.h} aria-hidden>
            {sectors.map((s) => (
              <path
                key={s.key}
                d={annulus(cx, cy, (radius[s.ring] - BAND_IN[s.ring]) * kz, (radius[s.ring] + BAND_OUT[s.ring]) * kz, s.a0 + 0.006, s.a1 - 0.006)}
                fill={s.soft}
                stroke={s.strong}
                strokeOpacity={0.1}
              />
            ))}
            {(!tree ? [2] : [3]).filter((r) => radius[r as 2 | 3] > 0).map((r) => (
              <circle key={`orbit-${r}`} cx={cx} cy={cy} r={orbitOf(r as 2 | 3)} fill="none" stroke="#e5e7eb" strokeDasharray="3 5" />
            ))}
            {/* Líneas: módulo → centro; submódulo → su módulo; conexión → órbita */}
            {placed.map((n) => {
              const p = pos(n)
              let from: { x: number; y: number }
              if (n.ring === 1) from = { x: cx, y: cy }
              else if (tree && n.ring === 2 && n.parent && byId.get(n.parent)) from = pos(byId.get(n.parent)!)
              else from = { x: cx + Math.cos(n.angle) * orbitOf(n.ring), y: cy + Math.sin(n.angle) * orbitOf(n.ring) }
              const lit = !focusNode || related.has(n.id)
              return (
                <line
                  key={`ray-${n.id}`}
                  x1={from.x}
                  y1={from.y}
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

          <div className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 text-center" style={{ left: cx, top: cy }}>
            <CenterLogo kind={spec.center.kind} size={centerSize} />
            {centerSize >= 96 && (
              <div className="rounded-xl bg-[#f4f5f7]/90 px-2 py-0.5">
                <p className="text-sm font-semibold text-gray-900">{spec.center.title}</p>
                <p className="text-[11px] text-gray-500">{spec.center.sub}</p>
              </div>
            )}
          </div>

          {placed.map((n) => {
            const p = pos(n)
            const tile = tileFor(n.ring)
            const st = n.statusKey ? status?.[n.statusKey] : undefined
            const dim = focusNode && !related.has(n.id)
            const isSel = selected === n.id
            const label = labelFor(n.ring)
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
                title={n.label}
                className="group absolute flex -translate-x-1/2 flex-col items-center outline-none transition-opacity duration-150"
                style={{ left: p.x, top: p.y - tile / 2, width: label ? labelWidth(n.ring) : tile + 8, opacity: dim ? 0.3 : 1, zIndex: isSel || hover === n.id ? 5 : 1 }}
              >
                <span
                  className={`relative block rounded-[30%] transition-transform duration-150 group-hover:-translate-y-0.5 group-focus-visible:ring-2 group-focus-visible:ring-emerald-500 ${
                    isSel ? 'ring-2 ring-emerald-500 ring-offset-2' : ''
                  }`}
                >
                  <LogoTile logo={n.logo} size={tile} />
                  {st && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white" style={{ background: STATUS_DOT[st.estado] }} />}
                </span>
                {label && <span className="mt-1.5 line-clamp-2 text-center text-[11px] font-medium leading-tight text-gray-800">{n.label}</span>}
              </button>
            )
          })}

          <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-2xl bg-white/90 p-1 shadow-sm ring-1 ring-black/5 backdrop-blur" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Alejar" className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100" onClick={() => setZoom((z) => clamp(z / 1.25, ZOOM_MIN, ZOOM_MAX))}>
              <ZoomOut className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Acercar" className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100" onClick={() => setZoom((z) => clamp(z * 1.25, ZOOM_MIN, ZOOM_MAX))}>
              <ZoomIn className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Encuadrar" className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100" onClick={reset}>
              <Maximize2 className="h-4 w-4" />
            </button>
            <span className="hidden px-2 text-[11px] text-gray-400 lg:inline">Arrastra para mover · Ctrl + rueda para acercar</span>
          </div>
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
      className="fixed inset-x-0 bottom-0 z-30 max-h-[78dvh] overflow-y-auto rounded-t-3xl border border-gray-200 bg-white pb-[env(safe-area-inset-bottom,0px)] shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:max-h-[calc(100%-2rem)] sm:w-[360px] sm:rounded-3xl"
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
