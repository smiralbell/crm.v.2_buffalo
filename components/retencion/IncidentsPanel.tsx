import { useCallback, useEffect, useState } from 'react'
import { Download, AlertTriangle, CheckCircle2, Copy, Check, ChevronDown, Trash2 } from 'lucide-react'
import { parseIncidentText } from '@/lib/retencion/incident-parse'
import { AFECTACIONES, AFECTACION_INFO, incidentExample, type Afectacion } from '@/lib/retencion/incident-fields'
import TutorialButton, { type TutorialStep } from '@/components/marketing/TutorialButton'
import { useAuth } from '@/components/AuthContext'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type Stats = { open: number; solved: number; deleted: number; occurrences: number; max_occurrences: number }

type Incident = {
  id: string
  error_text: string
  explicacion: string | null
  posible_solucion: string | null
  afectacion: Afectacion | null
  afectacion_detalle: string | null
  status: 'open' | 'solved' | 'deleted'
  occurrences: number
  last_seen_at: string
  created_at: string
  solved_at: string | null
}

const NIVELES = [...AFECTACIONES].reverse()

const TUTORIAL: TutorialStep[] = [
  {
    title: 'Qué es una incidencia',
    body: (
      <>
        <p>Cuando algo falla en el sistema del cliente, su sistema nos avisa solo y aparece aquí.</p>
        <p>Arriba ves cuántas hay abiertas, solucionadas y eliminadas, y cuántos avisos han llegado en total.</p>
      </>
    ),
  },
  {
    title: 'A cuánto afecta',
    body: (
      <>
        <p>La etiqueta de color dice lo grave que es. Las más graves salen primero.</p>
        <ul className="space-y-1">
          {NIVELES.map((n) => (
            <li key={n}>
              <b>
                {AFECTACION_INFO[n].gravedad} · {AFECTACION_INFO[n].nombre}:
              </b>{' '}
              {AFECTACION_INFO[n].cuando}
            </li>
          ))}
        </ul>
        <p>Si no hay etiqueta, el sistema del cliente todavía no manda ese dato.</p>
      </>
    ),
  },
  {
    title: 'Qué ha pasado y cómo arreglarlo',
    body: (
      <>
        <p>En grande, la explicación en palabras sencillas. Debajo, a qué afecta y una posible solución.</p>
        <p>«Ver error original» abre el error tal cual lo dio el sistema, para copiarlo y pasárselo a quien lo arregle.</p>
        <p>Los textos los escribe el sistema del cliente: compruébalos antes de tocar nada.</p>
      </>
    ),
  },
  {
    title: 'Cuando esté arreglada',
    body: (
      <>
        <p>Pulsa <b>Marcar solucionada</b>. Si el mismo error vuelve, se abre como nueva y avisa otra vez.</p>
        <p>Mientras siga abierta, el mismo error solo suma veces (×3). Se vuelve a avisar si pasa a afectar a una parte o a todo el proyecto.</p>
      </>
    ),
  },
  {
    title: 'Conectar el sistema de un cliente',
    body: <p>En <b>Conexión</b> están los datos y la guía en Markdown. Descárgala y pásasela al developer del cliente: explica cada campo, con ejemplos.</p>,
  },
]

function fmt(d: string | null | undefined): string {
  if (!d) return '—'
  const t = new Date(d)
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
}

