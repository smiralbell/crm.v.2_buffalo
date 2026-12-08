import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BookOpenCheck, Clock, Download, FlaskConical, GraduationCap, History, Lightbulb, ListChecks, Loader2, MessageCircle, Play, RefreshCw, ScrollText, Square, X } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { FanWire, FlowNode, LineWire, ProgressRing, timeAgo } from './FlowBits'
import { usd } from './BrainPanel'
import ModelPicker, { shortModel } from './ModelPicker'
import { ESTADO_LABEL, type ConvReview, type Estado, type ExperienciaMetrics, type TicketAbierto, type VigConfig, type VigFase, type VigRun, type VigWeekly } from '@/lib/retencion/vigilancia/types'
import { experienciaLine, FRICCION_LABEL, MOTIVO_LABEL } from '@/lib/retencion/vigilancia/experiencia'

type Data = {
  config: VigConfig
  runs: VigRun[]
  weekly: VigWeekly[]
  running: boolean
  mcp_connected: string[]
  normas_activas: number
  normas_fuentes?: number
  /** Tickets sin resolver ahora mismo (no los de cuando se revisó) */
  tickets_ahora?: TicketAbierto[]
}
type Sheet = 'disparador' | 'recuento' | 'revision' | 'estado' | 'semana' | 'whatsapp' | 'pruebas' | 'historial' | null
type Filtro = 'todas' | 'incumple' | 'dudosa' | 'error' | 'bien'

const DOT: Record<Estado, string> = { verde: 'bg-emerald-500', naranja: 'bg-amber-500', rojo: 'bg-red-500', gris: 'bg-gray-300' }
const RING: Record<Estado, string> = { verde: '#10b981', naranja: '#f59e0b', rojo: '#ef4444', gris: '#d4d4d8' }
const VEREDICTO: Record<ConvReview['veredicto'], { t: string; cls: string }> = {
  bien: { t: 'Bien', cls: s.tagGreen },
  incumple: { t: 'Incumple', cls: s.tagRed },
  dudosa: { t: 'Dudosa', cls: s.tagAmber },
  error: { t: 'Sin leer', cls: '' },
}

/** Los pasos de una revisión, en orden, y cuánto pesan en el porcentaje total. */
const FASE_ORDEN: Record<VigFase, number> = { mapa: 0, recuento: 1, revision: 2, cierre: 3 }
const FASES: { id: VigFase; t: string }[] = [
  { id: 'mapa', t: 'Conectar con el MCP' },
  { id: 'recuento', t: 'Contar conversaciones' },
  { id: 'revision', t: 'Leer una a una' },
  { id: 'cierre', t: 'Calcular el estado' },
]
function pctTotal(fase: VigFase, pctRevision: number): number {
  if (fase === 'mapa') return 3
  if (fase === 'recuento') return 8
  if (fase === 'revision') return 12 + Math.round(pctRevision * 0.83)
  return 97
}

/** Los cuatro pasos de la revisión en curso: hecho, en marcha o pendiente. */
function FasesRun({ fase, pct, detalle, dark }: { fase: VigFase; pct: number; detalle?: string; dark?: boolean }) {
  const cur = FASE_ORDEN[fase]
  return (
    <ol className="flex flex-col gap-1.5">
      {FASES.map((f, i) => {
        const done = i < cur
        const on = i === cur
        return (
          <li key={f.id} className={`flex items-center gap-2 text-[13px] ${on ? (dark ? 'text-white' : 'text-gray-900') : done ? (dark ? 'text-white/70' : 'text-gray-600') : dark ? 'text-white/35' : 'text-gray-400'}`}>
            {done ? (
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[10px] text-white">✓</span>
            ) : on ? (
              <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
            ) : (
              <span className={`h-4 w-4 rounded-full border ${dark ? 'border-white/25' : 'border-gray-300'}`} />
            )}
            <span className={on ? 'font-medium' : ''}>{f.t}</span>
            {on && f.id === 'revision' && <span className="tabular-nums">· {pct}%</span>}
            {on && detalle && <span className={`truncate ${dark ? 'text-white/50' : 'text-gray-400'}`}>· {detalle}</span>}
          </li>
        )
      })}
    </ol>
  )
}

