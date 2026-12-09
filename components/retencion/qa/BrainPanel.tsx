import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Brain as BrainIcon,
  ClipboardList,
  Filter,
  PenLine,
  Building2,
  Check,
  Download,
  ChevronDown,
  FileText,
  ListChecks,
  GitBranch,
  Loader2,
  Lock,
  Play,
  Plug,
  Puzzle,
  FlaskConical,
  Radar,
  RotateCw,
  Save,
  Search,
  Square,
  X,
} from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { FanWire, FlowNode, LineWire, ProgressRing, timeAgo, type NodeState } from './FlowBits'
import { AutoCard, CoberturaCard, HuecosSheet, NodeLog, PruebaSheet } from './BrainExtras'
import NormasSheet from './NormasSheet'
import { filtroHecho, salidasListas } from '@/lib/retencion/qa/normas-cadena'
import NormasFuentesPanel, { useNormasFuentes, type NormasModo } from './NormasFuentesPanel'
import type { Brain, BrainEstimate, BrainPhase, BrainPhaseId, BrainPublic, GithubRepo } from '@/lib/retencion/qa/types'

export type BrainSources = {
  repo_default: string | null
  mcp_connected: string[]
  mcp_total: number
  local_repos: boolean
  github: boolean
}

export type BrainData = { brain: BrainPublic; sources: BrainSources }
export type BrainSheet = 'crm' | 'repo' | 'mcp' | 'arana' | 'cerebro' | 'huecos' | 'prueba' | 'normas' | NormasModo | null

const NORMAS_MODOS: NormasModo[] = ['manual', 'tareas', 'filtro', 'referencias']
const isNormasModo = (v: BrainSheet): v is NormasModo => (NORMAS_MODOS as unknown[]).includes(v)

const SHEET_TITLE: Record<NonNullable<BrainSheet>, [string, string]> = {
  crm: ['Fuente', 'CRM'],
  repo: ['Fuente', 'Repositorio'],
  mcp: ['Fuente', 'MCP'],
  arana: ['Rastreador', 'Araña'],
  cerebro: ['Cerebro', 'Cerebro'],
  huecos: ['Segunda pasada', 'Huecos'],
  prueba: ['El cerebro se examina', 'Prueba'],
  normas: ['Lo que tiene que cumplir', 'Normas'],
  manual: ['Entrada de normas', 'A mano'],
  tareas: ['Entrada de normas', 'Desde tareas'],
  filtro: ['Normas', 'Filtro y unificación'],
  referencias: ['Contexto para el auditor', 'Referencias'],
}

const PHASE_LABEL: Record<BrainPhaseId, string> = { crm: 'CRM', repo: 'Repositorio', mcp: 'MCP', ia: 'Cerebro', huecos: 'Huecos', prueba: 'Prueba' }

export function usd(v: number | null | undefined): string {
  if (v == null) return '—'
  return `${v < 0.01 ? v.toFixed(4) : v.toFixed(2)} $`.replace('.', ',')
}

