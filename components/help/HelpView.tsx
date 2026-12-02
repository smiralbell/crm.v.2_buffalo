import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/router'
import { Bot, LayoutGrid } from 'lucide-react'
import type { HelpStatus, HelpStatusResponse } from '@/lib/help/status'
import { CRM_MAP, agentMap } from './help-map-data'
import TutorialButton, { type TutorialStep } from '@/components/marketing/TutorialButton'
import RadialMap, { LogoTile, NodeSheet, STATUS_DOT, StatusBadge } from './RadialMap'

type View = 'agente' | 'crm'

const VIEWS: { id: View; label: string; icon: typeof Bot; hint: string }[] = [
  { id: 'agente', label: 'Agente de IA', icon: Bot, hint: 'Canales, agentes, herramientas y MCP' },
  { id: 'crm', label: 'CRM', icon: LayoutGrid, hint: 'Módulos e integraciones' },
]

const TUTORIAL: TutorialStep[] = [
  { title: 'Dos mapas', body: 'Arriba eliges entre «Agente de IA» (cómo contesta el agente, con qué canales, herramientas y MCP) y «CRM» (módulos, submódulos y conexiones).' },
  { title: 'Los anillos', body: 'En el CRM hay tres anillos: los módulos principales cerca del centro, sus submódulos alineados con cada uno, y por fuera las conexiones con otros servicios. Cada color suave agrupa una familia.' },
  { title: 'Pulsa una pieza', body: 'Se abre un panel con qué hace, qué datos mueve, dónde se configura, si está conectada y un botón para ir a su módulo. Las líneas verdes muestran con qué otras piezas se relaciona.' },
  { title: 'Estado de las conexiones', body: 'El punto de cada tarjeta indica: verde conectado, ámbar por revisar, gris sin configurar. Se calcula con las variables y la última sincronización, sin llamar a los servicios.' },
  { title: 'Acercar y mover', body: 'Arrastra el mapa para moverlo, usa los botones + y − o Ctrl + rueda para acercar. Debajo del mapa tienes la lista de todas las piezas por si prefieres buscar ahí.' },
]

/** Ayuda: dos mapas radiales (Agente de IA y CRM) con el estado de cada conexión. */
export default function HelpView() {
  const router = useRouter()
  const view: View = router.query.vista === 'crm' ? 'crm' : 'agente'
  const [data, setData] = useState<HelpStatusResponse | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/ayuda/estado')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: HelpStatusResponse | null) => alive && setData(d))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const spec = useMemo(() => (view === 'crm' ? CRM_MAP : agentMap(data?.mcps ?? null)), [view, data])

  const status = useMemo(() => {
    if (!data) return null
    const s: Record<string, HelpStatus> = { ...data.status }
    for (const m of data.mcps) s[`mcp-${m.id}`] = { estado: m.estado, detalle: m.detalle }
    return s
  }, [data])

  const setView = (v: View) => {
    setSelected(null)
    router.replace({ pathname: router.pathname, query: v === 'crm' ? { vista: 'crm' } : {} }, undefined, { shallow: true })
  }

  const node = spec.nodes.find((n) => n.id === selected) || null
  const counts = useMemo(() => {
    const keys = spec.nodes.map((n) => n.statusKey).filter((k): k is string => Boolean(k))
    const c = { ok: 0, aviso: 0, off: 0 }
    if (status) for (const k of keys) if (status[k]) c[status[k].estado]++
    return c
  }, [spec, status])

  return (
    <div className="min-h-[100dvh] bg-[#f4f5f7]">
      <header className="sticky top-0 z-20 border-b border-gray-200/80 bg-white/90 backdrop-blur">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex w-full rounded-2xl bg-gray-100 p-1 sm:w-auto" role="tablist">
            {VIEWS.map((v) => {
              const active = v.id === view
              return (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setView(v.id)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition sm:flex-none ${
                    active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  <v.icon className="h-4 w-4" />
                  {v.label}
                </button>
              )
            })}
          </div>
          <TutorialButton title="Cómo funciona la Ayuda" intro="Dos mapas para entender Buffalo de un vistazo." steps={TUTORIAL} />
        </div>
      </header>

      <main className="px-2 pb-10 sm:px-6">
        <section className="relative mt-2 aspect-square w-full sm:aspect-auto sm:h-[calc(100dvh-64px)] sm:min-h-[560px]">
          <RadialMap key={view} spec={spec} status={status} selected={selected} onSelect={setSelected} />
          <div className="pointer-events-none absolute left-2 top-2 hidden flex-col gap-2 rounded-2xl bg-white/85 px-3 py-2.5 text-[11px] text-gray-600 shadow-sm ring-1 ring-black/5 backdrop-blur sm:flex">
            <div className="flex flex-col gap-1">
              {spec.groups.map((g) => (
                <span key={g.id} className="flex items-center gap-1.5 font-medium" style={{ color: g.strong }}>
                  <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: g.soft, boxShadow: `inset 0 0 0 1px ${g.strong}33` }} />
                  {g.label}
                </span>
              ))}
            </div>
            {status && (
              <div className="flex flex-col gap-1 border-t border-gray-100 pt-2">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />{counts.ok} conectadas</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" />{counts.aviso} por revisar</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-gray-300" />{counts.off} sin configurar</span>
              </div>
            )}
          </div>
          {node && (
            <NodeSheet
              node={node}
              group={spec.groups.find((g) => g.id === node.group)}
              status={node.statusKey ? status?.[node.statusKey] : undefined}
              nodes={spec.nodes}
              onSelect={setSelected}
            />
          )}
        </section>

        <section className="mt-4 space-y-5 px-2">
          {spec.groups.map((g) => {
            const items = spec.nodes.filter((n) => n.group === g.id)
            if (!items.length) return null
            return (
              <div key={g.id}>
                <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: g.strong }}>
                  {g.label}
                </h2>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-4">
                  {items.map((n) => {
                    const st = n.statusKey && status ? status[n.statusKey] : undefined
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setSelected(n.id)}
                        className={`flex items-center gap-2.5 rounded-2xl bg-white p-2 text-left ring-1 transition hover:ring-gray-300 sm:gap-3 sm:p-2.5 ${
                          selected === n.id ? 'ring-2 ring-emerald-500' : 'ring-black/5'
                        }`}
                      >
                        <LogoTile logo={n.logo} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-gray-900 sm:text-sm">{n.label}</span>
                          <span className="block truncate text-[11px] text-gray-500 sm:text-xs">{n.sub}</span>
                        </span>
                        {st && (
                          <>
                            <span className="h-2 w-2 shrink-0 rounded-full sm:hidden" style={{ background: STATUS_DOT[st.estado] }} />
                            <span className="hidden sm:inline-flex">
                              <StatusBadge s={st} />
                            </span>
                          </>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </section>
      </main>
    </div>
  )
}