/** A quién llega el parte de la mañana: los socios (sí/no) y los números de WhatsApp de este cliente. */
function WaDestinos({
  cfg,
  isAdmin,
  busy,
  onPatch,
  onTest,
}: {
  cfg: VigConfig
  isAdmin: boolean
  busy: string | null
  onPatch: (patch: Partial<Pick<VigConfig, 'wa_socios' | 'wa_numeros'>>) => Promise<unknown>
  onTest: () => Promise<{ wa_enviados?: number } | null>
}) {
  const [nuevo, setNuevo] = useState('')
  const [aviso, setAviso] = useState('')
  const numeros = cfg.wa_numeros || []
  const limpio = nuevo.replace(/[^\d]/g, '')
  const valido = limpio.length >= 8 && limpio.length <= 15
  const add = async () => {
    if (!valido) return
    setAviso('')
    await onPatch({ wa_numeros: [...numeros, limpio] })
    setNuevo('')
  }
  const test = async () => {
    setAviso('')
    const r = await onTest()
    if (r?.wa_enviados != null) setAviso(`Enviado a ${r.wa_enviados} número${r.wa_enviados === 1 ? '' : 's'}. Si no llega, revisa el número (con prefijo de país).`)
  }
  const disabled = !isAdmin || busy === 'config'
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-medium text-gray-900">Enviar a los socios</span>
          <span className="block text-[12px] text-gray-500">En su mensaje de cada mañana con todos los clientes.</span>
        </span>
        <input
          type="checkbox"
          className="h-4 w-4 accent-emerald-600"
          checked={cfg.wa_socios !== false}
          disabled={disabled}
          onChange={(e) => void onPatch({ wa_socios: e.target.checked })}
        />
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-gray-900">Otros números</span>
        {numeros.length ? (
          <div className="flex flex-wrap gap-1.5">
            {numeros.map((n) => (
              <span key={n} className="inline-flex items-center gap-1 rounded-full bg-gray-100 py-1 pl-3 pr-1 text-[13px] tabular-nums text-gray-800">
                +{n}
                {isAdmin && (
                  <button
                    type="button"
                    aria-label={`Quitar +${n}`}
                    disabled={disabled}
                    className="flex h-5 w-5 items-center justify-center rounded-full text-gray-500 hover:bg-gray-200"
                    onClick={() => void onPatch({ wa_numeros: numeros.filter((x) => x !== n) })}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[12px] text-gray-500">Ninguno. Añade los móviles que quieres que reciban el parte de este cliente.</p>
        )}
        {isAdmin && (
          <div className="flex gap-2">
            <input
              value={nuevo}
              onChange={(e) => setNuevo(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void add()}
              inputMode="tel"
              placeholder="34 600 000 000 (con prefijo)"
              className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
            />
            <button type="button" className={s.btn} disabled={disabled || !valido || numeros.length >= 20} onClick={() => void add()}>
              Añadir
            </button>
          </div>
        )}
        {nuevo && !valido && <p className="text-[12px] text-amber-700">Pon el número completo con el prefijo del país (de 8 a 15 cifras).</p>}
      </div>
      {cfg.wa_socios === false && !numeros.length && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">Sin socios ni números, el parte de este cliente no le llega a nadie.</p>
      )}
      {isAdmin && numeros.length > 0 && (
        <button type="button" className={ws.hudBtn} disabled={busy === 'wa_test'} onClick={() => void test()}>
          {busy === 'wa_test' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
          Mandar el último parte ahora a estos números
        </button>
      )}
      {aviso && <p className="text-[12px] text-emerald-700">{aviso}</p>}
    </div>
  )
}

const TRIGGER_LABEL: Record<VigRun['trigger'], string> = { cron: 'Automática 5:30', manual: 'A mano', prueba: 'Prueba' }
type HistFiltro = 'todo' | 'revisiones' | 'pruebas' | 'semanas'

function duracion(a: string, b: string | null): string {
  if (!b) return ''
  const s = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000))
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`
}

/** Todas las revisiones (automáticas y a mano), las pruebas y los informes de la semana, de lo más nuevo a lo más antiguo. */
function Historial({ runs, weekly, onRun, onWeek }: { runs: VigRun[]; weekly: VigWeekly[]; onRun: (r: VigRun) => void; onWeek: (id: string) => void }) {
  const [f, setF] = useState<HistFiltro>('todo')
  type Row = { at: string; run?: VigRun; week?: VigWeekly }
  const rows: Row[] = [
    ...(f === 'todo' || f === 'revisiones' ? runs.filter((r) => r.trigger !== 'prueba').map((r) => ({ at: r.started_at, run: r })) : []),
    ...(f === 'todo' || f === 'pruebas' ? runs.filter((r) => r.trigger === 'prueba').map((r) => ({ at: r.started_at, run: r })) : []),
    ...(f === 'todo' || f === 'semanas' ? weekly.map((w) => ({ at: w.started_at, week: w })) : []),
  ].sort((a, b) => b.at.localeCompare(a.at))
  const statusTxt = (st: VigRun['status']) => (st === 'running' ? 'En curso' : st === 'error' ? 'Falló' : st === 'stopped' ? 'Parada' : '')
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['todo', 'Todo'],
            ['revisiones', 'Revisiones'],
            ['pruebas', 'Pruebas'],
            ['semanas', 'Semanas'],
          ] as [HistFiltro, string][]
        ).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setF(k)} className={`${s.tag} ${f === k ? 'bg-gray-900 text-white' : ''}`}>
            {t}
          </button>
        ))}
      </div>
      {!rows.length ? (
        <p className="text-sm text-gray-500">Todavía no hay nada aquí. Lanza «Revisar hoy» o una prueba.</p>
      ) : (
        <div className={s.list}>
          {rows.map((row) => {
            if (row.week) {
              const w = row.week
              return (
                <button key={`w-${w.id}`} type="button" onClick={() => onWeek(w.id)} className={`${s.li} text-left`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <Lightbulb className="h-3.5 w-3.5 text-amber-500" />
                      Semana del {dia(w.week_start)}
                    </span>
                    <span className={s.tag}>{w.status === 'running' ? 'Escribiendo' : w.status === 'error' ? 'Falló' : w.status === 'stopped' ? 'Parada' : `${w.output?.mejoras.length ?? 0} mejoras`}</span>
                  </span>
                  <span className={s.liSub}>
                    {fechaHora(w.started_at)}
                    {w.usage?.cost_usd != null ? ` · ${usd(w.usage.cost_usd)}` : ''}
                    {w.error ? ` · ${w.error.slice(0, 160)}` : ''}
                  </span>
                </button>
              )
            }
            const r = row.run!
            const c = r.coverage
            const st = statusTxt(r.status)
            return (
              <button key={r.id} type="button" onClick={() => onRun(r)} className={`${s.li} text-left`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'running' ? 'animate-pulse bg-sky-400' : r.estado ? DOT[r.estado] : r.status === 'error' ? 'bg-red-400' : 'bg-gray-300'}`} />
                    {r.trigger === 'prueba' ? 'Prueba' : dia(r.day)}
                    <span className="font-normal text-gray-400">· {TRIGGER_LABEL[r.trigger]}</span>
                  </span>
                  <span className={`${s.tag} ${r.status === 'error' ? s.tagRed : r.estado === 'verde' ? s.tagGreen : r.estado === 'naranja' ? s.tagAmber : r.estado === 'rojo' ? s.tagRed : ''}`}>
                    {st || (r.estado ? ESTADO_LABEL[r.estado] : 'Terminada')}
                  </span>
                </span>
                <span className={s.liSub}>
                  {fechaHora(r.started_at)}
                  {r.finished_at ? ` · ${duracion(r.started_at, r.finished_at)}` : ''}
                  {r.status === 'running' && r.progress ? ` · ${r.progress.done} de ${r.progress.total || '?'} contactos` : ''}
                  {c ? ` · ${c.revisadas} de ${c.total} contactos revisados${c.aproximado ? ' (aprox.)' : ''}` : ''}
                  {r.metrics ? ` · ${r.metrics.incumplen} incumplen · ${r.metrics.dudosas} dudosas` : ''}
                  {r.usage?.cost_usd != null ? ` · ${usd(r.usage.cost_usd)}` : ''}
                  {r.usage?.model ? ` · ${shortModel(r.usage.model)}` : ''}
                </span>
                {r.status === 'error' && r.error && <span className="text-[12px] text-red-700">{r.error.slice(0, 220)}</span>}
                {r.status === 'ok' && c && !c.verificable && c.motivo && <span className="text-[12px] text-gray-500">{c.motivo.slice(0, 220)}</span>}
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const dia = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '')

/** La experiencia de las personas: satisfacción al entrar y al salir, resuelto, fricción, naturalidad y paso a una persona. */
function ExperienciaCard({ m }: { m: ExperienciaMetrics | null | undefined }) {
  if (!m || !m.analizadas) return null
  const tono = (t: ExperienciaMetrics['inicio']) => `${t.positivo} 🙂 · ${t.neutro} 😐 · ${t.negativo} 🙁`
  const fr = Object.entries(m.friccion).sort((a, b) => b[1] - a[1])
  const mo = Object.entries(m.motivos).sort((a, b) => b[1] - a[1])
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-4">
      <p className={s.secTitle}>Experiencia de las personas · {m.analizadas} analizadas</p>
      <div className={s.stats}>
        <div className={s.stat}>
          <strong>{m.pct_resueltas != null ? `${m.pct_resueltas}%` : '—'}</strong>
          <span>resueltas del todo</span>
        </div>
        <div className={s.stat}>
          <strong>
            {m.derivadas} <span className="text-[13px] font-normal text-gray-400">({m.pct_derivadas ?? 0}%)</span>
          </strong>
          <span>pasan a una persona</span>
        </div>
        <div className={s.stat}>
          <strong>{m.naturalidad_media ?? '—'}</strong>
          <span>naturalidad (1-5)</span>
        </div>
        <div className={s.stat}>
          <strong>{m.con_friccion}</strong>
          <span>con fricción</span>
        </div>
      </div>
      <div className="flex flex-col gap-1 text-[13px] text-gray-600">
        <p>
          <b className="text-gray-800">Al entrar:</b> {tono(m.inicio)}
        </p>
        <p>
          <b className="text-gray-800">Al salir:</b> {tono(m.final)}
          <span className="text-gray-400">
            {' '}
            · {m.mejoran} salen mejor, {m.empeoran} peor
          </span>
        </p>
        <p>
          <b className="text-gray-800">Petición:</b> {m.resueltas.si} resuelta · {m.resueltas.parcial} a medias · {m.resueltas.no} sin resolver · {m.resueltas.sin_peticion} sin petición
        </p>
        {m.roboticas > 0 && (
          <p>
            <b className="text-gray-800">Suenan a robot:</b> {m.roboticas}
          </p>
        )}
      </div>
      {fr.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-gray-400">Fricción</span>
          {fr.map(([k, v]) => (
            <span key={k} className={`${s.tag} ${s.tagAmber}`}>
              {FRICCION_LABEL[k as keyof typeof FRICCION_LABEL]} · {v}
            </span>
          ))}
        </div>
      )}
      {mo.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-gray-400">Por qué pasan a una persona</span>
          {mo.map(([k, v]) => (
            <span key={k} className={s.tag}>
              {MOTIVO_LABEL[k as keyof typeof MOTIVO_LABEL]} · {v}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Teléfono, DNI, correo y cuánto hubo, en una línea. */
function contactoLine(c: ConvReview): string {
  const a = c.actividad
  const n = (v: number, uno: string, varios: string) => (v ? `${v} ${v === 1 ? uno : varios}` : '')
  return [
    c.contacto?.nombre ? c.contacto.telefono || c.conv_id : c.fuente,
    c.contacto?.dni ? `DNI ${c.contacto.dni}` : '',
    c.contacto?.email || '',
    a ? n(a.mensajes, 'mensaje', 'mensajes') : '',
    a ? n(a.llamadas, 'llamada', 'llamadas') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Parar pide una segunda pulsación: una revisión a medias no sirve para el parte. */
function Parar({ busy, onStop, className, label }: { busy: boolean; onStop: () => void; className: string; label: string }) {
  const [armed, setArmed] = useState(0)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(0), 5000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        if (!armed) return setArmed(Date.now())
        // Un doble clic no cuenta como confirmación
        if (Date.now() - armed < 700) return
        setArmed(0)
        onStop()
      }}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3 w-3" />}
      {armed ? '¿Seguro? Pulsa otra vez' : label}
    </button>
  )
}

/** Las cifras del día: primero lo que hubo y después cómo salió la revisión. */
function Cifras({ items }: { items: { n: string | number; t: string; cls?: string }[] }) {
  return (
    // En el móvil, de dos en dos (en fila se salían del panel)
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {items.map((x) => (
        <div key={x.t} className={s.stat}>
          <strong className={x.cls}>{x.n}</strong>
          <span>{x.t}</span>
        </div>
      ))}
    </div>
  )
}

/** Cada conversación revisada, con su veredicto, la cita que lo prueba y la mejora; con filtro por veredicto. */
function ConvList({ convs, filtro, onFiltro, empty }: { convs: ConvReview[] | null; filtro: Filtro; onFiltro: (f: Filtro) => void; empty: string }) {
  const visibles = (convs || []).filter((c) => filtro === 'todas' || c.veredicto === filtro)
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className={s.secTitle}>Contacto por contacto</p>
        <div className="flex flex-wrap gap-1">
          {(['todas', 'incumple', 'dudosa', 'error', 'bien'] as Filtro[]).map((f) => (
            <button key={f} type="button" onClick={() => onFiltro(f)} className={`${s.tag} ${filtro === f ? 'bg-gray-900 text-white' : ''}`}>
              {{ todas: 'Todas', incumple: 'Incumplen', dudosa: 'Dudosas', error: 'Sin leer', bien: 'Bien' }[f]}
            </button>
          ))}
        </div>
      </div>
      {convs === null ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </p>
      ) : visibles.length ? (
        <div className={s.list}>
          {visibles.map((c) => (
            <div key={`${c.fuente}-${c.conv_id}`} className={s.li}>
              <span className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0 font-medium">
                  {c.contacto?.nombre || c.conv_id}
                  <span className="ml-1.5 text-[12px] font-normal text-gray-400">{hora(c.at)}</span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <span className={`${s.tag} ${VEREDICTO[c.veredicto].cls}`}>{VEREDICTO[c.veredicto].t}</span>
                  {c.nota && <span className={s.tag}>{c.nota}/5</span>}
                </span>
              </span>
              <span className={s.liSub}>{contactoLine(c)}</span>
              <span className="text-[13px] leading-relaxed text-gray-700">{c.motivo}</span>
              {c.hallazgos?.length
                ? c.hallazgos.map((h) => (
                    <span key={h.codigo} className="mt-1 block rounded-xl bg-gray-50 px-3 py-2 text-[12.5px] leading-relaxed text-gray-700">
                      <b className={h.resultado === 'incumple' ? 'text-red-700' : 'text-amber-700'}>
                        {h.resultado === 'incumple' ? 'Incumple' : 'Duda'} · {h.codigo}
                      </b>
                      {h.regla ? <span className="block text-gray-500">{h.regla}</span> : null}
                      {h.porque ? <span className="block">{h.porque}</span> : null}
                      {h.cita ? <span className="block italic text-gray-500">«{h.cita}»</span> : null}
                    </span>
                  ))
                : c.evidencia && (c.veredicto === 'incumple' || c.veredicto === 'dudosa') && <span className={s.liSub}>Cita: «{c.evidencia}»</span>}
              {c.verificacion && <span className={s.liSub}>{c.verificacion}</span>}
              {c.experiencia && experienciaLine(c.experiencia) && <span className={s.liSub}>Experiencia: {experienciaLine(c.experiencia)}</span>}
              {c.mejora && <span className={s.liSub}>Mejora: {c.mejora}</span>}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">{convs.length ? 'Ninguna con este filtro.' : empty}</p>
      )}
    </>
  )
}

/**
 * Vigilancia del cliente: un solo flujo que cada día cuenta TODAS las conversaciones por el
 * MCP (sin IA), las lee una a una contra las normas y saca el semáforo con reglas fijas.
 * Los socios reciben el parte cada mañana y piden el PDF por WhatsApp.
 */
export default function VigilanciaPanel({
  proyectoId,
  isAdmin,
  brainReady,
  onGoCerebro,
  onGoMcp,
  onTutorial,
  onGoNormas,
}: {
  proyectoId: string
  isAdmin: boolean
  brainReady: boolean
  onGoCerebro: () => void
  onGoMcp?: () => void
  onTutorial?: () => void
  /** Abre las normas aprobadas (en el Cerebro) */
  onGoNormas?: () => void
}) {
  const api = `/api/retencion/proyectos/${proyectoId}/vigilancia`
  const [data, setData] = useState<Data | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [runId, setRunId] = useState<string | null>(null)
  const [weekId, setWeekId] = useState<string | null>(null)
  const [convs, setConvs] = useState<ConvReview[] | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [testModel, setTestModel] = useState<string | null>(null)
  const [testLimit, setTestLimit] = useState(200)
  const [testId, setTestId] = useState<string | null>(null)
  /** Tope de gasto de la prueba en dólares (vacío = sin tope) */
  const [testBudget, setTestBudget] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setData(d as Data)
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const running = Boolean(data?.runs.some((r) => r.status === 'running'))
  const weeklyRunning = Boolean(data?.weekly.some((w) => w.status === 'running'))
  useEffect(() => {
    if (!running && !weeklyRunning) return
    const t = setInterval(() => void load(), 1500)
    return () => clearInterval(t)
  }, [running, weeklyRunning, load])

  const call = async (key: string, method: 'POST' | 'PATCH', body: unknown) => {
    setBusy(key)
    setErr('')
    try {
      const res = await fetch(api, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (d.config) setData(d as Data)
      if (!res.ok) throw new Error(d.error || 'Error')
      return d as Data & { run_id?: string; weekly_id?: string; wa_enviados?: number }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
      return null
    } finally {
      setBusy(null)
    }
  }

  const cfg = data?.config
  // Las pruebas (últimas N conversaciones) van aparte: no cuentan para el semáforo ni el parte
  const daily = (data?.runs || []).filter((r) => r.trigger !== 'prueba')
  const tests = (data?.runs || []).filter((r) => r.trigger === 'prueba')
  const shown = daily.find((r) => r.id === runId) || daily.find((r) => r.status !== 'running') || daily[0]
  const lastOk = daily.find((r) => r.status === 'ok')
  const current = data?.runs.find((r) => r.status === 'running')
  const hasData = (r: VigRun) => (r.status === 'ok' || r.status === 'stopped') && Boolean(r.metrics)
  const testShown = tests.find((r) => r.id === testId) || tests.find(hasData) || tests[0]
  const week = data?.weekly.find((w) => w.id === weekId) || data?.weekly[0]
  const mcpOk = Boolean(data?.mcp_connected.length)
  const mapping = cfg?.mapping
  const mapOk = Boolean(mapping?.sources.length)

  // Las conversaciones del día (o de la prueba) que se está viendo
  const viewing = sheet === 'estado' ? shown : sheet === 'pruebas' ? testShown : undefined
  useEffect(() => {
    if (!viewing || viewing.status === 'running') return
    let cancelled = false
    setConvs(null)
    fetch(`${api}?run=${viewing.id}`)
      .then((r) => readJson<any>(r))
      .then((d) => !cancelled && setConvs((d.convs as ConvReview[]) || []))
      .catch(() => !cancelled && setConvs([]))
    return () => {
      cancelled = true
    }
  }, [api, viewing?.id, viewing?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (day: string) => {
    const d = await call('run', 'POST', { action: 'run', day })
    if (d?.run_id) {
      setRunId(d.run_id)
      setSheet('revision')
    }
  }

  const runTest = async () => {
    const budget = Number(testBudget.replace(',', '.'))
    const d = await call('test', 'POST', {
      action: 'test',
      limit: Math.min(Math.max(testLimit || 1, 1), 1000),
      ...(testModel ? { model: testModel } : {}),
      ...(Number.isFinite(budget) && budget >= 0.01 ? { budget_usd: budget } : {}),
    })
    if (d?.run_id) {
      setTestId(d.run_id)
      setFiltro('todas')
    }
  }

  const estadoNode = lastOk?.estado
  const progress = current?.progress
  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  // En qué paso va la revisión en curso: los nodos se encienden uno detrás de otro
  const fase: VigFase | null = current ? progress?.fase ?? (progress?.total ? 'revision' : 'recuento') : null
  const step = fase ? FASE_ORDEN[fase] : -1
  const isTest = current?.trigger === 'prueba'
  const totalPct = fase ? pctTotal(fase, pct) : 0
  // Si el MCP se volvió a detectar después de la última revisión, esa revisión ya no dice cómo se cuenta ahora
  const mapNewer = Boolean(mapOk && mapping?.checked_at && lastOk && mapping.checked_at > lastOk.started_at)
  const aproximado = Boolean(mapping?.sources.some((x) => x.aproximado) || (!mapNewer && lastOk?.coverage?.aproximado))
  const waNumeros = cfg?.wa_numeros ?? []
  const waDestinos = [cfg?.wa_socios !== false ? 'Socios' : '', waNumeros.length ? `${waNumeros.length} número${waNumeros.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' + ')

  return (
    <div className={`${s.canvas} rounded-[28px]`}>
      <div className={s.topbar}>
        <span className={s.pill}>
          {running ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {isTest ? 'Prueba' : 'Revisión'} · <span className="tabular-nums">{totalPct}%</span>
              <span className="max-w-[260px] truncate text-gray-500">
                · {fase === 'revision' ? `${progress?.done ?? 0} de ${progress?.total ?? '?'} contactos` : progress?.detalle || FASES.find((f) => f.id === fase)?.t}
              </span>
              {progress?.cost_usd != null && <span className="tabular-nums text-gray-500">· {usd(progress.cost_usd)}</span>}
            </>
          ) : lastOk?.estado ? (
            <>
              <span className={`h-2 w-2 rounded-full ${DOT[lastOk.estado]}`} />
              {dia(lastOk.day)}: {ESTADO_LABEL[lastOk.estado]}
              {lastOk.coverage && (
                <span className="text-gray-400">
                  · {lastOk.coverage.revisadas} de {lastOk.coverage.total} contactos revisados
                </span>
              )}
            </>
          ) : (
            <>
              <span className="h-2 w-2 rounded-full bg-gray-300" />
              Sin revisiones todavía
            </>
          )}
        </span>
        <div className="flex items-center gap-2">
          {isAdmin && running && (
            <Parar busy={busy === 'stop'} onStop={() => void call('stop', 'POST', { action: 'stop' })} className={s.btn} label="Parar" />
          )}
          {onTutorial && (
            <button type="button" className={s.btn} onClick={onTutorial}>
              <GraduationCap className="h-3.5 w-3.5" />
              Tutorial
            </button>
          )}
          <button type="button" className={s.btn} onClick={() => setSheet(sheet === 'historial' ? null : 'historial')}>
            <History className="h-3.5 w-3.5" />
            Historial
          </button>
          {isAdmin && (
            <>
              <button type="button" className={s.btn} disabled={!mcpOk} onClick={() => setSheet(sheet === 'pruebas' ? null : 'pruebas')}>
                <FlaskConical className="h-3.5 w-3.5" />
                Pruebas
              </button>
              <button type="button" className={s.btn} disabled={running || busy === 'run' || !mcpOk} onClick={() => void run('ayer')}>
                Revisar ayer
              </button>
              <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={running || busy === 'run' || !mcpOk} onClick={() => void run('hoy')}>
                {busy === 'run' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                Revisar hoy
              </button>
            </>
          )}
        </div>
      </div>

      <div className={s.scroll}>
        <div className={`${s.map} ${s.mapVig}`}>
          <FlowNode
            icon={ScrollText}
            title="Normas"
            sub={`${data?.normas_activas ?? 0} activas · ${data?.normas_fuentes ?? 0} fuentes`}
            state={data?.normas_activas ? 'done' : 'idle'}
            onClick={() => (onGoNormas || onGoCerebro)()}
          />
          <LineWire lit={Boolean(data?.normas_activas)} />
          <FlowNode
            icon={Clock}
            title="Disparador"
            sub={current ? (isTest ? 'Prueba en marcha' : current.trigger === 'cron' ? 'Revisión de las 5:30' : 'Revisión a mano') : cfg?.enabled ? 'Cada día · 5:30' : 'Apagado'}
            state={current ? 'done' : cfg?.enabled ? 'done' : 'dim'}
            selected={sheet === 'disparador'}
            onClick={() => setSheet(sheet === 'disparador' ? null : 'disparador')}
          />
          <LineWire lit={current ? true : mapOk} />
          <FlowNode
            icon={ListChecks}
            title="Recuento"
            sub={
              current && step <= 1
                ? progress?.detalle || (step === 0 ? 'Conectando con el MCP…' : 'Contando…')
                : current
                  ? `${progress?.encontradas ?? progress?.total ?? 0} encontradas${aproximado ? ' · aprox.' : ''}`
                  : !mcpOk
                    ? 'Sin MCP'
                    : !mapOk
                      ? mapping?.problema
                        ? 'Sin verificar'
                        : 'Por detectar'
                      : lastOk?.coverage && !mapNewer
                        ? `${lastOk.coverage.total} el ${dia(lastOk.day)}${aproximado ? ' · aprox.' : ''}`
                        : mapNewer
                          ? `Listo · ${mapping!.sources.some((x) => x.por_dia) ? 'día a día' : `${mapping!.sources.length} fuente${mapping!.sources.length === 1 ? '' : 's'}`}`
                        : `${mapping!.sources.length} fuente${mapping!.sources.length === 1 ? '' : 's'}${aproximado ? ' · aprox.' : ''}`
            }
            state={current ? (step <= 1 ? 'running' : 'done') : !mcpOk ? 'error' : mapOk && !mapping?.problema ? 'done' : mapping ? 'error' : 'idle'}
            selected={sheet === 'recuento'}
            onClick={() => setSheet(sheet === 'recuento' ? null : 'recuento')}
          >
            {current && step <= 1 ? (
              <span className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 px-2 text-[13px] font-semibold tabular-nums text-sky-700">
                {progress?.encontradas ?? 0}
              </span>
            ) : undefined}
          </FlowNode>
          <LineWire lit={current ? step >= 2 : Boolean(lastOk)} />
          <FlowNode
            icon={BookOpenCheck}
            title="Revisión una a una"
            sub={
              current
                ? step < 2
                  ? 'Esperando el recuento'
                  : step === 2
                    ? `${progress?.done ?? 0} de ${progress?.total ?? '?'} contactos`
                    : `${progress?.total ?? 0} contactos`
                : `${data?.normas_activas ?? 0} normas`
            }
            state={current ? (step < 2 ? 'idle' : step === 2 ? 'running' : 'done') : lastOk ? 'done' : brainReady ? 'idle' : 'dim'}
            selected={sheet === 'revision'}
            onClick={() => setSheet(sheet === 'revision' ? null : 'revision')}
          >
            {current && step >= 2 ? <ProgressRing value={step > 2 ? 100 : pct} done={step > 2} /> : undefined}
          </FlowNode>
          <LineWire lit={current ? step >= 3 : Boolean(lastOk)} />
          <FlowNode
            icon={AlertTriangle}
            title={isTest ? 'Resultado de la prueba' : 'Estado del día'}
            sub={current ? (step === 3 ? 'Calculando…' : 'Pendiente') : estadoNode ? ESTADO_LABEL[estadoNode] : 'Pendiente'}
            state={current ? (step === 3 ? 'running' : 'idle') : estadoNode === 'rojo' ? 'error' : estadoNode ? 'done' : 'idle'}
            selected={sheet === 'estado'}
            onClick={() => setSheet(sheet === 'estado' ? null : 'estado')}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: estadoNode ? `${RING[estadoNode]}22` : '#f4f4f5' }}>
              <span className="h-4 w-4 rounded-full" style={{ background: estadoNode ? RING[estadoNode] : '#d4d4d8' }} />
            </span>
          </FlowNode>
          {/* El día se bifurca: el parte de cada mañana arriba, el informe de los lunes abajo */}
          <FanWire count={2} reverse lit={[!isTest && Boolean(cfg?.enabled && waDestinos), !isTest && Boolean(data?.weekly.length)]} />
          <div className={s.col}>
            <FlowNode
              icon={MessageCircle}
              title="WhatsApp"
              sub={
                isTest
                  ? 'No se envía en pruebas'
                  : !cfg?.enabled
                    ? 'Apagado · activa la vigilancia'
                    : waDestinos
                      ? `${waDestinos} · 8:30`
                      : 'Sin destinatarios'
              }
              state={isTest || !cfg?.enabled ? 'dim' : waDestinos ? 'done' : 'error'}
              selected={sheet === 'whatsapp'}
              onClick={() => setSheet(sheet === 'whatsapp' ? null : 'whatsapp')}
            />
            <FlowNode
              icon={Lightbulb}
              title="Semana y mejoras"
              sub={isTest ? 'No cuenta en pruebas' : weeklyRunning ? 'Escribiendo…' : week?.status === 'ok' ? `${week.output?.mejoras.length ?? 0} mejoras · lunes` : 'Los lunes'}
              state={isTest ? 'dim' : weeklyRunning ? 'running' : week?.status === 'ok' ? 'done' : 'idle'}
              selected={sheet === 'semana'}
              onClick={() => setSheet(sheet === 'semana' ? null : 'semana')}
            />
          </div>
        </div>
      </div>

      {sheet && (
        <aside className={`${ws.sheet} ${sheet === 'estado' || sheet === 'semana' || sheet === 'pruebas' || sheet === 'historial' ? ws.sheetWide : ''}`} data-sheet>
          <div className={ws.sheetHead}>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Vigilancia del cliente</p>
              <h3 className="mt-0.5 text-lg font-semibold text-gray-900">
                {
                  {
                    disparador: 'Disparador',
                    recuento: 'Recuento sin IA',
                    revision: 'Revisión una a una',
                    estado: 'Estado del día',
                    semana: 'Semana y posibles mejoras',
                    whatsapp: 'WhatsApp: a quién llega el parte',
                    pruebas: 'Pruebas y comparar modelos',
                    historial: 'Historial de revisiones y pruebas',
                  }[sheet]
                }
              </h3>
            </div>
            <button type="button" className={ws.hudBtn} onClick={() => setSheet(null)} aria-label="Cerrar">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className={ws.sheetBody}>
            {sheet === 'disparador' && cfg && (
              <>
                <p className="text-sm text-gray-600">
                  Cada día a las 5:30 se revisa el día anterior entero. A las 8:30 llega el parte por WhatsApp (a los socios y/o a los números del nodo WhatsApp) y los lunes, además, el informe de la semana.
                </p>
                <div className={ws.field}>
                  <label>Vigilancia</label>
                  <select
                    value={cfg.enabled ? '1' : '0'}
                    disabled={!isAdmin || busy === 'config'}
                    onChange={(e) => void call('config', 'PATCH', { enabled: e.target.value === '1' })}
                  >
                    <option value="1">Activada: cada día</option>
                    <option value="0">Apagada (solo a mano)</option>
                  </select>
                </div>
                <div className={ws.field}>
                  <label>Máximo de conversaciones por revisión</label>
                  <select
                    value={cfg.max_conversaciones}
                    disabled={!isAdmin || busy === 'config'}
                    onChange={(e) => void call('config', 'PATCH', { max_conversaciones: Number(e.target.value) })}
                  >
                    {[50, 100, 200, 300, 500, 1000].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[13px] text-gray-500">Cada revisión coge las conversaciones nuevas desde la anterior. Si hay más que el máximo, se leen las más recientes y el informe dice cuántas había.</p>
              </>
            )}

            {sheet === 'recuento' && (
              <>
                <p className="text-sm text-gray-600">
                  El sistema lista por el MCP todas las conversaciones y llamadas nuevas desde la revisión anterior (como mucho, las {cfg?.max_conversaciones ?? 200} más recientes), página a página y sin IA, y apunta cuántas hay. La IA solo ayuda una vez a entender qué herramienta lista y cómo; después se comprueba con una llamada real.
                </p>
                {!mcpOk ? (
                  <>
                    <p className="rounded-2xl bg-red-50 px-3 py-2 text-[13px] text-red-800">Sin MCP conectado no se pueden contar las conversaciones.</p>
                    {onGoMcp && (
                      <button type="button" className={ws.hudBtn} onClick={onGoMcp}>
                        Conectar el MCP
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {mapping?.sources.length ? (
                      <div className={s.list}>
                        {mapping.sources.map((src) => (
                          <div key={`${src.servidor}-${src.list_tool}`} className={s.li}>
                            <span className="flex items-start justify-between gap-2">
                              <span className="font-medium capitalize">{src.fuente}</span>
                              <span className={`${s.tag} ${src.aproximado ? s.tagAmber : src.date_filter || src.date_field ? s.tagGreen : s.tagRed}`}>
                                {src.aproximado ? 'aproximado' : src.por_dia ? 'día a día' : src.date_filter ? 'filtra por día' : src.date_field ? 'con fecha' : 'sin fecha'}
                              </span>
                            </span>
                            {src.aproximado && src.nota && <span className={s.liSub}>{src.nota}</span>}
                            <span className={s.liSub}>
                              Lista con «{src.list_tool}»{src.page_mode !== 'none' ? ` · por páginas de ${src.page_size}` : ''}
                              {src.detail_tool ? ` · abre cada una con «${src.detail_tool}»` : ' · la lista ya trae todo'}
                              {src.detail_follow ? ` · y lo resumido, entero con «${src.detail_follow.tool}»` : ''}
                            </span>
                            <span className={s.src}>{src.servidor}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500">{mapping ? 'No se encontró cómo listar las conversaciones.' : 'Se detecta solo en la primera revisión, o pulsa «Detectar ahora».'}</p>
                    )}
                    {mapping?.problema && (
                      <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {mapping.problema}
                      </p>
                    )}
                    {aproximado && (
                      <div className="flex flex-col gap-1.5 rounded-2xl bg-amber-50 px-3 py-3 text-[13px] text-amber-900">
                        <p className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            <b>Recuento aproximado.</b> El MCP no tiene una herramienta que liste las conversaciones y llamadas por fecha de actividad, así que se cuentan por otro camino (por ejemplo, los leads del periodo) y alguna puede quedarse fuera. Por eso el día sale como mucho en naranja.
                          </span>
                        </p>
                        <p className="pl-[22px] text-amber-800">
                          Para que sea exacto, hay que añadir al MCP del cliente <code>listar_conversaciones(desde, hasta, pagina, por_pagina)</code> y <code>listar_llamadas(desde, hasta, pagina, por_pagina)</code>, filtradas por la fecha del último mensaje o de la llamada. Después, «Volver a detectar».
                        </p>
                      </div>
                    )}
                    {mapping?.checked_at && <p className="text-[12px] text-gray-400">Comprobado {timeAgo(mapping.checked_at)}</p>}
                    {isAdmin && (
                      <button type="button" className={ws.hudBtn} disabled={busy === 'map'} onClick={() => void call('map', 'POST', { action: 'map' })}>
                        {busy === 'map' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        {mapping ? 'Volver a detectar' : 'Detectar ahora'}
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {sheet === 'revision' && (
              <>
                <p className="text-sm text-gray-600">
                  Cada conversación se abre y se lee entera, una por una, y se comprueba <b className="text-gray-800">norma por norma</b> ({data?.normas_activas ?? 0} activas). Cada una queda con su veredicto (bien, incumple o dudosa), el motivo y una nota del 1 al 5.
                </p>
                <div className={s.list}>
                  <div className={s.li}>
                    <span className="font-medium">1 · Norma por norma</span>
                    <span className={s.liSub}>La IA decide para cada norma: cumple, incumple, no aplica o duda. No juzga «a ojo».</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">2 · Sin cita no hay acusación</span>
                    <span className={s.liSub}>Todo incumplimiento trae una cita literal de la conversación. El sistema comprueba que esa cita existe de verdad; si no, queda como «dudosa».</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">3 · Segunda lectura</span>
                    <span className={s.liSub}>Otro auditor intenta demostrar que el fallo no es real. Solo si lo confirma sigue como incumplimiento.</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">4 · Experiencia de la persona</span>
                    <span className={s.liSub}>
                      En la misma lectura, aparte de las normas: cómo entra y cómo sale, si se resolvió lo que pedía, la fricción (repite, no le entienden, pide una persona, cuelga), si suena natural y cuántas pasan a una persona y por qué.
                      No cambia el color del día.
                    </span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">5 · Semáforo con reglas fijas</span>
                    <span className={s.liSub}>El color del día lo calcula el sistema con los números, no la IA.</span>
                  </div>
                </div>
                <div className={ws.field}>
                  <label>Modelo de IA que lee las conversaciones</label>
                  <ModelPicker api={api} value={cfg?.model ?? null} disabled={!isAdmin || busy === 'config' || running} onChange={(m) => void call('config', 'PATCH', { model: m })} />
                </div>
                <div className={ws.field}>
                  <label>Segunda lectura de los incumplimientos</label>
                  <select
                    value={cfg?.verificar === false ? '0' : '1'}
                    disabled={!isAdmin || busy === 'config'}
                    onChange={(e) => void call('config', 'PATCH', { verificar: e.target.value === '1' })}
                  >
                    <option value="1">Activada (recomendado): menos falsas alarmas</option>
                    <option value="0">Apagada: más barato, más falsas alarmas</option>
                  </select>
                </div>
                {isAdmin && (
                  <button type="button" className={ws.hudBtn} onClick={() => setSheet('pruebas')}>
                    <FlaskConical className="h-3.5 w-3.5" />
                    Probar modelos con las últimas conversaciones
                  </button>
                )}
                {current && fase && (
                  <div className="flex items-center gap-4 rounded-2xl bg-gray-50 p-4">
                    <ProgressRing value={totalPct} />
                    <div className="min-w-0 flex-1">
                      <p className="mb-2 text-[13px] font-medium text-gray-800">
                        {isTest ? 'Prueba en marcha' : `Revisión del ${dia(current.day)}`} · {totalPct}%
                      </p>
                      <FasesRun fase={fase} pct={pct} detalle={fase === 'revision' ? `${progress?.done ?? 0} de ${progress?.total ?? '?'}` : progress?.detalle} />
                    </div>
                  </div>
                )}
                {!brainReady && (
                  <button type="button" className={ws.hudBtn} onClick={onGoCerebro}>
                    Construir el cerebro (normas)
                  </button>
                )}
                {lastOk?.usage && (
                  <p className="text-[13px] text-gray-500">
                    Última: <b className="text-gray-800">{usd(lastOk.usage.cost_usd)}</b> · {lastOk.usage.calls} llamadas · {lastOk.usage.model}
                  </p>
                )}
                <p className="text-[13px] text-gray-500">Guarda el nombre, teléfono y DNI de quien aparece en cada revisión: solo los ven administradores y socios.</p>
              </>
            )}

            {sheet === 'estado' && (
              <>
                {daily.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {daily.slice(0, 14).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRunId(r.id)}
                        className={`${s.tag} ${shown?.id === r.id ? 'bg-gray-900 text-white' : ''} inline-flex items-center gap-1.5`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${r.estado ? DOT[r.estado] : r.status === 'running' ? 'bg-sky-400' : 'bg-gray-300'}`} />
                        {dia(r.day)}
                        {r.status === 'running' ? ' · en curso' : r.status === 'error' ? ' · falló' : r.status === 'stopped' ? ' · parada' : ''}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500">Todavía no hay revisiones. Pulsa «Revisar hoy».</p>
                )}
                {shown && (shown.status === 'error' || shown.status === 'stopped') && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900">{shown.status === 'stopped' ? 'No terminó: se paró a mitad' : 'No terminó: falló'}</p>
                      <p className="text-[13px] text-gray-600">{shown.error || 'Sin más detalle.'}</p>
                      {shown.progress?.total ? (
                        <p className="text-[13px] text-gray-500">
                          Llegó a leer {shown.progress.done} de {shown.progress.total} contactos.
                        </p>
                      ) : null}
                    </div>
                    {isAdmin && (
                      <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={running || busy === 'run' || !mcpOk} onClick={() => void run(shown.day)}>
                        {busy === 'run' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Revisar de nuevo
                      </button>
                    )}
                  </div>
                )}
                {shown && shown.status === 'stopped' && convs?.length ? <ConvList convs={convs} filtro={filtro} onFiltro={setFiltro} empty="" /> : null}
                {shown && shown.status === 'ok' && shown.estado && (
                  <>
                    <div className="flex items-start gap-3 rounded-2xl border border-gray-100 bg-white p-4">
                      <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: RING[shown.estado] }} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-900">
                          {ESTADO_LABEL[shown.estado]} · {dia(shown.day)}
                        </p>
                        <p className="text-[13px] text-gray-600">{shown.razones.join(' · ')}</p>
                      </div>
                      {/* El del día lleva nombres y DNI: solo administradores */}
                      {isAdmin && (
                        <a href={`${api}?pdf=dia:${shown.id}`} target="_blank" rel="noreferrer" className={ws.hudBtn}>
                          <Download className="h-3.5 w-3.5" /> PDF
                        </a>
                      )}
                    </div>
                    {shown.coverage && (
                      <>
                        <p className={s.secTitle}>Lo que hubo</p>
                        <Cifras
                          items={[
                            { n: shown.coverage.total, t: 'contactos con actividad' },
                            { n: shown.metrics?.actividad?.conversaciones ?? '—', t: 'conversaciones' },
                            { n: shown.metrics?.actividad?.mensajes ?? '—', t: 'mensajes' },
                            { n: shown.metrics?.actividad?.llamadas ?? '—', t: 'llamadas' },
                          ]}
                        />
                        <p className={s.secTitle}>Cómo salió la revisión</p>
                        <Cifras
                          items={[
                            { n: `${shown.coverage.revisadas} de ${shown.coverage.total}`, t: 'contactos revisados' },
                            { n: shown.metrics?.bien ?? 0, t: 'bien' },
                            { n: shown.metrics?.incumplen ?? 0, t: 'incumplen', cls: shown.metrics?.incumplen ? 'text-red-700' : '' },
                            { n: shown.metrics?.dudosas ?? 0, t: 'dudosas', cls: shown.metrics?.dudosas ? 'text-amber-700' : '' },
                            { n: shown.coverage.sin_leer, t: 'sin revisar', cls: shown.coverage.sin_leer ? 'text-amber-700' : '' },
                            { n: shown.metrics?.nota_media ?? '—', t: 'nota media (1-5)' },
                          ]}
                        />
                        <p className="text-[13px] text-gray-500">
                          {shown.metrics?.normas_comprobadas ?? 0} normas comprobadas · {shown.metrics?.incidencias_abiertas ?? 0} incidencias abiertas
                          {shown.usage
                            ? ` · coste ${usd(shown.usage.cost_usd)}${shown.usage.cost_usd != null && shown.coverage.revisadas ? ` (${usd(shown.usage.cost_usd / shown.coverage.revisadas)} por contacto)` : ''}`
                            : ''}
                        </p>
                        <p className="text-[13px] text-gray-500">
                          Tickets sin resolver ahora: <b className="text-gray-800">{data?.tickets_ahora?.length ?? 0}</b>
                          {(data?.tickets_ahora || []).slice(0, 5).map((t) => (
                            <a key={t.id} href={`/tickets/${t.id}`} className="ml-2 underline decoration-gray-300 underline-offset-2 hover:text-gray-900">
                              {t.titulo} ({t.estado === 'in_progress' ? 'en curso' : 'abierto'})
                            </a>
                          ))}
                        </p>
                      </>
                    )}
                    <ExperienciaCard m={shown.metrics?.experiencia} />
                    {shown.coverage?.desde && shown.coverage.hasta && (
                      <p className="text-[13px] text-gray-500">
                        Conversaciones nuevas del {fechaHora(shown.coverage.desde)} al {fechaHora(shown.coverage.hasta)}
                        {shown.coverage.recortado ? ` · había ${shown.coverage.encontradas}: se han leído las ${shown.coverage.total} más recientes` : ''}
                      </p>
                    )}
                    {shown.coverage && !shown.coverage.verificable && (
                      <p className="flex items-start gap-2 rounded-2xl bg-gray-100 px-3 py-2 text-[13px] text-gray-700">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {shown.coverage.motivo}
                      </p>
                    )}
                    <ConvList convs={convs} filtro={filtro} onFiltro={setFiltro} empty="No hubo conversaciones en el día." />
                  </>
                )}
              </>
            )}

            {sheet === 'semana' && (
              <>
                <p className="text-sm text-gray-600">
                  Los lunes se revisa la semana entera: números frente a la anterior, qué ha fallado, la calidad, lo que funciona y las posibles mejoras, ordenadas por impacto. Las que son normas nuevas entran en «Normas», dentro del Cerebro.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {data?.weekly.slice(0, 8).map((w) => (
                    <button key={w.id} type="button" onClick={() => setWeekId(w.id)} className={`${s.tag} ${week?.id === w.id ? 'bg-gray-900 text-white' : ''}`}>
                      Semana del {dia(w.week_start)}
                      {w.status === 'running' ? ' · escribiendo' : w.status === 'error' ? ' · falló' : ''}
                    </button>
                  ))}
                  {isAdmin && (
                    <button type="button" className={ws.hudBtn} disabled={weeklyRunning || busy === 'weekly'} onClick={() => void call('weekly', 'POST', { action: 'weekly' })}>
                      {busy === 'weekly' || weeklyRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                      Hacer el de la semana pasada
                    </button>
                  )}
                </div>
                {week?.status === 'error' && <p className="text-sm text-red-700">{week.error}</p>}
                {week?.status === 'ok' && week.output && (
                  <>
                    <div className="flex items-start gap-3 rounded-2xl border border-gray-100 bg-white p-4">
                      <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: RING[week.output.estado] }} />
                      <p className="min-w-0 flex-1 text-sm leading-relaxed text-gray-700">{week.output.resumen}</p>
                      <a href={`${api}?pdf=semana:${week.id}`} target="_blank" rel="noreferrer" className={ws.hudBtn}>
                        <Download className="h-3.5 w-3.5" /> PDF
                      </a>
                    </div>
                    <div className={s.stats}>
                      {Object.entries(week.output.numeros)
                        .slice(0, 8)
                        .map(([k, v]) => (
                          <div key={k} className={s.stat}>
                            <strong>{String(v).split(' (')[0]}</strong>
                            <span>{k.replace(/_/g, ' ')}</span>
                          </div>
                        ))}
                    </div>
                    <p className={s.secTitle}>Posibles mejoras · {week.output.mejoras.length}</p>
                    <div className={s.list}>
                      {week.output.mejoras.map((m, i) => (
                        <div key={i} className={s.li}>
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-medium">{m.titulo}</span>
                            <span className="flex shrink-0 gap-1">
                              <span className={`${s.tag} ${m.impacto === 'alta' ? s.tagGreen : ''}`}>impacto {m.impacto}</span>
                              <span className={s.tag}>esfuerzo {m.esfuerzo}</span>
                            </span>
                          </span>
                          <span className="whitespace-pre-wrap text-[13px] leading-relaxed text-gray-700">{m.detalle}</span>
                          {m.norma_propuesta && <span className={s.liSub}>Norma propuesta (en Normas): {m.norma_propuesta}</span>}
                          {m.conversaciones.length > 0 && <span className={s.src}>{m.conversaciones.join(' · ')}</span>}
                        </div>
                      ))}
                    </div>
                    {[
                      ['Qué ha fallado', week.output.fallos],
                      ['Calidad', week.output.calidad],
                      ['Lo que funciona', week.output.bien],
                      ['Próximos pasos', week.output.proximos_pasos],
                    ].map(([t, list]) =>
                      (list as string[]).length ? (
                        <div key={t as string}>
                          <p className={s.secTitle}>{t as string}</p>
                          <div className={s.list}>
                            {(list as string[]).map((x, i) => (
                              <div key={i} className={s.li}>
                                {x}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null
                    )}
                  </>
                )}
                {!data?.weekly.length && <p className="text-sm text-gray-500">Todavía no hay informes semanales.</p>}
              </>
            )}

            {sheet === 'whatsapp' && (
              <>
                {cfg && !cfg.enabled && (
                  <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 px-3 py-3 text-[13px] text-amber-900">
                    <p>
                      Está apagado porque <b>la vigilancia diaria no está activada</b>: el parte de WhatsApp sale de ella, así que sin vigilancia no hay parte. Actívala y mañana a las 8:30 llegará el primero.
                    </p>
                    {isAdmin && (
                      <button type="button" className={ws.hudBtn} disabled={busy === 'config'} onClick={() => void call('config', 'PATCH', { enabled: true })}>
                        {busy === 'config' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Activar la vigilancia
                      </button>
                    )}
                  </div>
                )}
                {cfg && (
                  <WaDestinos
                    cfg={cfg}
                    isAdmin={isAdmin}
                    busy={busy}
                    onPatch={(patch) => call('config', 'PATCH', patch)}
                    onTest={() => call('wa_test', 'POST', { action: 'wa_test' })}
                  />
                )}
                <p className="text-sm text-gray-600">
                  Cada mañana a las 8:30 los socios (si está activado) reciben un solo mensaje con el semáforo de todos los clientes con vigilancia. Los números de arriba reciben solo la línea de este cliente. Así queda:
                </p>
                <pre className="whitespace-pre-wrap rounded-2xl bg-gray-50 p-3 text-[12px] leading-relaxed text-gray-700">
                  {`Vigilancia · lunes 30 nov\n\n🟢 Vicente: 47 de 47 contactos revisados · 0 incumplen · 0 dudosas · 6 normas · 91% resueltas · 4 a una persona\n🟠 Clínica: 31 de 31 contactos revisados · 2 incumplen · 1 dudosa · 6 normas · 74% resueltas · 9 a una persona\n\nPregúntame lo que quieras: «dudosas Vicente», «qué ha incumplido Clínica» o «qué pasó con» un nombre.\nCon «informe Vicente» te mando el PDF con todo lo revisado.`}
                </pre>
                <p className="text-[13px] text-gray-500">
                  El PDF solo se manda si se pide por WhatsApp: «informe {'<cliente>'}» manda el del día (con una ficha por caso y todos los contactos) y «mejoras {'<cliente>'}» el de la semana. Los socios pueden además preguntar por cualquier caso (quién, qué pasó, qué norma y la frase). Preguntar y pedir el PDF solo funciona desde el móvil de un socio, porque llevan nombres y DNI; los números añadidos aquí solo reciben el parte, sin datos personales. El mensaje de los socios se ajusta en Avisos («Vigilancia de los clientes»).
                </p>
              </>
            )}

            {sheet === 'historial' && (
              <Historial
                runs={data?.runs || []}
                weekly={data?.weekly || []}
                onRun={(r) => {
                  if (r.trigger === 'prueba') {
                    setTestId(r.id)
                    setFiltro('todas')
                    setSheet('pruebas')
                  } else {
                    setRunId(r.id)
                    setFiltro('todas')
                    setSheet('estado')
                  }
                }}
                onWeek={(id) => {
                  setWeekId(id)
                  setSheet('semana')
                }}
              />
            )}

            {sheet === 'pruebas' && (
              <>
                <p className="text-sm text-gray-600">
                  Lee las últimas conversaciones y llamadas del cliente (de los últimos 90 días) con el modelo que elijas. <b className="text-gray-800">No cambia el semáforo, ni el parte, ni la semana</b>: es solo para comparar modelos. Pruébalos con la misma cantidad y mira cuál detecta mejor y cuánto cuesta.
                </p>
                {current && (
                  <div className="flex flex-col gap-3 rounded-2xl bg-gray-900 p-4 text-white">
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-white/50">Gastado ahora mismo</p>
                        <p className="text-3xl font-semibold tabular-nums tracking-tight">{usd(progress?.cost_usd ?? 0)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-white/50">Leídas</p>
                        <p className="text-xl font-semibold tabular-nums">
                          {progress?.done ?? 0}/{progress?.total ?? '?'}
                        </p>
                      </div>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                      <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${totalPct}%` }} />
                    </div>
                    {fase && <FasesRun dark fase={fase} pct={pct} detalle={fase === 'revision' ? undefined : progress?.detalle} />}
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[12px] text-white/60">
                        {progress && progress.done >= 3 && progress.total && progress.cost_usd != null
                          ? `Saldrá por unos ${usd((progress.cost_usd / progress.done) * progress.total)} en total`
                          : 'Calculando lo que costará…'}
                      </p>
                      {isAdmin && (
                        <Parar
                          busy={busy === 'stop'}
                          onStop={() => void call('stop', 'POST', { action: 'stop' })}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-medium text-gray-900 disabled:opacity-50"
                          label="Parar ahora"
                        />
                      )}
                    </div>
                    <p className="text-[12px] text-white/50">Al parar se guarda lo leído hasta ese momento y se puede ver abajo.</p>
                  </div>
                )}
                {isAdmin && (
                  <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-3">
                    <div className={ws.field}>
                      <label>Modelo a probar</label>
                      <ModelPicker api={api} value={testModel} disabled={Boolean(current)} onChange={setTestModel} />
                    </div>
                    <div className={ws.field}>
                      <label>Cuántas conversaciones leer (las más recientes)</label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        inputMode="numeric"
                        value={testLimit || ''}
                        disabled={Boolean(current)}
                        onChange={(e) => setTestLimit(Math.min(1000, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                        placeholder="200"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[10, 20, 50, 100, 200, 500, 1000].map((n) => (
                          <button key={n} type="button" disabled={Boolean(current)} onClick={() => setTestLimit(n)} className={`${s.tag} ${testLimit === n ? 'bg-gray-900 text-white' : ''}`}>
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className={ws.field}>
                      <label>Parar sola si gasta más de (dólares, opcional)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={testBudget}
                        disabled={Boolean(current)}
                        onChange={(e) => setTestBudget(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 7))}
                        placeholder="Sin tope. Por ejemplo: 1,50"
                      />
                    </div>
                    <button
                      type="button"
                      className={`${s.btn} ${s.btnDark} justify-center`}
                      disabled={Boolean(current) || busy === 'test' || !mcpOk}
                      onClick={() => void runTest()}
                    >
                      {busy === 'test' || current ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
                      {current ? `Leyendo ${progress?.done ?? 0}/${progress?.total ?? '?'}…` : 'Lanzar la prueba'}
                    </button>
                    {!mcpOk && <p className="text-[13px] text-amber-800">Sin MCP conectado no hay conversaciones que leer.</p>}
                  </div>
                )}
                {tests.length > 0 && (
                  <>
                    <p className={s.secTitle}>Pruebas hechas · {tests.length}</p>
                    <div className={s.list}>
                      {tests.slice(0, 12).map((r) => {
                        const secs = r.finished_at ? Math.max(1, Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 1000)) : null
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setTestId(r.id)
                              setFiltro('todas')
                            }}
                            className={`${s.li} text-left ${testShown?.id === r.id ? 'ring-2 ring-gray-900' : ''}`}
                          >
                            <span className="flex items-start justify-between gap-2">
                              <span className="font-medium">{r.usage?.model ? shortModel(r.usage.model) : 'Modelo por defecto'}</span>
                              <span className="text-[12px] text-gray-400">{fechaHora(r.started_at)}</span>
                            </span>
                            {r.status === 'running' ? (
                              <span className={s.liSub}>Leyendo {r.progress?.done ?? 0}/{r.progress?.total ?? '?'}…</span>
                            ) : hasData(r) ? (
                              <span className="flex flex-wrap gap-1">
                                {r.status === 'stopped' && <span className={`${s.tag} ${s.tagAmber}`}>parada a medias</span>}
                                <span className={s.tag}>{r.metrics?.revisadas ?? 0} de {r.metrics?.conversaciones ?? 0} contactos</span>
                                <span className={`${s.tag} ${r.metrics?.incumplen ? s.tagRed : ''}`}>{r.metrics?.incumplen ?? 0} incumplen</span>
                                <span className={`${s.tag} ${r.metrics?.dudosas ? s.tagAmber : ''}`}>{r.metrics?.dudosas ?? 0} dudosas</span>
                                <span className={s.tag}>nota {r.metrics?.nota_media ?? '—'}</span>
                                {r.metrics?.experiencia && (
                                  <>
                                    <span className={s.tag}>{r.metrics.experiencia.pct_resueltas != null ? `${r.metrics.experiencia.pct_resueltas}% resueltas` : 'resueltas —'}</span>
                                    <span className={s.tag}>{r.metrics.experiencia.derivadas} a persona</span>
                                    <span className={s.tag}>natural. {r.metrics.experiencia.naturalidad_media ?? '—'}</span>
                                  </>
                                )}
                                <span className={s.tag}>{r.usage ? usd(r.usage.cost_usd) : '—'}</span>
                                {secs != null && <span className={s.tag}>{secs >= 120 ? `${Math.round(secs / 60)} min` : `${secs} s`}</span>}
                              </span>
                            ) : (
                              <span className={s.liSub}>{r.error || (r.status === 'stopped' ? 'Se paró antes de terminar.' : 'Falló.')}</span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
                {testShown && hasData(testShown) && (
                  <>
                    {testShown.status === 'stopped' && testShown.error && <p className="text-[13px] text-amber-800">{testShown.error}</p>}
                    <ExperienciaCard m={testShown.metrics?.experiencia} />
                    {testShown.coverage?.recortado && (
                      <p className="text-[13px] text-gray-500">Había {testShown.coverage.encontradas} en los últimos 90 días: se han leído las {testShown.coverage.total} más recientes.</p>
                    )}
                    <ConvList convs={convs} filtro={filtro} onFiltro={setFiltro} empty="No había conversaciones que leer." />
                  </>
                )}
                {!tests.length && <p className="text-sm text-gray-500">Todavía no has hecho ninguna prueba.</p>}
              </>
            )}

            {err && <p className="text-sm text-red-700">{err}</p>}
          </div>
        </aside>
      )}
    </div>
  )
}