const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)} mil` : String(n))

function stateOf(p: BrainPhase | undefined): NodeState {
  if (!p) return 'idle'
  if (p.status === 'running') return 'running'
  if (p.status === 'done') return 'done'
  if (p.status === 'error') return 'error'
  if (p.status === 'skipped') return 'dim'
  return 'idle'
}

export default function BrainPanel({
  proyectoId,
  data,
  isAdmin,
  sheet,
  onSheet,
  onStart,
  onStop,
  onSaved,
  onGoMcp,
  onTutorial,
}: {
  proyectoId: string
  data: BrainData | null
  isAdmin: boolean
  sheet: BrainSheet
  onSheet: (s: BrainSheet) => void
  onStart: (completo?: boolean) => Promise<void>
  onStop: () => Promise<void>
  onSaved: (d: BrainData) => void
  onGoMcp: () => void
  onTutorial: () => void
}) {
  const b = data?.brain
  const running = b?.status === 'running'
  // Una fase que el último rastreo no llegó a terminar porque se paró a mano no dice nada de la
  // fuente: se pinta como si no se hubiera leído, y la fuente enseña su estado de ahora.
  const phase = (id: BrainPhaseId) => {
    const p = b?.phases.find((x) => x.id === id)
    if (p && !running && b?.status === 'stopped' && p.status !== 'done' && p.status !== 'skipped') return { ...p, status: 'pending' as const, detail: '' }
    return p
  }
  const current = b?.phases.find((p) => p.status === 'running')
  const brain = b?.brain

  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [starting, setStarting] = useState(false)
  const [estimate, setEstimate] = useState<BrainEstimate | null>(null)
  const [estimating, setEstimating] = useState(false)
  const [pendientes, setPendientes] = useState<number | null>(null)
  const nf = useNormasFuentes(proyectoId)
  const nr = nf.resumen
  const unif = nf.data?.unif
  const unifPct = unif?.progress ? Math.round((unif.progress.done / Math.max(1, unif.progress.total)) * 100) : 0

  // Las normas y las referencias son el FINAL del flujo: solo se encienden cuando el filtro ha terminado y no
  // queda nada por decidir. Si no hay nada que filtrar (todo entró por otras vías), valen por lo que ya hay.
  const cadena = { cargado: Boolean(nf.data), filtrando: nf.running, fuentes: nr.manual + nr.tareas, unif: unif?.status ?? null, porDecidir: nr.porDecidir }
  const filtroListo = filtroHecho(cadena)
  const cadenaLista = salidasListas(cadena)
  const [salidaLista, setSalidaLista] = useState(false)
  const yaEsperaba = useRef(false)
  useEffect(() => {
    if (!nf.data) return
    if (!cadenaLista) {
      yaEsperaba.current = true
      setSalidaLista(false)
      return
    }
    // Al abrir la pantalla ya está todo hecho: no hay nada que animar. Si venía de ejecutarse, el filtro se
    // pone en verde primero y las cajas finales se encienden un momento después, una detrás de otra.
    if (!yaEsperaba.current) {
      setSalidaLista(true)
      return
    }
    const t = setTimeout(() => setSalidaLista(true), 700)
    return () => clearTimeout(t)
  }, [cadenaLista, nf.data])

  // Propuestas de normas por revisar (para el nodo «Normas»)
  useEffect(() => {
    fetch(`/api/retencion/proyectos/${proyectoId}/flujo-cambios`)
      .then(async (r) => (r.ok ? ((await readJson<any>(r)) as { flow: { inbox: { estado: string }[] } }).flow : null))
      .then((f) => setPendientes(f ? f.inbox.filter((i) => i.estado === 'pendiente').length : null))
      .catch(() => setPendientes(null))
  }, [proyectoId, running, nr.normas])

  useEffect(() => {
    setRepo(b?.repo_source || data?.sources.repo_default || '')
    setBranch(b?.repo_branch || '')
    // Solo al cambiar de proyecto o al cargar por primera vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proyectoId, Boolean(data)])

  useEffect(() => {
    setMsg('')
    setErr('')
    if (sheet === 'arana' && !running) {
      setEstimating(true)
      fetch(`/api/retencion/proyectos/${proyectoId}/cerebro?estimate=1`)
        .then(async (r) => (r.ok ? ((await readJson<any>(r)) as { estimate: BrainEstimate }).estimate : null))
        .then(setEstimate)
        .catch(() => setEstimate(null))
        .finally(() => setEstimating(false))
    }
  }, [sheet, proyectoId, running, b?.repo_source])

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true)
    setErr('')
    setMsg('')
    try {
      const res = await fetch(`/api/retencion/proyectos/${proyectoId}/cerebro`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'No se pudo guardar')
      onSaved(d as BrainData)
      setMsg('Guardado')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  const start = async (completo = false) => {
    setStarting(true)
    setErr('')
    try {
      await onStart(completo)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    } finally {
      setStarting(false)
    }
  }

  const reload = async () => {
    const res = await fetch(`/api/retencion/proyectos/${proyectoId}/cerebro`)
    if (res.ok) onSaved((await readJson<any>(res)) as BrainData)
  }
  const runSeq = b?.run_seq ?? 0
  const auto = b?.auto

  const repoNow = b?.repo_source || data?.sources.repo_default
  const repoSub =
    phase('repo')?.status === 'pending' || !phase('repo')?.detail ? (repoNow ? repoNow.replace(/^https?:\/\/github\.com\//, '') : 'Elige uno') : phase('repo')!.detail
  const mcpCount = data?.sources.mcp_connected.length ?? 0
  const mcpNow = mcpCount ? `${mcpCount} ${mcpCount === 1 ? 'conectado' : 'conectados'}` : 'Ninguno conectado'
  const mcpPhase = phase('mcp')
  const mcpSub = mcpPhase?.detail && mcpPhase.status !== 'pending' ? (mcpPhase.status === 'done' ? mcpPhase.detail : `${mcpPhase.detail} · ${mcpNow}`) : mcpNow

  const progress = b?.progress ?? 0
  const phaseRunning = (...ids: BrainPhaseId[]) => running && Boolean(current) && ids.includes(current!.id)
  // La araña trabaja mientras lee las fuentes; después el relevo lo cogen el cerebro, los huecos y la prueba.
  const aranaRunning = running && (!current || phaseRunning('crm', 'repo', 'mcp'))
  const stepState = (id: BrainPhaseId, hasData: boolean): NodeState => {
    const p = phase(id)
    if (p?.status === 'running') return 'running'
    if (p?.status === 'error') return 'error'
    if (running) return p?.status === 'done' ? 'done' : 'idle'
    return hasData ? 'done' : 'dim'
  }
  const log = (fases: BrainPhaseId[] | 'all', vacio?: string) => <NodeLog proyectoId={proyectoId} fases={fases} runSeq={runSeq} running={running} vacio={vacio} />
  const huecosSub = phase('huecos')?.status === 'running' && phase('huecos')?.detail ? phase('huecos')!.detail : brain ? (brain.huecos.length ? `${brain.huecos.length} sin cerrar` : 'Ninguno abierto') : 'Pendiente'
  const pruebaSub = phase('prueba')?.status === 'running' && phase('prueba')?.detail ? phase('prueba')!.detail : brain?.prueba ? `Nota ${brain.prueba.nota} / 100` : brain ? 'Sin examinar' : 'Pendiente'

  return (
    <div className={`${s.canvas} rounded-[28px]`}>
      {running && (
        <div className={s.track}>
          <div className={s.trackFill} style={{ width: `${progress}%` }} />
        </div>
      )}

      <div className={s.topbar}>
        <span className={s.pill}>
          {running ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Rastreando · {progress}%
            </>
          ) : brain ? (
            <>
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Cerebro v{b?.version} · {timeAgo(b?.finished_at ?? null)}
              {b?.usage && <span className="text-gray-400">· {usd(b.usage.cost_usd)}</span>}
            </>
          ) : b?.status === 'stopped' ? (
            <>
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Rastreo parado{brain ? ` · sigue el cerebro v${b.version}` : ''}
            </>
          ) : b?.status === 'error' ? (
            <>
              <span className="h-2 w-2 rounded-full bg-red-500" />
              El último rastreo falló
            </>
          ) : (
            <>
              <span className="h-2 w-2 rounded-full bg-gray-300" />
              Sin cerebro todavía
            </>
          )}
        </span>
        <div className="flex items-center gap-2">
          <button type="button" className={s.btn} onClick={onTutorial}>
            Tutorial
          </button>
          {isAdmin && running && (
            <button type="button" className={s.btn} onClick={() => void onStop()}>
              <Square className="h-3 w-3" />
              Parar
            </button>
          )}
          {isAdmin && brain && !running && (
            <button
              type="button"
              className={s.btn}
              disabled={starting}
              onClick={() => {
                if (window.confirm('¿Leerlo todo otra vez desde cero? Cuesta bastante más que rastrear solo lo nuevo (mira la estimación en el nodo Araña).')) void start(true)
              }}
            >
              <RotateCw className="h-3.5 w-3.5" />
              Rastrear todo
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              data-tour="lanzar"
              className={`${s.btn} ${s.btnDark}`}
              onClick={() => (brain ? void start() : onSheet('arana'))}
              disabled={running || starting}
            >
              {running || starting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {running ? `Rastreando · ${progress}%` : brain ? 'Rastrear solo lo nuevo' : 'Lanzar rastreo'}
            </button>
          )}
        </div>
      </div>

      <div className={s.scroll}>
        <div className={s.flows}>
        <span className={s.flowLabel}>Cerebro: cómo es el sistema</span>
        <div className={`${s.map} ${s.mapCerebro}`}>
          <div className={s.col} data-tour="fuentes">
            <FlowNode icon={Building2} title="CRM" sub={phase('crm')?.detail || 'Automático'} state={stateOf(phase('crm'))} selected={sheet === 'crm'} onClick={() => onSheet(sheet === 'crm' ? null : 'crm')} />
            <FlowNode icon={GitBranch} title="Repositorio" sub={repoSub} state={stateOf(phase('repo'))} selected={sheet === 'repo'} onClick={() => onSheet(sheet === 'repo' ? null : 'repo')} tour="repo" />
            <FlowNode icon={Plug} title="MCP" sub={mcpSub} state={stateOf(phase('mcp'))} selected={sheet === 'mcp'} onClick={() => onSheet(sheet === 'mcp' ? null : 'mcp')} />
          </div>
          <FanWire count={3} lit={(['crm', 'repo', 'mcp'] as BrainPhaseId[]).map((id) => phase(id)?.status === 'done')} />
          <FlowNode
            icon={Radar}
            title="Araña"
            sub={running ? (current ? PHASE_LABEL[current.id] : 'Preparando') : b?.status === 'error' ? 'Con error' : auto?.enabled ? `Cada día a las ${String(auto.hour).padStart(2, '0')}:00` : 'Rastreador'}
            state={aranaRunning ? 'running' : b?.status === 'error' && !running ? 'error' : brain ? 'done' : 'idle'}
            selected={sheet === 'arana'}
            big
            onClick={() => onSheet(sheet === 'arana' ? null : 'arana')}
          >
            {running || brain ? <ProgressRing value={running ? progress : 100} done={!running} /> : undefined}
          </FlowNode>
          <LineWire lit={phase('ia')?.status === 'done' || phase('ia')?.status === 'running' || (Boolean(brain) && !running)} />
          <FlowNode
            icon={BrainIcon}
            title="Cerebro"
            sub={phase('ia')?.status === 'running' && phase('ia')?.detail ? phase('ia')!.detail : brain ? `${brain.entradas.length} entradas · ${brain.agentes.length} agentes` : 'Pendiente'}
            state={stepState('ia', Boolean(brain))}
            selected={sheet === 'cerebro'}
            onClick={() => onSheet(sheet === 'cerebro' ? null : 'cerebro')}
            tour="cerebro"
          />
          <LineWire lit={phase('huecos')?.status === 'done' || phase('huecos')?.status === 'running' || (Boolean(brain) && !running)} />
          <FlowNode
            icon={Puzzle}
            title="Huecos"
            sub={huecosSub}
            badge={!running && brain?.huecos.length ? brain.huecos.length : null}
            state={stepState('huecos', Boolean(brain))}
            selected={sheet === 'huecos'}
            onClick={() => onSheet(sheet === 'huecos' ? null : 'huecos')}
          />
          <LineWire lit={phase('prueba')?.status === 'done' || phase('prueba')?.status === 'running' || Boolean(brain?.prueba && !running)} />
          <FlowNode
            icon={FlaskConical}
            title="Prueba"
            sub={pruebaSub}
            state={stepState('prueba', Boolean(brain?.prueba))}
            selected={sheet === 'prueba'}
            onClick={() => onSheet(sheet === 'prueba' ? null : 'prueba')}
          />
        </div>

        <span className={s.flowLabel}>Normas: lo que tiene que cumplir</span>
        <div className={s.map}>
          <div className={s.col}>
            <FlowNode
              icon={PenLine}
              title="A mano"
              sub={nr.manual ? `${nr.manual} ${nr.manual === 1 ? 'texto' : 'textos'}` : 'Añadir normas'}
              state={nr.manual ? 'done' : 'idle'}
              selected={sheet === 'manual'}
              onClick={() => onSheet(sheet === 'manual' ? null : 'manual')}
            />
            <FlowNode
              icon={ClipboardList}
              title="Desde tareas"
              sub={nr.tareas ? `${nr.tareas} ${nr.tareas === 1 ? 'tarea' : 'tareas'}` : 'Elegir tareas'}
              state={nr.tareas ? 'done' : 'idle'}
              selected={sheet === 'tareas'}
              onClick={() => onSheet(sheet === 'tareas' ? null : 'tareas')}
            />
          </div>
          <FanWire count={2} lit={[nr.manual > 0, nr.tareas > 0]} />
          <FlowNode
            icon={Filter}
            title="Filtro"
            sub={
              nf.running
                ? unif?.progress?.fase || 'Unificando'
                : unif?.status === 'error'
                  ? 'Falló · ábrelo para ver por qué'
                  : nr.porDecidir
                  ? `${nr.porDecidir} por decidir`
                  : nr.usadas
                    ? `${nr.usadas} pasan${nr.fuera ? ` · ${nr.fuera} fuera` : ''}`
                    : 'Sin nada que filtrar'
            }
            badge={nf.running ? null : nr.porDecidir || null}
            state={nf.running ? 'running' : unif?.status === 'error' ? 'error' : filtroListo ? 'done' : nr.usadas ? 'idle' : 'dim'}
            selected={sheet === 'filtro'}
            big
            onClick={() => onSheet(sheet === 'filtro' ? null : 'filtro')}
          >
            {nf.running ? <ProgressRing value={unifPct} /> : undefined}
          </FlowNode>
          <FanWire count={2} reverse lit={[salidaLista && nr.normas > 0, salidaLista && nr.referencias > 0]} />
          <div className={s.col}>
            <FlowNode
              icon={ListChecks}
              title="Normas"
              sub={nf.running ? (nr.normas ? `${nr.normas} activas · esperando al filtro` : 'Esperando al filtro') : pendientes ? `${nr.normas} activas · ${pendientes} por revisar` : `${nr.normas} activas`}
              badge={pendientes || null}
              state={salidaLista && nr.normas && !pendientes ? 'done' : 'idle'}
              selected={sheet === 'normas'}
              onClick={() => onSheet(sheet === 'normas' ? null : 'normas')}
              tour="normas"
            />
            <FlowNode
              icon={BookOpen}
              title="Referencias"
              sub={nf.running ? 'Esperando al filtro' : nr.referencias ? `${nr.referencias} para el auditor` : 'Ninguna todavía'}
              state={salidaLista && nr.referencias ? 'done' : 'idle'}
              selected={sheet === 'referencias'}
              onClick={() => onSheet(sheet === 'referencias' ? null : 'referencias')}
            />
          </div>
        </div>
        </div>
      </div>

      {running && current && (
        <div className={s.footer}>
          <span className={s.pill}>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            <span className="max-w-[60vw] truncate">{current.detail || PHASE_LABEL[current.id]}</span>
          </span>
        </div>
      )}

      {sheet && (
        <aside className={`${ws.sheet} ${sheet === 'cerebro' || sheet === 'normas' || sheet === 'filtro' || sheet === 'huecos' || sheet === 'prueba' ? ws.sheetWide : ''}`} data-sheet>
          <div className={ws.sheetHead}>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
                {sheet === 'cerebro' ? `Versión ${b?.version ?? 0}` : SHEET_TITLE[sheet][0]}
              </p>
              <h3 className="mt-0.5 text-lg font-semibold text-gray-900">{SHEET_TITLE[sheet][1]}</h3>
            </div>
            <button type="button" className={ws.hudBtn} onClick={() => onSheet(null)} aria-label="Cerrar">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className={ws.sheetBody}>
            {sheet === 'crm' && (
              <>
                <p className="text-sm text-gray-600">Proyecto, cliente, producto contratado, onboarding, tareas y tickets. Se lee solo en cada rastreo.</p>
                {log(['crm'])}
              </>
            )}

            {sheet === 'repo' && (
              <RepoPicker
                sources={data?.sources}
                isAdmin={isAdmin}
                repo={repo}
                branch={branch}
                saving={saving}
                onRepo={setRepo}
                onBranch={setBranch}
                onSave={() => void patch({ repo_source: repo, repo_branch: branch })}
              />
            )}
            {sheet === 'repo' && log(['repo'])}

            {sheet === 'mcp' && (
              <>
                <p className="text-sm text-gray-600">
                  Los conectores de la pestaña MCP. La araña lee sus herramientas y consulta las que describen el sistema: agentes, prompts, voz y documentación. Nunca lee datos de clientes.
                </p>
                {data?.sources.mcp_connected.length ? (
                  <div className={s.list}>
                    {data.sources.mcp_connected.map((n) => (
                      <div key={n} className={s.li}>
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          {n}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">Ninguno conectado.</p>
                )}
                <button type="button" className={ws.hudBtn} onClick={onGoMcp}>
                  Abrir MCP
                </button>
                {log(['mcp'])}
              </>
            )}

            {sheet === 'arana' && (
              <>
                {!running && (
                  <div className="rounded-[20px] bg-gray-50 px-4 py-3">
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{brain ? 'Coste de un rastreo completo (el de solo lo nuevo cuesta mucho menos)' : 'Coste estimado'}</p>
                    {estimating ? (
                      <p className="mt-1 flex items-center gap-2 text-sm text-gray-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Calculando…
                      </p>
                    ) : estimate ? (
                      <>
                        <p className="mt-0.5 text-2xl font-semibold tracking-tight text-gray-900">≈ {usd(estimate.cost_usd)}</p>
                        <p className="text-[13px] text-gray-500">
                          {estimate.files} archivos · {estimate.chunks} trozos · {k(estimate.tokens_in)} tokens · {estimate.model}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-sm text-gray-500">No se pudo calcular.</p>
                    )}
                  </div>
                )}
                {b?.usage && (
                  <p className="text-[13px] text-gray-500">
                    Último rastreo: <b className="text-gray-800">{usd(b.usage.cost_usd)}</b> · {k(b.usage.tokens_in + b.usage.tokens_out)} tokens · {b.usage.calls} llamadas · {b.usage.model}
                  </p>
                )}
                <div className={s.list}>
                  {(b?.phases || []).map((p) => (
                    <div key={p.id} className={s.li}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium">{PHASE_LABEL[p.id] || p.id}</span>
                        <span className={`${s.tag} ${p.status === 'done' ? s.tagGreen : p.status === 'error' ? s.tagRed : p.status === 'running' ? s.tagAmber : ''}`}>
                          {{ pending: 'Pendiente', running: 'En curso', done: 'Hecho', skipped: 'Saltado', error: 'Error' }[p.status]}
                        </span>
                      </span>
                      {p.detail && <span className={s.liSub}>{p.detail}</span>}
                    </div>
                  ))}
                </div>
                {b?.error && <p className="text-sm text-red-700">{b.error}</p>}
                {auto && <AutoCard auto={auto} isAdmin={isAdmin} onChange={(p) => void patch({ auto: p })} />}
                {isAdmin &&
                  (running ? (
                    <button
                      type="button"
                      onClick={() => void onStop()}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900"
                    >
                      <Square className="h-3.5 w-3.5" />
                      Parar el rastreo · {progress}%
                    </button>
                  ) : (
                    <>
                      {brain && (
                        <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900">
                          <b>Volver a rastrear</b> lee solo lo nuevo desde la versión {b?.version}: los commits nuevos del repositorio (solo los archivos que cambiaron) y lo que haya cambiado en el CRM o en el MCP. Lo demás se conserva y se junta con lo nuevo. Si no hay nada nuevo, no gasta IA.
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={starting}
                        onClick={() => void start(false)}
                        className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-gray-900 px-4 text-sm font-medium text-white disabled:opacity-50"
                      >
                        {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                        {brain ? 'Volver a rastrear · solo lo nuevo' : 'Lanzar rastreo'}
                      </button>
                      {brain && (
                        <button
                          type="button"
                          disabled={starting}
                          onClick={() => {
                            if (window.confirm('¿Leerlo todo otra vez desde cero? Cuesta lo que dice la estimación de arriba.')) void start(true)
                          }}
                          className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-sm font-medium text-gray-700 disabled:opacity-50"
                        >
                          <RotateCw className="h-4 w-4" />
                          Rastreo completo (todo desde cero)
                        </button>
                      )}
                    </>
                  ))}
                {b?.status === 'stopped' && <p className="text-[13px] text-amber-700">Lo paraste. El cerebro anterior sigue como estaba.</p>}
                {log('all')}
              </>
            )}

            {sheet === 'normas' && (
              <>
                <p className="text-sm text-gray-600">
                  Las normas activas son las que la vigilancia comprueba en cada conversación. Llegan del filtro (lo que añades a mano o desde tareas) y también las propone el cerebro al leer el sistema: nada cuenta hasta que lo apruebas.
                </p>
                <NormasSheet proyectoId={proyectoId} isAdmin={isAdmin} onCount={setPendientes} />
              </>
            )}

            {isNormasModo(sheet) && <NormasFuentesPanel nf={nf} modo={sheet} isAdmin={isAdmin} onGoNormas={() => onSheet('normas')} onModo={onSheet} />}

            {sheet === 'cerebro' &&
              (brain ? (
                <BrainView proyectoId={proyectoId} brain={brain} docsCount={b?.docs_count ?? 0} onGoInbox={() => onSheet('normas')} />
              ) : (
                <p className="text-sm text-gray-500">Lanza el rastreo para construirlo.</p>
              ))}
            {sheet === 'cerebro' && log(['ia'])}

            {sheet === 'huecos' && (
              <>
                <HuecosSheet brain={brain} />
                {log(['huecos'])}
              </>
            )}

            {sheet === 'prueba' && (
              <>
                <PruebaSheet proyectoId={proyectoId} brain={brain} isAdmin={isAdmin} running={running} onReload={reload} />
                {log(['prueba'])}
              </>
            )}

            {msg && <p className="text-sm text-emerald-700">{msg}</p>}
            {err && <p className="text-sm text-red-700">{err}</p>}
          </div>
        </aside>
      )}
    </div>
  )
}

/* ───────────── Repositorio: desplegable de GitHub ───────────── */

function RepoPicker({
  sources,
  isAdmin,
  repo,
  branch,
  saving,
  onRepo,
  onBranch,
  onSave,
}: {
  sources: BrainSources | undefined
  isAdmin: boolean
  repo: string
  branch: string
  saving: boolean
  onRepo: (v: string) => void
  onBranch: (v: string) => void
  onSave: () => void
}) {
  const [repos, setRepos] = useState<GithubRepo[] | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [loadErr, setLoadErr] = useState('')
  const [manual, setManual] = useState(false)
  const [tokens, setTokens] = useState<string[]>([])
  const github = Boolean(sources?.github)
  const selected = repo.replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '')

  useEffect(() => {
    if (!github || !isAdmin) return
    fetch('/api/retencion/github')
      .then(async (r) => {
        const d = await readJson<any>(r)
        if (!r.ok) throw new Error(d.error || 'Error con GitHub')
        setRepos(d.repos as GithubRepo[])
        setTokens(Array.isArray(d.tokens) ? (d.tokens as string[]) : [])
      })
      .catch((e) => setLoadErr(e instanceof Error ? e.message : 'Error con GitHub'))
  }, [github, isAdmin])

  useEffect(() => {
    if (!github || !selected.includes('/') || !repos?.some((r) => r.full_name === selected)) {
      setBranches([])
      return
    }
    fetch(`/api/retencion/github?repo=${encodeURIComponent(selected)}`)
      .then(async (r) => (r.ok ? ((await readJson<any>(r)) as { branches: string[] }).branches : []))
      .then(setBranches)
      .catch(() => setBranches([]))
  }, [github, selected, repos])

  const usingPicker = github && !manual

  return (
    <>
      <p className="text-sm text-gray-600">Código, documentación y prompts del sistema. Se lee todo y solo se lee.</p>

      {usingPicker ? (
        <>
          <div className={ws.field}>
            <label>Repositorio de GitHub</label>
            <RepoDropdown repos={repos} selected={selected} disabled={!isAdmin} onPick={(full) => {
              onRepo(full)
              onBranch('')
            }} />
          </div>
          {loadErr && <p className="text-sm text-red-700">{loadErr}</p>}
          {repos && tokens.includes('fine-grained') && (
            <p className="rounded-2xl bg-gray-100 px-3 py-2 text-[12px] leading-relaxed text-gray-600">
              ¿Falta alguno? El token del CRM es «fine-grained»: solo ve los repositorios de un dueño y nunca los de otra cuenta en los que eres colaborador. Un token clásico con permiso «repo» los ve todos.
            </p>
          )}
          {branches.length > 0 && (
            <div className={ws.field}>
              <label>Rama</label>
              <select value={branch} onChange={(e) => onBranch(e.target.value)} disabled={!isAdmin}>
                <option value="">La principal ({repos?.find((r) => r.full_name === selected)?.default_branch})</option>
                {branches.map((br) => (
                  <option key={br} value={br}>
                    {br}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      ) : (
        <>
          {!github && (
            <p className="rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
              Para elegir de una lista, añade <b>GITHUB_TOKEN</b> (de solo lectura) en las variables del CRM.
            </p>
          )}
          <div className={ws.field}>
            <label>{sources?.local_repos ? 'GitHub o carpeta' : 'GitHub'}</label>
            <input
              value={repo}
              disabled={!isAdmin}
              onChange={(e) => onRepo(e.target.value)}
              placeholder={sources?.local_repos ? 'org/repo o C:\\ruta\\al\\proyecto' : 'org/repo'}
            />
          </div>
          <div className={ws.field}>
            <label>Rama</label>
            <input value={branch} disabled={!isAdmin} onChange={(e) => onBranch(e.target.value)} placeholder="La principal" />
          </div>
        </>
      )}

      {isAdmin && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving || !repo.trim()}
            onClick={onSave}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-gray-900 px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          {github && (
            <button type="button" className={ws.hudBtn} onClick={() => setManual((v) => !v)}>
              {manual ? 'Elegir de la lista' : sources?.local_repos ? 'Escribirlo o carpeta local' : 'Escribirlo a mano'}
            </button>
          )}
        </div>
      )}
    </>
  )
}

/* ───────────── Cerebro: resumen primero, todo el detalle debajo ───────────── */

type Section = {
  key: string
  title: string
  items: { nombre: string; tags: string[]; linea: string; detalle: string; extra?: string[]; fuentes: string[]; alerta?: boolean; verificado?: string; cita?: string }[]
}

function sectionsOf(brain: Brain): Section[] {
  const dis = { cliente: 'Las inicia el cliente', sistema: 'Las inicia el sistema', modo: 'Modos' } as const
  return [
    ...(['cliente', 'sistema', 'modo'] as const).map((d) => ({
      key: `entradas-${d}`,
      title: `Entradas · ${dis[d]}`,
      items: brain.entradas.filter((e) => e.disparador === d).map((e) => ({ nombre: e.nombre, tags: [e.canal].filter(Boolean), linea: '', detalle: e.detalle, fuentes: e.fuentes, verificado: e.verificado, cita: e.cita })),
    })),
    {
      key: 'agentes',
      title: 'Agentes',
      items: brain.agentes.map((a) => ({ nombre: a.nombre, tags: [a.canal, a.modelo].filter(Boolean), linea: a.rol, detalle: a.detalle, extra: a.herramientas, fuentes: a.fuentes, verificado: a.verificado, cita: a.cita })),
    },
    {
      key: 'herramientas',
      title: 'Herramientas',
      items: brain.herramientas.map((h) => ({
        nombre: h.nombre,
        tags: h.efecto_real ? ['Efecto real'] : [],
        alerta: h.efecto_real,
        linea: `${h.que_hace}${h.destino ? ` → ${h.destino}` : ''}`,
        detalle: h.detalle,
        fuentes: h.fuentes, verificado: h.verificado, cita: h.cita,
      })),
    },
    { key: 'flujos', title: 'Flujos', items: brain.flujos.map((f) => ({ nombre: f.nombre, tags: [], linea: '', detalle: f.detalle, extra: f.pasos, fuentes: f.fuentes, verificado: f.verificado, cita: f.cita })) },
    {
      key: 'modelos',
      title: 'Modelos y voces',
      items: brain.modelos.map((m) => ({ nombre: m.nombre, tags: [m.tipo === 'voz' ? 'Voz' : m.tipo === 'llm' ? 'IA' : 'Otro', m.proveedor].filter(Boolean), linea: m.uso, detalle: m.detalle, fuentes: m.fuentes, verificado: m.verificado, cita: m.cita })),
    },
    { key: 'integraciones', title: 'Integraciones', items: brain.integraciones.map((i) => ({ nombre: i.nombre, tags: [], linea: i.uso, detalle: i.detalle, fuentes: i.fuentes, verificado: i.verificado, cita: i.cita })) },
    { key: 'modos', title: 'Modos', items: brain.modos.map((m) => ({ nombre: m.nombre, tags: [], linea: m.efecto, detalle: m.detalle, fuentes: m.fuentes, verificado: m.verificado, cita: m.cita })) },
    { key: 'conocimiento', title: 'Conocimiento', items: brain.conocimiento.map((c) => ({ nombre: c.nombre, tags: [], linea: '', detalle: c.detalle, fuentes: c.fuentes, verificado: c.verificado, cita: c.cita })) },
  ].filter((sec) => sec.items.length > 0)
}

function BrainView({ proyectoId, brain, docsCount, onGoInbox }: { proyectoId: string; brain: Brain; docsCount: number; onGoInbox: () => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [item, setItem] = useState<string | null>(null)
  const [docs, setDocs] = useState<{ fuente: string; ruta: string; chars: number }[] | null>(null)
  const sections = useMemo(() => sectionsOf(brain), [brain])

  const loadDocs = () =>
    fetch(`/api/retencion/proyectos/${proyectoId}/cerebro?docs=1`)
      .then(async (r) => (r.ok ? ((await readJson<any>(r)) as { docs: typeof docs }).docs : []))
      .then((d) => setDocs(d || []))
      .catch(() => setDocs([]))

  return (
    <>
      <p className="text-sm leading-relaxed text-gray-700">{brain.resumen || 'Sin resumen.'}</p>
      <div className={s.stats}>
        <div className={s.stat}><strong>{brain.entradas.length}</strong><span>Entradas</span></div>
        <div className={s.stat}><strong>{brain.agentes.length}</strong><span>Agentes</span></div>
        <div className={s.stat}><strong>{brain.herramientas.length}</strong><span>Herramientas</span></div>
        <div className={s.stat}><strong>{brain.normas_propuestas.length}</strong><span>Normas</span></div>
      </div>
      <a className={ws.hudBtn} href={`/api/retencion/proyectos/${proyectoId}/cerebro?download=1`} download>
        <Download className="h-3.5 w-3.5" />
        Descargar el cerebro (documento)
      </a>
      {brain.normas_propuestas.length > 0 && (
        <button type="button" className={ws.hudBtn} onClick={onGoInbox}>
          <Check className="h-3.5 w-3.5" />
          Revisar las normas propuestas
        </button>
      )}

      <div className={s.list}>
        {[
          ['Negocio', brain.identidad.negocio],
          ['Asistente', brain.identidad.asistente],
          ['Tono', brain.identidad.tono],
          ['Horario', brain.identidad.horario],
          ['Contacto', brain.identidad.contacto],
        ]
          .filter(([, v]) => v)
          .map(([label, v]) => (
            <div key={label} className={s.li}>
              <span className={s.liSub}>{label}</span>
              <span>{v}</span>
            </div>
          ))}
      </div>

      <p className={s.secTitle}>Cobertura: qué se leyó y qué no</p>
      <CoberturaCard cob={brain.cobertura} />

      {brain.huecos.length > 0 && (
        <div className={s.list}>
          {brain.huecos.map((x, i) => (
            <div key={i} className={s.li}>
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                {x}
              </span>
            </div>
          ))}
        </div>
      )}

      <p className={s.secTitle}>Todo el sistema</p>
      {sections.map((sec) => {
        const isOpen = open[sec.key]
        return (
          <div key={sec.key} className={s.list}>
            <button type="button" className={`${s.li} text-left`} onClick={() => setOpen((o) => ({ ...o, [sec.key]: !o[sec.key] }))}>
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{sec.title}</span>
                <span className="flex items-center gap-2 text-[12px] text-gray-400">
                  {sec.items.length}
                  <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </span>
              </span>
            </button>
            {isOpen &&
              sec.items.map((it, i) => {
                const id = `${sec.key}-${i}`
                const expanded = item === id
                return (
                  <button key={id} type="button" className={`${s.li} text-left`} onClick={() => setItem(expanded ? null : id)}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">{it.nombre}</span>
                      <span className="flex shrink-0 gap-1">
                        {it.verificado === 'no' && <span className={`${s.tag} ${s.tagAmber}`}>Sin comprobar</span>}
                        {it.tags.map((t) => (
                          <span key={t} className={`${s.tag} ${it.alerta && t === 'Efecto real' ? s.tagRed : ''}`}>
                            {t}
                          </span>
                        ))}
                      </span>
                    </span>
                    {it.linea && <span className={s.liSub}>{it.linea}</span>}
                    {expanded && (
                      <span className="mt-1 flex flex-col gap-1.5">
                        {it.detalle && <span className="whitespace-pre-wrap text-[13px] leading-relaxed text-gray-700">{it.detalle}</span>}
                        {it.extra && it.extra.length > 0 && <span className={s.src}>{it.extra.join(' → ')}</span>}
                        {it.cita && <span className={s.src}>«{it.cita}»</span>}
                        {it.fuentes.length > 0 && <span className={s.src}>{it.fuentes.join(' · ')}</span>}
                      </span>
                    )}
                  </button>
                )
              })}
          </div>
        )
      })}

      <p className={s.secTitle}>Lo leído</p>
      {docs ? (
        <div className={`${s.list} max-h-72 overflow-auto`}>
          {docs.map((d, i) => (
            <div key={i} className={s.li}>
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <FileText className="h-3 w-3 shrink-0 text-gray-400" />
                  <span className="truncate">{d.ruta}</span>
                </span>
                <span className="shrink-0 text-[11px] text-gray-400">
                  {d.fuente} · {k(d.chars)} car.
                </span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <button type="button" className={ws.hudBtn} onClick={() => void loadDocs()}>
          <FileText className="h-3.5 w-3.5" />
          Ver los {docsCount} documentos guardados
        </button>
      )}
    </>
  )
}

/** Desplegable con buscador de todos los repositorios a los que llega el token. */
function RepoDropdown({ repos, selected, disabled, onPick }: { repos: GithubRepo[] | null; selected: string; disabled?: boolean; onPick: (fullName: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (repos || []).filter((r) => {
      const hay = `${r.full_name} ${r.description || ''}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [repos, q])

  const current = repos?.find((r) => r.full_name === selected)

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={disabled || !repos}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 text-left text-sm ring-1 ring-black/5 hover:bg-gray-100 disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {!repos ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
              <span className="text-gray-400">Cargando repositorios…</span>
            </>
          ) : selected ? (
            <>
              {current?.private && <Lock className="h-3 w-3 shrink-0 text-gray-400" />}
              <span className="truncate font-medium text-gray-900">{selected}</span>
            </>
          ) : (
            <span className="text-gray-400">Elige uno de los {repos.length}</span>
          )}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && repos && (
        <div className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/5">
          <label className="flex h-10 items-center gap-2 border-b border-gray-100 px-3 text-sm text-gray-400">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca por parte del nombre o del dueño…"
              className="w-full bg-transparent text-gray-900 outline-none placeholder:text-gray-400"
            />
          </label>
          <div className="max-h-72 overflow-y-auto p-1">
            {shown.map((r) => {
              const on = r.full_name === selected
              const [owner, name] = r.full_name.split('/')
              return (
                <button
                  key={r.full_name}
                  type="button"
                  onClick={() => {
                    onPick(r.full_name)
                    setOpen(false)
                    setQ('')
                  }}
                  className={`flex w-full flex-col rounded-xl px-2.5 py-2 text-left hover:bg-gray-50 ${on ? 'bg-emerald-50' : ''}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-sm">
                      {r.private && <Lock className="h-3 w-3 shrink-0 text-gray-400" />}
                      <span className="truncate">
                        <span className="text-gray-400">{owner}/</span>
                        <span className="font-medium text-gray-900">{name}</span>
                      </span>
                    </span>
                    {on ? <Check className="h-4 w-4 shrink-0 text-emerald-600" /> : <span className="shrink-0 text-[11px] text-gray-400">{timeAgo(r.pushed_at)}</span>}
                  </span>
                  {r.description && <span className="truncate text-[12px] text-gray-500">{r.description}</span>}
                </button>
              )
            })}
            {!shown.length && <p className="px-2.5 py-3 text-sm text-gray-500">Ninguno coincide con «{q}».</p>}
          </div>
        </div>
      )}
    </div>
  )
}
