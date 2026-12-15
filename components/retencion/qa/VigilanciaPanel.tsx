import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BookOpenCheck, Clock, Download, FlaskConical, GraduationCap, History, Lightbulb, ListChecks, Loader2, MessageCircle, Play, RefreshCw, ScrollText, Settings2, Shapes, Square, X } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { FanWire, FlowNode, LineWire, ProgressRing, timeAgo } from './FlowBits'
import { usd } from './BrainPanel'
import ModelPicker, { shortModel } from './ModelPicker'
import { AFondo, ExamenRevisorCard, ParaHacer } from './Revision'
import { ESTADO_LABEL, type ConvReview, type Estado, type ExamenRevisor, type TicketAbierto, type VigConfig, type VigFase, type VigRun, type VigWeekly } from '@/lib/retencion/vigilancia/types'
import { experienciaLine } from '@/lib/retencion/vigilancia/experiencia'
import { opcionesDeMejora } from '@/lib/retencion/vigilancia/acciones'
import CopiarRegistro from './CopiarRegistro'
import CincoPreguntas, { type Semana } from './CincoPreguntas'
import { AvisoCorreccion, CorregirConv, type AccionesCorreccion } from './Correccion'
import type { SugerenciaNorma } from '@/lib/retencion/vigilancia/correcciones'
import { DIAS_LETRA, DIAS_NOMBRE, type VigPrograma } from '@/lib/retencion/vigilancia/programa'
import TiposConsulta from './TiposConsulta'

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
  experiencia_semana?: Semana | null
  /** El último examen del revisor */
  examen_revisor?: ExamenRevisor | null
  /** Cuándo se manda el parte (igual para todos los clientes) */
  programa?: VigPrograma
  programa_texto?: string
  proximo_parte?: { dia: string; hora: string } | null
  /** Qué números pueden contestar al agente (socios y equipo) y cuáles solo reciben el parte */
  wa_numeros_info?: { numero: string; puede_preguntar: boolean }[]
}
type Sheet = 'disparador' | 'recuento' | 'revision' | 'estado' | 'semana' | 'tipos' | 'whatsapp' | 'pruebas' | 'historial' | null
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
  info,
}: {
  cfg: VigConfig
  isAdmin: boolean
  busy: string | null
  onPatch: (patch: Partial<Pick<VigConfig, 'wa_socios' | 'wa_numeros'>>) => Promise<unknown>
  onTest: () => Promise<{ wa_enviados?: number; wa_fallos?: { numero: string; error: string }[] } | null>
  info?: { numero: string; puede_preguntar: boolean }[]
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
    if (!r) return
    const fallos = r.wa_fallos || []
    const ok = r.wa_enviados ?? 0
    setAviso(
      fallos.length
        ? `${ok ? `Enviado a ${ok}. ` : ''}No se pudo mandar a ${fallos.map((x) => `+${x.numero} (${x.error.slice(0, 80)})`).join(', ')}. Revisa el número (con prefijo de país) y que WhatsApp esté conectado.`
        : `Enviado a ${ok} número${ok === 1 ? '' : 's'}. Si no llega, revisa el número (con prefijo de país).`
    )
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
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${info?.find((x) => x.numero === n)?.puede_preguntar ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-200 text-gray-600'}`}>
                  {info?.find((x) => x.numero === n)?.puede_preguntar ? 'Puede pedir informes' : 'Solo recibe'}
                </span>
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

/** Cuándo se manda el parte: cada día, días concretos o cada N días, y a qué hora. Vale para todos los clientes. */
function ProgramaParte({
  programa,
  proximo,
  isAdmin,
  busy,
  onSave,
}: {
  programa: VigPrograma
  proximo?: { dia: string; hora: string } | null
  isAdmin: boolean
  busy: boolean
  onSave: (patch: Partial<VigPrograma>) => Promise<unknown>
}) {
  const disabled = !isAdmin || busy
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())
  const cuando = (dia: string) => {
    const manana = new Date(Date.parse(`${hoy}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
    if (dia === hoy) return 'hoy'
    if (dia === manana) return 'mañana'
    return new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
  }
  const toggleDia = (d: number) => {
    const next = programa.parte_dias.includes(d) ? programa.parte_dias.filter((x) => x !== d) : [...programa.parte_dias, d].sort((a, b) => a - b)
    if (next.length) void onSave({ parte_dias: next })
  }
  const MODOS: { id: VigPrograma['parte_modo']; t: string }[] = [
    { id: 'diaria', t: 'Cada día' },
    { id: 'dias', t: 'Días concretos' },
    { id: 'cada_n', t: 'Cada varios días' },
  ]
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5" data-tour="programa-parte">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-medium text-gray-900">¿Cuándo se envía el parte?</span>
          <span className="block text-[12px] text-gray-500">Es el mismo para todos los clientes. Apagado, se sigue revisando pero no se manda nada.</span>
        </span>
        <input
          type="checkbox"
          className="h-4 w-4 accent-emerald-600"
          checked={programa.parte_activo}
          disabled={disabled}
          onChange={(e) => void onSave({ parte_activo: e.target.checked })}
        />
      </label>
      {programa.parte_activo && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {MODOS.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={disabled}
                onClick={() => void onSave({ parte_modo: m.id })}
                className={`${s.tag} ${programa.parte_modo === m.id ? '!bg-gray-900 !text-white' : ''}`}
              >
                {m.t}
              </button>
            ))}
          </div>
          {programa.parte_modo === 'dias' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {DIAS_LETRA.map((l, i) => (
                <button
                  key={l}
                  type="button"
                  title={DIAS_NOMBRE[i]}
                  aria-label={DIAS_NOMBRE[i]}
                  aria-pressed={programa.parte_dias.includes(i + 1)}
                  disabled={disabled}
                  onClick={() => toggleDia(i + 1)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-[13px] font-medium ring-1 ring-black/5 ${
                    programa.parte_dias.includes(i + 1) ? 'bg-emerald-600 text-white' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {l}
                </button>
              ))}
              <button type="button" disabled={disabled} className="ml-1 text-[12px] text-gray-500 underline" onClick={() => void onSave({ parte_dias: [1, 2, 3, 4, 5] })}>
                Solo laborables
              </button>
            </div>
          )}
          {programa.parte_modo === 'cada_n' && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              Cada
              <input
                type="number"
                min={2}
                max={30}
                defaultValue={programa.parte_cada}
                key={programa.parte_cada}
                disabled={disabled}
                onBlur={(e) => {
                  const n = Math.min(30, Math.max(2, Math.round(Number(e.target.value)) || 2))
                  if (n !== programa.parte_cada) void onSave({ parte_cada: n })
                }}
                className="w-16 rounded-xl border border-gray-200 px-3 py-2 text-center text-sm outline-none focus:border-gray-400"
              />
              días, empezando hoy
            </label>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <span className="whitespace-nowrap">A las</span>
            <input
              type="time"
              min="06:00"
              defaultValue={programa.parte_hora}
              key={programa.parte_hora}
              disabled={disabled}
              onBlur={(e) => e.target.value && e.target.value !== programa.parte_hora && void onSave({ parte_hora: e.target.value })}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-gray-400"
            />
            <span className="text-[12px] text-gray-400">(hora de Madrid, desde las 6:00)</span>
          </label>
        </>
      )}
      <div className="flex flex-col gap-2 border-t border-gray-100 pt-3">
        <label className="flex items-center gap-2 text-sm text-gray-700">
          El informe de la semana se escribe el
          <select
            value={programa.semanal_dia}
            disabled={disabled}
            onChange={(e) => void onSave({ semanal_dia: Number(e.target.value) })}
            className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400"
          >
            {DIAS_NOMBRE.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[12px] text-gray-500">
          {programa.parte_activo
            ? proximo
              ? `Próximo parte: ${cuando(proximo.dia)} a las ${proximo.hora}.`
              : 'No hay próximo parte.'
            : 'El parte está apagado: no se manda nada hasta que lo actives.'}{' '}
          La revisión del día anterior empieza sola a las 5:30; el parte sale a la hora elegida con lo que ya esté revisado (espera hasta 90 minutos si aún sigue revisando).
          {programa.parte_activo && programa.parte_modo !== 'diaria' && ' Si pasan varios días entre un parte y el siguiente, el mensaje trae además cómo salió cada día intermedio.'}
        </p>
      </div>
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
          <button key={k} type="button" onClick={() => setF(k)} className={`${s.tag} ${f === k ? '!bg-gray-900 !text-white' : ''}`}>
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

/** «Qué hacer» cuando algo va mal: opciones concretas sacadas de lo ya revisado (sin gastar IA). */
function QueHacer({ run, convs }: { run: VigRun; convs: ConvReview[] | null }) {
  if (run.status === 'ok' && run.estado === 'verde') return null
  const ops = opcionesDeMejora(run, convs || [], 5)
  if (!ops.length) return null
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="inline-flex items-center gap-2 text-sm font-medium text-gray-900">
        <Lightbulb className="h-4 w-4 text-amber-500" />
        Qué hacer
      </p>
      <ul className="flex flex-col gap-1.5">
        {ops.map((o, i) => (
          <li key={i} className="rounded-xl bg-gray-50 px-3 py-2 text-[13px] text-gray-700">
            {o}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Ejemplo de cómo llega el mensaje de un cliente */
const EJEMPLO_WA = `🟠 Clínica Ejemplo
Lunes 30 de noviembre

Hay cosas que mirar. La IA atendió a 31 personas:
✅ 28 bien
❌ 2 con algún fallo
🤔 1 que no tengo claras

Lo que más falla
1. Da el precio antes de preguntar qué necesita → 2 personas

Qué hacer
• Que pregunte primero qué tratamiento busca

Cómo se fue la gente
• Consiguió lo que buscaba el 74 %
• 9 acabaron hablando con alguien del equipo

👉 «fallos Clínica» te los enseño uno a uno. Si alguno está bien, dímelo y aprendo.
📄 «informe Clínica» te mando el PDF.`

const ORIGEN_WA: Record<'parte' | 'manual' | 'prueba', string> = { parte: 'El parte de la mañana', manual: 'Al terminar una revisión a mano', prueba: 'Al terminar una prueba' }

/** Lo que listó el recuento en una ejecución: cuántas de cada fuente (conversaciones, llamadas…) y qué quedó sin contar. */
function RecuentoSalida({ run }: { run: VigRun }) {
  const c = run.coverage
  const a = run.metrics?.actividad
  if (!c) return <p className="rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">Esta ejecución no llegó a contar nada{run.error ? `: ${run.error.slice(0, 200)}` : '.'}</p>
  const fuentes = run.nodos?.recuento?.fuentes?.length
    ? run.nodos.recuento.fuentes
    : Object.entries(c.por_fuente || {}).map(([fuente, encontradas]) => ({ fuente, herramienta: '', encontradas, modo: '' }))
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="text-sm font-medium text-gray-900">Lo que listó esta ejecución</p>
      {fuentes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {fuentes.map((f) => (
            <div key={f.fuente} className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 py-2 text-[13px]">
              <span className="min-w-0">
                <span className="font-medium capitalize text-gray-900">{f.fuente}</span>
                {f.herramienta && <span className="block truncate text-[11px] text-gray-400">con «{f.herramienta}»{f.modo ? ` · ${f.modo}` : ''}</span>}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-gray-900">{f.encontradas}</span>
            </div>
          ))}
        </div>
      )}
      <Cifras
        items={[
          { n: c.total, t: 'contactos con actividad' },
          { n: a?.conversaciones ?? '—', t: 'conversaciones' },
          { n: a?.mensajes ?? '—', t: 'mensajes' },
          { n: a?.llamadas ?? '—', t: 'llamadas' },
        ]}
      />
      <p className="text-[12px] text-gray-500">
        Una persona puede tener a la vez conversaciones, mensajes y llamadas: se lista cada fuente por separado y, de cada contacto, se cuenta todo lo que hizo en el periodo.
        {c.desde && c.hasta ? ` Periodo: del ${fechaHora(c.desde)} al ${fechaHora(c.hasta)}.` : ''}
        {c.recortado ? ` Había ${c.encontradas}: se leyeron las ${c.total} más recientes.` : ''}
        {c.sin_conversacion ? ` ${c.sin_conversacion} teléfonos sin ninguna conversación (aviso vacío de WhatsApp) no cuentan.` : ''}
      </p>
      {!!run.nodos?.recuento?.sin_contar?.length && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            El MCP tiene herramientas que parecen listar más cosas y no se están contando: <b>{run.nodos.recuento.sin_contar.join(', ')}</b>. Pulsa «Volver a detectar» abajo para que el sistema las revise.
          </span>
        </p>
      )}
    </div>
  )
}

/** Lo que revisó el nodo «Revisión una a una» en una ejecución: con qué normas y cómo salió. */
function RevisionSalida({ run }: { run: VigRun }) {
  const r = run.nodos?.revision
  const m = run.metrics
  const c = run.coverage
  if (!c) return <p className="rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">Esta ejecución no llegó a revisar nada.</p>
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="text-sm font-medium text-gray-900">Lo que revisó esta ejecución</p>
      <Cifras
        items={[
          { n: `${c.revisadas} de ${c.total}`, t: 'contactos revisados' },
          { n: m?.bien ?? 0, t: 'bien' },
          { n: m?.incumplen ?? 0, t: 'incumplen', cls: m?.incumplen ? 'text-red-700' : '' },
          { n: m?.dudosas ?? 0, t: 'dudosas', cls: m?.dudosas ? 'text-amber-700' : '' },
        ]}
      />
      <p className="text-[12px] text-gray-500">
        {r ? `Modelo ${shortModel(r.modelo)} · segunda lectura de los incumplimientos ${r.verificar ? 'activada' : 'desactivada'}` : 'De esta ejecución no se guardó con qué normas se revisó.'}
        {run.usage?.cost_usd != null ? ` · coste ${usd(run.usage.cost_usd)}` : ''}
      </p>
      {r?.manual !== undefined && (
        <p className="flex items-start gap-1.5 text-[12px] text-gray-500">
          <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${r.manual.length ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          {r.manual.length ? `Se comparó con su prompt de ese momento (${r.manual.join(', ')}).` : 'Su MCP no deja leer el prompt: no se pudo comprobar si la IA hizo lo que tiene mandado.'}
        </p>
      )}
      {r && r.base_conocimiento !== undefined && (
        <p className="flex items-start gap-1.5 text-[12px] text-gray-500">
          <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${r.base_conocimiento ? 'bg-emerald-500' : 'bg-gray-300'}`} />
          {r.base_conocimiento
            ? `Los datos que dio el agente (precios, horarios…) se comprobaron con su base de conocimiento (${r.base_conocimiento}). Lo que no cuadra sale en «dudosas».`
            : 'Su MCP no deja consultar la base de conocimiento: los datos que da el agente no se pueden comprobar.'}
        </p>
      )}
      {r && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[12px] font-medium text-gray-700">Normas con las que se revisó ({r.normas.length})</p>
          {r.normas.map((n) => (
            <div key={n.code} className="rounded-xl bg-gray-50 px-3 py-2 text-[12px] text-gray-700">
              <span className="font-medium text-gray-900">{n.code}</span> <span className="text-gray-400">· {n.gravedad}</span>
              <span className="block">{n.regla}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Lo que mandó el nodo WhatsApp en una ejecución (o por qué no mandó nada). */
function WhatsAppSalida({ run }: { run: VigRun }) {
  const w = run.nodos?.whatsapp
  if (!w) {
    return (
      <p className="rounded-2xl bg-gray-50 px-3 py-2 text-[13px] text-gray-600">
        {run.status !== 'ok' ? 'Esta ejecución no terminó bien, así que no se mandó nada.' : run.trigger === 'cron' ? 'No consta que el parte de esta ejecución se enviara (puede ser anterior a que se guardara).' : 'No consta ningún envío de esta ejecución.'}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="text-sm font-medium text-gray-900">{ORIGEN_WA[w.origen]}</p>
      <p className="text-[12px] text-gray-500">
        {fechaHora(w.cuando)} · {w.destinos.length ? w.destinos.join(' + ') : 'sin destinatarios'}
      </p>
      {w.omitido && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">No se mandó: {w.omitido}</p>}
      {!!w.fallos?.length && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-[12px] text-red-800">
          No llegó a {w.fallos.map((f) => `+${f.numero} (${f.error.slice(0, 80)})`).join(', ')}.
        </p>
      )}
      {w.texto && <pre className="whitespace-pre-wrap rounded-2xl bg-gray-50 p-3 text-[12px] leading-relaxed text-gray-700">{w.texto}</pre>}
    </div>
  )
}

/** Cómo empezó y cuánto tardó una ejecución. */
function DisparadorSalida({ run }: { run: VigRun }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="text-sm font-medium text-gray-900">{TRIGGER_LABEL[run.trigger]}</p>
      <p className="text-[12px] text-gray-500">
        Empezó el {fechaHora(run.started_at)}
        {run.finished_at ? ` · duró ${duracion(run.started_at, run.finished_at)}` : ''}
        {run.usage?.cost_usd != null ? ` · coste ${usd(run.usage.cost_usd)}` : ''}
      </p>
      <p className="text-[12px] text-gray-500">
        {run.trigger === 'prueba' ? 'Una prueba lee las últimas conversaciones sin tocar el semáforo del día.' : `Día revisado: ${dia(run.day)}${run.coverage?.desde && run.coverage.hasta ? ` · del ${fechaHora(run.coverage.desde)} al ${fechaHora(run.coverage.hasta)}` : ''}.`}
      </p>
      {run.error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{run.error}</p>}
    </div>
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
function ConvList({ convs, filtro, onFiltro, empty, acciones }: { convs: ConvReview[] | null; filtro: Filtro; onFiltro: (f: Filtro) => void; empty: string; acciones?: AccionesCorreccion }) {
  const visibles = (convs || []).filter((c) => filtro === 'todas' || c.veredicto === filtro)
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className={s.secTitle}>Contacto por contacto</p>
        <div className="flex flex-wrap gap-1">
          {(['todas', 'incumple', 'dudosa', 'error', 'bien'] as Filtro[]).map((f) => (
            <button key={f} type="button" onClick={() => onFiltro(f)} className={`${s.tag} ${filtro === f ? '!bg-gray-900 !text-white' : ''}`}>
              {{ todas: 'Todas', incumple: 'Incumplen', dudosa: 'Dudosas', error: 'Sin leer', bien: 'Bien' }[f]}
            </button>
          ))}
        </div>
      </div>
      {acciones && <AvisoCorreccion acciones={acciones} />}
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
                  {c.correccion && <span className={s.tag}>Corregida</span>}
                  {c.nota && <span className={s.tag}>{c.nota}/5</span>}
                </span>
              </span>
              <span className={s.liSub}>{contactoLine(c)}</span>
              <span className="text-[13px] leading-relaxed text-gray-700">{c.motivo}</span>
              {c.hallazgos?.length
                ? c.hallazgos.map((h, i) => (
                    <span key={`${h.codigo}-${i}`} className="mt-1 block rounded-xl bg-gray-50 px-3 py-2 text-[12.5px] leading-relaxed text-gray-700">
                      <b className={h.resultado === 'incumple' ? 'text-red-700' : 'text-amber-700'}>
                        {h.codigo === 'PROMPT' ? 'Se saltó su prompt' : h.codigo === 'SISTEMA' ? 'El sistema falló' : `${h.resultado === 'incumple' ? 'Incumple' : 'Duda'} · ${h.codigo}`}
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
              {c.analisis && <AFondo a={c.analisis} />}
              {acciones && <CorregirConv conv={c} acciones={acciones} />}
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
  onConfigurar,
}: {
  proyectoId: string
  isAdmin: boolean
  brainReady: boolean
  onGoCerebro: () => void
  onGoMcp?: () => void
  onTutorial?: () => void
  /** Abre las normas aprobadas (flujo de Normas) */
  onGoNormas?: () => void
  /** Abre la configuración: los flujos de Cerebro y Normas */
  onConfigurar?: () => void
}) {
  const api = `/api/retencion/proyectos/${proyectoId}/vigilancia`
  const [data, setData] = useState<Data | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [runId, setRunId] = useState<string | null>(null)
  /** Una ejecución antigua que se está viendo nodo a nodo (desde el Historial) */
  const [replayId, setReplayId] = useState<string | null>(null)
  const [weekId, setWeekId] = useState<string | null>(null)
  const [convs, setConvs] = useState<ConvReview[] | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todas')
  /** Lo último que se marcó como correcto */
  const [avisoCorr, setAvisoCorr] = useState<AccionesCorreccion['aviso']>(null)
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
  const examinando = data?.examen_revisor?.estado === 'en_marcha'
  useEffect(() => {
    if (!running && !weeklyRunning && !examinando) return
    const t = setInterval(() => void load(), running || weeklyRunning ? 1500 : 4000)
    return () => clearInterval(t)
  }, [running, weeklyRunning, examinando, load])

  const call = async (key: string, method: 'POST' | 'PATCH' | 'PUT', body: unknown) => {
    setBusy(key)
    setErr('')
    try {
      const res = await fetch(api, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (d.config) setData(d as Data)
      if (!res.ok) throw new Error(d.error || 'Error')
      return d as Data & { run_id?: string; weekly_id?: string; wa_enviados?: number; wa_fallos?: { numero: string; error: string }[]; conv?: ConvReview; sugerencias?: SugerenciaNorma[] }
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
  const current = data?.runs.find((r) => r.status === 'running')
  // Con una ejecución antigua elegida en el Historial, el mapa enseña lo que dio cada nodo en esa ejecución (como en n8n)
  const rv = !current ? (data?.runs.find((r) => r.id === replayId) ?? null) : null
  const shown = rv || daily.find((r) => r.id === runId) || daily.find((r) => r.status !== 'running') || daily[0]
  const lastOk = daily.find((r) => r.status === 'ok')
  const hasData = (r: VigRun) => (r.status === 'ok' || r.status === 'stopped') && Boolean(r.metrics)
  const testShown = tests.find((r) => r.id === testId) || tests.find(hasData) || tests[0]
  const week = data?.weekly.find((w) => w.id === weekId) || data?.weekly[0]
  const mcpOk = Boolean(data?.mcp_connected.length)
  const mapping = cfg?.mapping
  const mapOk = Boolean(mapping?.sources.length)

  // De qué revisión se copia el registro en el panel abierto: la que está en marcha o la que se está mirando
  const registroDe =
    sheet === 'pruebas'
      ? current?.trigger === 'prueba'
        ? current
        : testShown
      : sheet === 'estado' || sheet === 'recuento' || sheet === 'revision'
        ? (current && current.trigger !== 'prueba' ? current : shown)
        : undefined

  // Las conversaciones del día (o de la prueba) que se está viendo
  const viewing = sheet === 'estado' ? shown : sheet === 'pruebas' ? testShown : undefined
  useEffect(() => {
    if (!viewing || viewing.status === 'running') return
    let cancelled = false
    setConvs(null)
    setAvisoCorr(null)
    fetch(`${api}?run=${viewing.id}`)
      .then((r) => readJson<any>(r))
      .then((d) => !cancelled && setConvs((d.convs as ConvReview[]) || []))
      .catch(() => !cancelled && setConvs([]))
    return () => {
      cancelled = true
    }
  }, [api, viewing?.id, viewing?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const ponerConv = (c: ConvReview) => setConvs((prev) => prev?.map((x) => (x.fuente === c.fuente && x.conv_id === c.conv_id ? c : x)) ?? prev)

  /** «Esto estaba bien»: solo administradores (las cifras del día cambian y el auditor aprende) */
  const correccion: AccionesCorreccion | undefined = isAdmin
    ? {
        ocupado: busy === 'correccion',
        aviso: avisoCorr,
        onCorregir: async (c, explicacion) => {
          if (!viewing) return
          const d = await call('correccion', 'POST', { action: 'corregir', run_id: viewing.id, fuente: c.fuente, conv_id: c.conv_id, explicacion })
          if (!d?.conv?.correccion) return
          ponerConv(d.conv)
          setAvisoCorr({ id: d.conv.correccion.id, nombre: c.contacto?.nombre || c.conv_id, sugerencias: d.sugerencias || [] })
        },
        onDeshacer: async (id) => {
          const d = await call('correccion', 'POST', { action: 'deshacer_correccion', correccion_id: id })
          if (!d?.conv) return
          ponerConv(d.conv)
          setAvisoCorr((a) => (a?.id === id ? null : a))
        },
        onAclarar: async (codigo, aclaracion) => Boolean(await call('correccion', 'POST', { action: 'aclarar_norma', codigo, aclaracion })),
        onCerrarAviso: () => setAvisoCorr(null),
      }
    : undefined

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

  const estadoNode = rv ? rv.estado : lastOk?.estado
  // Lo que dio cada nodo en la ejecución que se está viendo
  const rvW = rv?.nodos?.whatsapp
  const rvFuentes = rv?.nodos?.recuento?.fuentes ?? []
  const rvTipos = rv?.metrics?.actividad
  const rvFalla = rv ? rv.status === 'error' : false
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
          {rv ? (
            <>
              <History className="h-3.5 w-3.5" />
              Viendo la ejecución del {dia(rv.day)} · {TRIGGER_LABEL[rv.trigger]} · {fechaHora(rv.started_at)}
              {rv.usage?.cost_usd != null && <span className="tabular-nums text-gray-500">· {usd(rv.usage.cost_usd)}</span>}
            </>
          ) : running ? (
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
          {rv && (
            <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={() => setReplayId(null)}>
              <X className="h-3.5 w-3.5" />
              Volver a la actual
            </button>
          )}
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
          {onConfigurar && (
            <button type="button" className={s.btn} onClick={onConfigurar} data-tour="configurar" title="Cerebro y normas: de lo que depende la vigilancia">
              <Settings2 className="h-3.5 w-3.5" />
              Configurar
            </button>
          )}
          {isAdmin && (
            <>
              <button type="button" className={s.btn} disabled={!mcpOk} onClick={() => setSheet(sheet === 'pruebas' ? null : 'pruebas')}>
                <FlaskConical className="h-3.5 w-3.5" />
                Pruebas
              </button>
              <button
                type="button"
                className={s.btn}
                disabled={running || busy === 'run' || !mcpOk}
                title="Revisa el día de ayer entero (de 0:00 a 24:00). Es lo mismo que hace solo cada mañana, y el que cuenta para el parte y el informe de la semana."
                onClick={() => void run('ayer')}
              >
                Revisar ayer
              </button>
              <button
                type="button"
                className={`${s.btn} ${s.btnDark}`}
                disabled={running || busy === 'run' || !mcpOk}
                title="Revisa lo que lleva el día de hoy hasta ahora. Sirve para ver cómo va en directo; no sustituye a la revisión de ayer entero: el automático volverá a leer el día completo mañana."
                onClick={() => void run('hoy')}
              >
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
            sub={rv ? (rv.nodos?.revision ? `${rv.nodos.revision.normas.length} ${rv.nodos.revision.normas.length === 1 ? 'norma' : 'normas'} en esa ejecución` : 'Sin datos de las normas') : `${data?.normas_activas ?? 0} activas · ${data?.normas_fuentes ?? 0} fuentes`}
            state={rv ? (rv.nodos?.revision ? 'done' : 'dim') : data?.normas_activas ? 'done' : 'idle'}
            onClick={() => (onGoNormas || onGoCerebro)()}
          />
          <LineWire lit={Boolean(data?.normas_activas)} />
          <FlowNode
            icon={Clock}
            title="Disparador"
            sub={rv ? `${TRIGGER_LABEL[rv.trigger]} · ${hora(rv.started_at)}` : current ? (isTest ? 'Prueba en marcha' : current.trigger === 'cron' ? 'Revisión de las 5:30' : 'Revisión a mano') : cfg?.enabled ? 'Cada día · 5:30' : 'Apagado'}
            state={rv ? 'done' : current ? 'done' : cfg?.enabled ? 'done' : 'dim'}
            selected={sheet === 'disparador'}
            onClick={() => setSheet(sheet === 'disparador' ? null : 'disparador')}
          />
          <LineWire lit={current ? true : mapOk} />
          <FlowNode
            icon={ListChecks}
            title="Recuento"
            sub={
              rv
                ? rv.coverage
                  ? `${rv.coverage.total} contactos${rvFuentes.length > 1 ? ` · ${rvFuentes.length} fuentes` : ''}`
                  : rvFalla
                    ? 'No llegó a contar'
                    : 'Sin datos'
                : current && step <= 1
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
            state={rv ? (rv.coverage ? (rv.coverage.verificable ? 'done' : 'error') : rvFalla ? 'error' : 'dim') : current ? (step <= 1 ? 'running' : 'done') : !mcpOk ? 'error' : mapOk && !mapping?.problema ? 'done' : mapping ? 'error' : 'idle'}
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
              rv
                ? rv.coverage
                  ? `${rv.coverage.revisadas} de ${rv.coverage.total} contactos`
                  : 'No llegó a revisar'
                : current
                ? step < 2
                  ? 'Esperando el recuento'
                  : step === 2
                    ? `${progress?.done ?? 0} de ${progress?.total ?? '?'} contactos`
                    : `${progress?.total ?? 0} contactos`
                : `${data?.normas_activas ?? 0} normas`
            }
            state={rv ? (rv.coverage ? (rv.status === 'ok' ? 'done' : 'idle') : rvFalla ? 'error' : 'dim') : current ? (step < 2 ? 'idle' : step === 2 ? 'running' : 'done') : lastOk ? 'done' : brainReady ? 'idle' : 'dim'}
            selected={sheet === 'revision'}
            onClick={() => setSheet(sheet === 'revision' ? null : 'revision')}
          >
            {current && step >= 2 ? <ProgressRing value={step > 2 ? 100 : pct} done={step > 2} /> : undefined}
          </FlowNode>
          <LineWire lit={current ? step >= 3 : Boolean(lastOk)} />
          <FlowNode
            icon={AlertTriangle}
            title={isTest || rv?.trigger === 'prueba' ? 'Resultado de la prueba' : 'Estado del día'}
            sub={rv ? (estadoNode ? ESTADO_LABEL[estadoNode] : rv.status === 'error' ? 'Falló' : rv.status === 'stopped' ? 'Parada' : 'Sin estado') : current ? (step === 3 ? 'Calculando…' : 'Pendiente') : estadoNode ? ESTADO_LABEL[estadoNode] : 'Pendiente'}
            state={rv ? (estadoNode === 'rojo' || rvFalla ? 'error' : estadoNode ? 'done' : 'idle') : current ? (step === 3 ? 'running' : 'idle') : estadoNode === 'rojo' ? 'error' : estadoNode ? 'done' : 'idle'}
            selected={sheet === 'estado'}
            onClick={() => setSheet(sheet === 'estado' ? null : 'estado')}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" style={{ background: estadoNode ? `${RING[estadoNode]}22` : '#f4f4f5' }}>
              <span className="h-4 w-4 rounded-full" style={{ background: estadoNode ? RING[estadoNode] : '#d4d4d8' }} />
            </span>
          </FlowNode>
          {/* El día se bifurca: el parte de cada mañana arriba, el informe de los lunes abajo */}
          <FanWire count={3} reverse lit={rv ? [Boolean(rvW && !rvW.omitido), false, false] : [Boolean(cfg?.enabled && waDestinos), Boolean(data?.weekly.length), Boolean(lastOk)]} />
          <div className={s.col}>
            <FlowNode
              icon={MessageCircle}
              title="WhatsApp"
              sub={
                rv
                  ? rvW
                    ? rvW.omitido
                      ? 'No se envió'
                      : rvW.fallos?.length
                        ? `Falló a ${rvW.fallos.length}`
                        : `Enviado · ${rvW.destinos.join(' + ')}`
                    : rv.status === 'ok'
                      ? 'Sin constancia de envío'
                      : 'No se llegó a enviar'
                  : isTest
                    ? 'Al acabar, manda el resultado'
                    : !cfg?.enabled
                      ? 'Apagado · activa la vigilancia'
                      : waDestinos
                        ? `${waDestinos} · ${data?.programa?.parte_activo === false ? 'parte apagado' : data?.programa?.parte_hora || '8:30'}`
                        : 'Sin destinatarios'
              }
              state={rv ? (rvW ? (rvW.omitido ? 'dim' : rvW.fallos?.length ? 'error' : 'done') : 'dim') : !cfg?.enabled ? 'dim' : waDestinos ? 'done' : 'error'}
              selected={sheet === 'whatsapp'}
              onClick={() => setSheet(sheet === 'whatsapp' ? null : 'whatsapp')}
            />
            <FlowNode
              icon={Lightbulb}
              title="Semana y mejoras"
              sub={rv ? 'Solo en el informe de la semana' : isTest ? 'No cuenta en pruebas' : weeklyRunning ? 'Escribiendo…' : week?.status === 'ok' ? `${week.output?.mejoras.length ?? 0} mejoras · ${DIAS_NOMBRE[(data?.programa?.semanal_dia ?? 1) - 1]}` : `Cada ${DIAS_NOMBRE[(data?.programa?.semanal_dia ?? 1) - 1]}`}
              state={rv || isTest ? 'dim' : weeklyRunning ? 'running' : week?.status === 'ok' ? 'done' : 'idle'}
              selected={sheet === 'semana'}
              onClick={() => setSheet(sheet === 'semana' ? null : 'semana')}
            />
            <FlowNode
              icon={Shapes}
              title="Tipos de consulta"
              sub={rv ? 'El mes, por tipo de consulta' : isTest ? 'No cuenta en pruebas' : 'Qué se consulta y cómo sale la gente'}
              state={rv || isTest ? 'dim' : lastOk ? 'done' : 'idle'}
              selected={sheet === 'tipos'}
              onClick={() => setSheet(sheet === 'tipos' ? null : 'tipos')}
            />
          </div>
        </div>
      </div>

      {sheet && (
        <aside className={`${ws.sheet} ${sheet === 'estado' || sheet === 'semana' || sheet === 'tipos' || sheet === 'pruebas' || sheet === 'historial' ? ws.sheetWide : ''}`} data-sheet>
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
                    tipos: 'Tipos de consulta',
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
            {isAdmin && registroDe && <CopiarRegistro proyectoId={proyectoId} ambito="vigilancia" ejecucion={registroDe.id} />}
            {sheet === 'disparador' && cfg && (
              <>
                {rv && <DisparadorSalida run={rv} />}
                <p className="text-sm text-gray-600">
                  Cada día a las 5:30 se revisa el día anterior entero. {data?.programa_texto ? `${data.programa_texto}` : 'A las 8:30'} llega el parte por WhatsApp (a los socios y/o a los números del nodo WhatsApp) y {data?.programa ? `los ${DIAS_NOMBRE[data.programa.semanal_dia - 1]}` : 'los lunes'}, además, el informe de la semana. El horario del parte se cambia en el nodo WhatsApp.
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
                {(rv || lastOk) && <RecuentoSalida run={(rv || lastOk)!} />}
                <p className="text-sm text-gray-600">
                  El sistema lista por el MCP todas las conversaciones y llamadas del día entero, y las de antes si quedó algún hueco (como mucho, las {cfg?.max_conversaciones ?? 200} más recientes), página a página y sin IA, y apunta cuántas hay. La IA solo ayuda una vez a entender qué herramienta lista y cómo; después se comprueba con una llamada real.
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
                    {!rv && !!mapping?.sin_contar?.length && (
                      <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          El MCP tiene herramientas que parecen listar más cosas (llamadas, mensajes…) y no se están contando: <b>{mapping.sin_contar.join(', ')}</b>. Pulsa «Volver a detectar» para que el sistema las revise.
                        </span>
                      </p>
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
                {(rv || lastOk) && <RevisionSalida run={(rv || lastOk)!} />}
                {!rv && <ExamenRevisorCard e={data?.examen_revisor} isAdmin={isAdmin} busy={busy === 'examen'} onLanzar={() => void call('examen', 'POST', { action: 'examen_revisor' })} />}
                <p className="text-sm text-gray-600">
                  Cada conversación se lee entera, una por una, y se le hacen <b className="text-gray-800">cuatro preguntas</b>. Todo fallo trae la frase que lo prueba.
                </p>
                <div className={s.list}>
                  <div className={s.li}>
                    <span className="font-medium">1 · ¿La persona salió bien atendida?</span>
                    <span className={s.liSub}>Si salió más contenta de lo que entró, si consiguió lo que buscaba y si se podía haber hecho mejor.</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">2 · ¿La IA hizo lo que tiene mandado?</span>
                    <span className={s.liSub}>
                      Se compara con su prompt (leído de su MCP en ese momento), con las {data?.normas_activas ?? 0} normas activas y con su base de conocimiento. Otro revisor intenta demostrar que cada fallo no es real.
                    </span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">3 · ¿Pasó por detrás lo que tenía que pasar?</span>
                    <span className={s.liSub}>Si había que guardar una cita o mandar un correo, se entra en su sistema (solo lectura) a ver si está. Si no se puede ver, lo dice.</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">4 · ¿Esto lo habría dicho una persona?</span>
                    <span className={s.liSub}>Señala la frase que chirría y propone cómo decirlo.</span>
                  </div>
                  <div className={s.li}>
                    <span className="font-medium">Y mirando el día entero</span>
                    <span className={s.liSub}>Avisa si de repente no escribe nadie, si algo prometido no se ha hecho y si un fallo se repite (con el cambio del prompt ya escrito).</span>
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
                        onClick={() => {
                          setRunId(r.id)
                          if (replayId) setReplayId(r.id)
                        }}
                        className={`${s.tag} ${shown?.id === r.id ? '!bg-gray-900 !text-white' : ''} inline-flex items-center gap-1.5`}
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
                {shown && shown.status === 'stopped' && convs?.length ? <ConvList convs={convs} acciones={correccion} filtro={filtro} onFiltro={setFiltro} empty="" /> : null}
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
                    {/* Lo primero: qué hay que hacer */}
                    <ParaHacer m={shown.metrics} convs={convs} />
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
                    {/* Las revisiones antiguas no traen la lista de tareas */}
                    {!shown.metrics?.hacer?.length && !shown.metrics?.repetidos?.length && <QueHacer run={shown} convs={convs} />}
                    <CincoPreguntas m={shown.metrics?.experiencia} convs={convs} semana={data?.experiencia_semana} />
                    {shown.coverage?.desde && shown.coverage.hasta && (
                      <p className="text-[13px] text-gray-500">
                        Conversaciones nuevas del {fechaHora(shown.coverage.desde)} al {fechaHora(shown.coverage.hasta)}
                        {shown.coverage.recortado ? ` · había ${shown.coverage.encontradas}: se han leído las ${shown.coverage.total} más recientes` : ''}
                        {shown.coverage.sin_conversacion ? ` · ${shown.coverage.sin_conversacion} teléfonos sin ninguna conversación (aviso vacío de WhatsApp), no cuentan` : ''}
                      </p>
                    )}
                    {shown.coverage && !shown.coverage.verificable && (
                      <p className="flex items-start gap-2 rounded-2xl bg-gray-100 px-3 py-2 text-[13px] text-gray-700">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {shown.coverage.motivo}
                      </p>
                    )}
                    <ConvList convs={convs} acciones={correccion} filtro={filtro} onFiltro={setFiltro} empty="No hubo conversaciones en el día." />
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
                    <button key={w.id} type="button" onClick={() => setWeekId(w.id)} className={`${s.tag} ${week?.id === w.id ? '!bg-gray-900 !text-white' : ''}`}>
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
                    <CincoPreguntas items={week.output.preguntas} />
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

            {sheet === 'tipos' && (
              <TiposConsulta
                proyectoId={proyectoId}
                isAdmin={isAdmin}
                onAbrir={(id) => {
                  // La revisión de ese día se ve en el mapa, como desde el Historial
                  setReplayId(id)
                  setRunId(id)
                  setFiltro('todas')
                  setSheet('estado')
                }}
              />
            )}

            {sheet === 'whatsapp' && (
              <>
                {(rv || lastOk) && <WhatsAppSalida run={(rv || lastOk)!} />}
                {cfg && !cfg.enabled && (
                  <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 px-3 py-3 text-[13px] text-amber-900">
                    <p>
                      Está apagado porque <b>la vigilancia diaria no está activada</b>: el parte de WhatsApp sale de ella, así que sin vigilancia no hay parte. Actívala y llegará el primero a la hora elegida.
                    </p>
                    {isAdmin && (
                      <button type="button" className={ws.hudBtn} disabled={busy === 'config'} onClick={() => void call('config', 'PATCH', { enabled: true })}>
                        {busy === 'config' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        Activar la vigilancia
                      </button>
                    )}
                  </div>
                )}
                {data?.programa && (
                  <ProgramaParte
                    programa={data.programa}
                    proximo={data.proximo_parte}
                    isAdmin={isAdmin}
                    busy={busy === 'programa'}
                    onSave={(patch) => call('programa', 'PUT', patch)}
                  />
                )}
                {cfg && (
                  <WaDestinos
                    cfg={cfg}
                    isAdmin={isAdmin}
                    busy={busy}
                    onPatch={(patch) => call('config', 'PATCH', patch)}
                    onTest={() => call('wa_test', 'POST', { action: 'wa_test' })}
                    info={data?.wa_numeros_info}
                  />
                )}
                {cfg && !rv && (
                  <label className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 accent-emerald-600"
                      checked={cfg.wa_manual !== false}
                      disabled={!isAdmin || busy === 'config'}
                      onChange={(e) => void call('config', 'PATCH', { wa_manual: e.target.checked })}
                    />
                    <span className="text-sm">
                      <span className="font-medium text-gray-900">Mandar también al terminar una revisión a mano o una prueba</span>
                      <span className="block text-[12px] text-gray-500">
                        Al acabar «Revisar ayer», «Revisar hoy» o una prueba, el resultado sale por WhatsApp a estos mismos destinos, marcado como «revisión a mano» o «prueba». Si lo apagas, solo se envía el parte de cada mañana.
                      </span>
                    </span>
                  </label>
                )}
                <p className="text-sm text-gray-600">
                  A la hora elegida arriba llega <b className="text-gray-800">un mensaje por empresa</b>, corto, a los socios (si está activado) y a los números de arriba. A nadie le llega dos veces. Así se ve:
                </p>
                <div className="whitespace-pre-wrap rounded-3xl rounded-tl-md bg-emerald-50 p-4 text-[13px] leading-relaxed text-gray-800">
                  {EJEMPLO_WA}
                </div>
                <p className="text-[13px] text-gray-500">
                  El PDF solo se manda si se pide por WhatsApp: «informe» manda el del día de todos los clientes, «informe {'<cliente>'}» el de uno (con una ficha por caso y todos los contactos; también «el informe de ayer») y «mejoras {'<cliente>'}» el de la semana. También se les puede pedir por WhatsApp que cambien el horario («mándame el parte a las 9»). Los socios pueden además preguntar por cualquier caso (quién, qué pasó, qué norma y la frase). Preguntar y pedir el PDF solo funciona desde el móvil de un socio, porque llevan nombres y DNI; los números añadidos aquí solo reciben el parte, sin datos personales. El mensaje de los socios se ajusta en Avisos («Vigilancia de los clientes»).
                </p>
              </>
            )}

            {sheet === 'historial' && (
              <Historial
                runs={data?.runs || []}
                weekly={data?.weekly || []}
                onRun={(r) => {
                  // La ejecución se ve en el mapa, nodo a nodo; cada nodo enseña lo que dio entonces
                  setReplayId(r.id)
                  setRunId(r.id)
                  if (r.trigger === 'prueba') setTestId(r.id)
                  setFiltro('todas')
                  setSheet(null)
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
                          <button key={n} type="button" disabled={Boolean(current)} onClick={() => setTestLimit(n)} className={`${s.tag} ${testLimit === n ? '!bg-gray-900 !text-white' : ''}`}>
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
                                    <span className={s.tag}>{r.metrics.experiencia.al_equipo ?? r.metrics.experiencia.derivadas} a persona</span>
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
                    <QueHacer run={testShown} convs={convs} />
                    <CincoPreguntas m={testShown.metrics?.experiencia} convs={convs} />
                    {testShown.coverage?.recortado && (
                      <p className="text-[13px] text-gray-500">Había {testShown.coverage.encontradas} en los últimos 90 días: se han leído las {testShown.coverage.total} más recientes.</p>
                    )}
                    <ConvList convs={convs} acciones={correccion} filtro={filtro} onFiltro={setFiltro} empty="No había conversaciones que leer." />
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