export default function IncidentsPanel({
  proyectoId,
  proyectoName,
  webhookOpen,
  onWebhookOpenChange,
}: {
  proyectoId: string
  proyectoName: string
  webhookOpen: boolean
  onWebhookOpenChange: (open: boolean) => void
}) {
  const { user } = useAuth()
  /** Los developers no pueden eliminar incidencias */
  const canDelete = Boolean(user) && user?.role !== 'developer'
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [webhookToken, setWebhookToken] = useState('')
  const [clientId, setClientId] = useState(proyectoId)
  const [markdown, setMarkdown] = useState('')
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [copied, setCopied] = useState<'id' | 'url' | 'token' | 'env' | 'json' | null>(null)
  const [solving, setSolving] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats | null>(null)
  const [showSolved, setShowSolved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/retencion/proyectos/${proyectoId}/incidents`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al cargar incidencias')
      setWebhookUrl(data.webhook_url || '')
      setWebhookToken(data.webhook_token || '')
      setClientId(data.client_id || proyectoId)
      setMarkdown(data.markdown || '')
      setIncidents(data.incidents || [])
      setStats(data.stats || null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al cargar')
    } finally {
      setLoading(false)
    }
  }, [proyectoId])

  useEffect(() => {
    void load()
  }, [load])

  const envBlock = [
    `BUFFALO_INCIDENTS_WEBHOOK_URL=${webhookUrl}`,
    `BUFFALO_INCIDENTS_WEBHOOK_TOKEN=${webhookToken}`,
    `BUFFALO_CLIENT_ID=${clientId}`,
  ].join('\n')

  const jsonBlock = JSON.stringify(incidentExample(clientId), null, 2)

  const copy = async (text: string, which: 'id' | 'url' | 'token' | 'env' | 'json') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
      setTimeout(() => setCopied(null), 1600)
    } catch {
      /* ignore */
    }
  }

  const downloadMd = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `incidencias-${proyectoName.replace(/\s+/g, '-').toLowerCase()}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const solve = async (id: string) => {
    setSolving(id)
    try {
      const res = await fetch(`/api/retencion/proyectos/${proyectoId}/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'solved' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No se pudo marcar')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo marcar')
    } finally {
      setSolving(null)
    }
  }

  const webhookDialog = (
    <>
      <Dialog open={webhookOpen} onOpenChange={onWebhookOpenChange}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto rounded-[28px] border-2 border-white sm:rounded-[28px]">
          <DialogHeader>
            <DialogTitle>Conexión de incidencias · {proyectoName}</DialogTitle>
            <DialogDescription>
              Lo que necesita el sistema de este cliente para avisarnos de sus errores. Descarga la guía y pásasela a su
              developer: explica cada campo, con ejemplos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <section className="space-y-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Variables para el panel del cliente
              </span>
              <pre className="overflow-x-auto rounded-xl bg-gray-950 px-4 py-3 font-mono text-xs leading-relaxed text-gray-100">
                {envBlock}
              </pre>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] text-gray-400">Pégalas en el .env o en EasyPanel de su panel.</p>
                <button
                  type="button"
                  onClick={() => copy(envBlock, 'env')}
                  disabled={!webhookUrl}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                >
                  {copied === 'env' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  Copiar todo
                </button>
              </div>
            </section>
            <section className="space-y-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Qué tiene que enviar</span>
              <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-gray-950 px-4 py-3 font-mono text-xs leading-relaxed text-gray-100">
                {jsonBlock}
              </pre>
              <dl className="grid gap-x-4 gap-y-1.5 text-xs text-gray-600 sm:grid-cols-[max-content_1fr]">
                {[
                  ['error', 'El error tal cual lo devuelve su sistema. Obligatorio, igual que client_id.'],
                  ['explicacion', 'Qué ha pasado, en palabras sencillas.'],
                  ['posible_solucion', 'Qué se puede hacer para arreglarlo.'],
                  ['afectacion', NIVELES.map((n) => `${n} (${AFECTACION_INFO[n].nombre.toLowerCase()})`).join(', ') + '.'],
                  ['afectacion_detalle', 'A quién o a qué parte afecta y desde cuándo.'],
                ].map(([campo, que]) => (
                  <div key={campo} className="contents">
                    <dt className="font-mono text-gray-900">{campo}</dt>
                    <dd className="mb-1 sm:mb-0">{que}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => copy(jsonBlock, 'json')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50"
                >
                  {copied === 'json' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  Copiar ejemplo
                </button>
                <button
                  type="button"
                  onClick={downloadMd}
                  disabled={!markdown}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Descargar guía (Markdown)
                </button>
              </div>
            </section>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Endpoint</span>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
                    {webhookUrl || '…'}
                  </code>
                  <button
                    type="button"
                    className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
                    onClick={() => copy(webhookUrl, 'url')}
                    aria-label="Copiar URL"
                  >
                    {copied === 'url' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Token (Authorization Bearer)
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
                    {webhookToken || '…'}
                  </code>
                  <button
                    type="button"
                    className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
                    onClick={() => copy(webhookToken, 'token')}
                    aria-label="Copiar token"
                    disabled={!webhookToken}
                  >
                    {copied === 'token' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-gray-400">
                  Es el mismo token para todos los proyectos. Viene de{' '}
                  <code className="text-[10px]">RETENCION_INCIDENTS_TOKEN</code> (o{' '}
                  <code className="text-[10px]">INGEST_TOKEN</code>) en EasyPanel.
                </p>
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  client_id (este proyecto)
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-800">
                    {clientId}
                  </code>
                  <button
                    type="button"
                    className="rounded-lg border border-gray-200 p-2 text-gray-500 hover:bg-gray-50"
                    onClick={() => copy(clientId, 'id')}
                    aria-label="Copiar client_id"
                  >
                    {copied === 'id' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </label>
            </div>
            <p className="text-xs text-gray-400">
              Los sistemas que solo mandan <code className="text-[10px]">error</code> y{' '}
              <code className="text-[10px]">client_id</code> siguen funcionando: sus incidencias salen sin explicación ni
              afectación hasta que apliquen la guía nueva.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )

  const remove = async (inc: Incident) => {
    if (!window.confirm('¿Eliminar esta incidencia? Dejará de verse en la lista (cuenta como eliminada).')) return
    setSolving(inc.id)
    try {
      const res = await fetch(`/api/retencion/proyectos/${proyectoId}/incidents/${inc.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string }).error || 'No se pudo eliminar')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo eliminar')
    } finally {
      setSolving(null)
    }
  }

  const open = incidents.filter((i) => i.status === 'open')
  const solved = incidents.filter((i) => i.status === 'solved')
  const kpis = [
    { label: 'Abiertas ahora', value: stats?.open ?? open.length, tone: (stats?.open ?? open.length) > 0 ? 'text-amber-700' : 'text-gray-900' },
    { label: 'Solucionadas', value: stats?.solved ?? solved.length, tone: 'text-emerald-700' },
    { label: 'Eliminadas', value: stats?.deleted ?? 0, tone: 'text-gray-900' },
    { label: 'Avisos recibidos', value: stats?.occurrences ?? 0, tone: 'text-gray-900', hint: stats?.max_occurrences ? `la que más: ${stats.max_occurrences} veces` : undefined },
  ]
  const busy = (id: string) => solving === id

  return (
    <div className="space-y-5">
      {webhookDialog}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-gray-400">Cargando incidencias…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-2xl border border-gray-200 bg-white px-4 py-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{k.label}</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${k.tone}`}>{k.value}</p>
                {k.hint && <p className="text-[11px] text-gray-400">{k.hint}</p>}
              </div>
            ))}
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-gray-800">Abiertas ({open.length})</h3>
              <TutorialButton
                title="Cómo funcionan las incidencias"
                intro="Los fallos de los sistemas de los clientes, explicados."
                steps={TUTORIAL}
              />
            </div>
            {open.length === 0 && (
              <p className="rounded-2xl border border-dashed border-gray-200 px-4 py-8 text-center text-sm text-gray-400">
                Ninguna incidencia abierta.
              </p>
            )}
            {open.map((inc) => (
              <IncidentCard key={inc.id} inc={inc}>
                <button
                  type="button"
                  disabled={busy(inc.id)}
                  onClick={() => solve(inc.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {busy(inc.id) ? 'Guardando…' : 'Marcar solucionada'}
                </button>
                {canDelete && (
                  <button
                    type="button"
                    disabled={busy(inc.id)}
                    onClick={() => remove(inc)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-red-200 hover:text-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                )}
              </IncidentCard>
            ))}
          </section>

          <section className="space-y-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 select-none">
              <button
                type="button"
                role="switch"
                aria-checked={showSolved}
                onClick={() => setShowSolved((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${showSolved ? 'bg-gray-900' : 'bg-gray-300'}`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${showSolved ? 'translate-x-4' : 'translate-x-0.5'}`}
                />
              </button>
              <span className="text-sm font-semibold text-gray-800">Ver solucionadas ({solved.length})</span>
            </label>
            {showSolved &&
              (solved.length === 0 ? (
                <p className="text-sm text-gray-400">Todavía no hay incidencias solucionadas.</p>
              ) : (
                solved.map((inc) => (
                  <IncidentCard key={inc.id} inc={inc} solved>
                    {canDelete && (
                      <button
                        type="button"
                        disabled={busy(inc.id)}
                        onClick={() => remove(inc)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-red-200 hover:text-red-700 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Eliminar
                      </button>
                    )}
                  </IncidentCard>
                ))
              ))}
          </section>
        </>
      )}
    </div>
  )
}

const AFECTACION_TONO: Record<Afectacion, { badge: string; dot: string }> = {
  total: { badge: 'bg-red-100 text-red-800', dot: 'bg-red-500' },
  parcial: { badge: 'bg-amber-100 text-amber-800', dot: 'bg-amber-500' },
  conversacion: { badge: 'bg-sky-100 text-sky-800', dot: 'bg-sky-500' },
  ninguna: { badge: 'bg-gray-100 text-gray-600', dot: 'bg-gray-400' },
}

function Campo({ nombre, children }: { nombre: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-white px-3 py-2.5 ring-1 ring-black/5">
      <p className="text-[11px] font-medium text-gray-400">{nombre}</p>
      <div className="mt-0.5 whitespace-pre-line break-words text-sm leading-snug text-gray-700">{children}</div>
    </div>
  )
}

/** Una incidencia: qué ha pasado, a qué afecta, cómo arreglarlo y el error original del sistema. */
function IncidentCard({ inc, solved = false, children }: { inc: Incident; solved?: boolean; children?: React.ReactNode }) {
  const [openError, setOpenError] = useState(false)
  const [copied, setCopied] = useState(false)
  const p = parseIncidentText(inc.error_text)
  const info = inc.afectacion ? AFECTACION_INFO[inc.afectacion] : null
  const tono = inc.afectacion ? AFECTACION_TONO[inc.afectacion] : null
  const muyGrave = inc.afectacion === 'total' && !solved

  const copyError = async () => {
    try {
      await navigator.clipboard.writeText(inc.error_text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* ignore */
    }
  }

  return (
    <article
      className={`rounded-2xl border p-4 ${
        solved ? 'border-gray-200 bg-white' : muyGrave ? 'border-red-200 bg-red-50/40' : 'border-amber-200 bg-amber-50/40'
      }`}
    >
      <div className="flex items-start gap-3">
        {solved ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        ) : (
          <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${muyGrave ? 'text-red-600' : 'text-amber-600'}`} />
        )}
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {info && tono && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tono.badge}`}
                title={info.cuando}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${tono.dot}`} />
                {info.gravedad} · {info.nombre}
              </span>
            )}
            {p.tag && (
              <span className="max-w-full truncate rounded-md bg-gray-900/5 px-1.5 py-0.5 font-mono text-[11px] text-gray-700">{p.tag}</span>
            )}
            {p.environment && (
              <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] text-gray-500 ring-1 ring-gray-200">
                {p.environment}
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                inc.occurrences > 1 ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'
              }`}
              title="Veces que ha llegado esta incidencia"
            >
              ×{inc.occurrences}
            </span>
          </div>
          <p className={`whitespace-pre-line break-words text-sm font-medium leading-snug ${solved ? 'text-gray-700' : 'text-gray-900'}`}>
            {inc.explicacion || p.title}
          </p>
          <p className="text-xs text-gray-500">
            Primera vez {fmt(inc.created_at)} · última {fmt(inc.last_seen_at)}
            {solved ? ` · solucionada ${fmt(inc.solved_at)}` : ' · avisamos hasta que se solucione'}
          </p>

          {(inc.afectacion_detalle || inc.posible_solucion) && (
            <div className="grid gap-2 lg:grid-cols-2">
              {inc.afectacion_detalle && <Campo nombre="A qué afecta">{inc.afectacion_detalle}</Campo>}
              {inc.posible_solucion && <Campo nombre="Posible solución">{inc.posible_solucion}</Campo>}
            </div>
          )}

          {p.context.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {p.context.map((c) => (
                <span key={c.key} className="max-w-full truncate rounded-lg bg-white px-2 py-1 text-[11px] text-gray-600 ring-1 ring-gray-200">
                  <span className="text-gray-400">{c.key}:</span> {c.value}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              aria-expanded={openError}
              onClick={() => setOpenError((v) => !v)}
              className="inline-flex items-center gap-1 py-1 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${openError ? 'rotate-180' : ''}`} />
              {openError ? 'Ocultar error original' : 'Ver error original'}
            </button>
            {openError && (
              <button
                type="button"
                onClick={copyError}
                className="inline-flex items-center gap-1 py-1 text-xs font-medium text-gray-500 hover:text-gray-900"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copiado' : 'Copiar error'}
              </button>
            )}
          </div>
          {openError && (
            <pre className="max-h-72 overflow-auto rounded-xl bg-gray-950 p-3 text-[11px] leading-relaxed text-gray-100 whitespace-pre-wrap break-all">
              {inc.error_text}
            </pre>
          )}

          {children ? <div className="flex flex-wrap gap-2 pt-1">{children}</div> : null}
        </div>
      </div>
    </article>
  )
}
