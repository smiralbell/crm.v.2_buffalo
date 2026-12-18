import { daysInRange, type DateRange } from '@/lib/marketing/date-range'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  CheckCircle,
  CircleDot,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Instagram,
  Linkedin,
  List,
  Mail,
  Megaphone,
  Mic,
  Music2,
  Phone,
  Plus,
  Send,
  Target,
  Trash2,
  Upload,
  X,
  Youtube,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  AUTO_CHANNELS,
  PLAN_CHANNELS,
  PLAN_PILLARS,
  PLAN_SECTORS,
  PLAN_STATUSES,
  PLAN_FORMATS,
  channelMeta,
  formatsOf,
  labelOf,
  summarizePlan,
  type PlanBlogItem,
  type PlanGoals,
  type PlanItem,
  type PlanMedia,
  type PlanExternalItem,
  type PlanMonth,
} from '@/lib/marketing/plan.types'
import { publishProblems } from '@/lib/marketing/plan-publish.map'

/*
 * Planificación: el calendario de todo el marketing. Cada canal con su color de marca; Instagram, YouTube Shorts y TikTok
 * se publican solos a su hora (con sus archivos y su texto); el blog sale aquí con lo que tiene programado su módulo; y
 * cualquier otra cosa (lanzar una campaña de email, de Meta Ads, un evento…) se apunta como tarea del día.
 */

type Draft = {
  id?: number
  fecha: string
  hora: string
  titulo: string
  formato: string
  canal: string
  pilar: string
  sector: string
  estado: string
  responsable: string
  enlace: string
  notas: string
  texto: string
  media: PlanMedia[]
  auto_publicar: boolean
  yt_titulo: string
  tiktok_ok: boolean
  pub_estado: PlanItem['pub_estado']
  pub_error: string | null
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const statusColor = (id: string) => PLAN_STATUSES.find((s) => s.id === id)?.color ?? '#9CA3AF'
const todayStr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
const LIMITS: Record<string, number> = { instagram: 2200, tiktok: 2200, youtube: 5000 }

const CHANNEL_ICON: Record<string, typeof Instagram> = {
  instagram: Instagram,
  tiktok: Music2,
  youtube: Youtube,
  linkedin: Linkedin,
  blog: BookOpen,
  web: Globe,
  email: Mail,
  meta_ads: Megaphone,
  cold_calling: Phone,
  evento: Mic,
  otro: CircleDot,
}
const ChannelIcon = ({ canal, className }: { canal: string; className?: string }) => {
  const Icon = CHANNEL_ICON[canal] ?? CircleDot
  return <Icon className={className} />
}

function emptyDraft(fecha: string, canal = 'instagram'): Draft {
  return {
    fecha,
    hora: '10:00',
    titulo: '',
    formato: formatsOf(canal)[0]?.id ?? 'tarea',
    canal,
    pilar: '',
    sector: 'legal',
    estado: 'idea',
    responsable: '',
    enlace: '',
    notas: '',
    texto: '',
    media: [],
    auto_publicar: false,
    yt_titulo: '',
    tiktok_ok: false,
    pub_estado: null,
    pub_error: null,
  }
}

/** Semanas completas (de lunes a domingo) que cubren las fechas; los días fuera del rango quedan en blanco. */
function rangeGrid(range: DateRange): (string | null)[] {
  const days = daysInRange(range)
  const lead = (new Date(`${days[0]}T12:00:00`).getDay() + 6) % 7 // lunes = 0
  const cells: (string | null)[] = Array(lead).fill(null)
  cells.push(...days)
  while (cells.length % 7) cells.push(null)
  return cells
}

/** Meses (YYYY-MM) que toca el rango */
function monthsOf(range: DateRange): string[] {
  return Array.from(new Set(daysInRange(range).map((d) => d.slice(0, 7))))
}

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const field = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200'
const Lbl = ({ children }: { children: React.ReactNode }) => <label className="mb-1 block text-xs font-medium text-gray-600">{children}</label>

function Select({ value, onChange, options, empty }: { value: string; onChange: (v: string) => void; options: readonly { id: string; label: string }[]; empty?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={field}>
      {empty != null && <option value="">{empty}</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

/** Icono de cómo va la publicación automática. */
function PubIcon({ it, className = 'h-3 w-3' }: { it: Pick<PlanItem, 'auto_publicar' | 'pub_estado' | 'estado'>; className?: string }) {
  if (it.pub_estado === 'error') return <AlertCircle className={cn(className, 'text-red-200')} />
  if (it.pub_estado === 'publicado' || it.estado === 'publicado') return <CheckCircle className={className} />
  if (it.pub_estado === 'publicando') return <Send className={cn(className, 'animate-pulse')} />
  if (it.auto_publicar) return <Zap className={className} />
  return null
}

/** Pieza en el calendario con el color de su canal. */
function Chip({ it, onClick, draggable, onDragStart }: { it: PlanItem; onClick: () => void; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void }) {
  const ch = channelMeta(it.canal)
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      className={cn(
        'flex w-full items-center gap-1 overflow-hidden rounded-md px-1.5 py-1 text-left text-[11px] font-medium shadow-sm transition-transform hover:-translate-y-px',
        (it.estado === 'publicado' || it.pub_estado === 'publicado') && 'opacity-60',
        it.pub_estado === 'error' && 'ring-2 ring-red-500 ring-offset-1'
      )}
      style={{ background: ch.bg, color: ch.text }}
      title={`${ch.label} · ${labelOf(PLAN_FORMATS, it.formato)} · ${it.titulo}${it.hora ? ` · ${it.hora}` : ''}${it.pub_error ? ` · Error: ${it.pub_error}` : ''}`}
    >
      <ChannelIcon canal={it.canal} className="h-3 w-3 shrink-0" />
      {it.hora && <span className="shrink-0 tabular-nums opacity-80">{it.hora}</span>}
      <span className="min-w-0 flex-1 truncate">{it.titulo}</span>
      <PubIcon it={it} className="h-3 w-3 shrink-0" />
    </button>
  )
}

function BlogChip({ b }: { b: PlanBlogItem }) {
  const ch = channelMeta('blog')
  const body = (
    <>
      <BookOpen className="h-3 w-3 shrink-0" />
      {b.hora && <span className="shrink-0 tabular-nums opacity-80">{b.hora}</span>}
      <span className="min-w-0 flex-1 truncate">{b.titulo}</span>
      {b.estado === 'publicado' && <CheckCircle className="h-3 w-3 shrink-0" />}
    </>
  )
  const cls = 'flex w-full items-center gap-1 overflow-hidden rounded-md px-1.5 py-1 text-left text-[11px] font-medium shadow-sm'
  return b.url ? (
    <a href={b.url} target="_blank" rel="noreferrer" className={cn(cls, 'opacity-70')} style={{ background: ch.bg, color: ch.text }} title={`Blog · ${b.titulo}`}>
      {body}
    </a>
  ) : (
    <Link href="/marketing?tab=blog" className={cls} style={{ background: ch.bg, color: ch.text }} title={`Blog (lo publica el módulo Blog) · ${b.titulo}`}>
      {body}
    </Link>
  )
}

const EXT_ESTADO: Record<PlanExternalItem['estado'], string> = { programada: 'programada en Zernio', publicando: 'publicándose', publicada: 'publicada', parcial: 'publicada en parte', error: 'con error' }

/** Publicación programada o publicada desde Zernio: solo se ve (se gestiona en Zernio). */
function ExternalChip({ e }: { e: PlanExternalItem }) {
  const ch = channelMeta(e.canal)
  const cls = 'flex w-full items-center gap-1 overflow-hidden rounded-md border border-dashed px-1.5 py-1 text-left text-[11px] font-medium shadow-sm'
  const body = (
    <>
      <ChannelIcon canal={e.canal} className="h-3 w-3 shrink-0" />
      {e.hora && <span className="shrink-0 tabular-nums opacity-80">{e.hora}</span>}
      <span className="min-w-0 flex-1 truncate">{e.titulo}</span>
      {e.estado === 'publicada' ? <CheckCircle className="h-3 w-3 shrink-0" /> : e.estado === 'error' ? <AlertCircle className="h-3 w-3 shrink-0" /> : <Clock className="h-3 w-3 shrink-0" />}
    </>
  )
  const style = { background: ch.bg, color: ch.text, borderColor: 'rgba(255,255,255,0.7)' }
  const title = `Zernio · ${e.red} · ${EXT_ESTADO[e.estado]} · ${e.titulo}`
  return e.url ? (
    <a href={e.url} target="_blank" rel="noreferrer" className={cls} style={style} title={title}>
      {body}
    </a>
  ) : (
    <div className={cls} style={style} title={title}>
      {body}
    </div>
  )
}

export default function MarketingPlanCalendar({ range }: { range: DateRange }) {
  // Objetivos y nuevas piezas: el mes en el que acaban las fechas
  const period = range.until.slice(0, 7)
  const [data, setData] = useState<PlanMonth | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'mes' | 'agenda'>('mes')
  const [hidden, setHidden] = useState<string[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [upload, setUpload] = useState<{ name: string; pct: number } | null>(null)
  const [goalsOpen, setGoalsOpen] = useState(false)
  const [goals, setGoals] = useState<PlanGoals | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // En el móvil la agenda se lee mejor que la cuadrícula del mes
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) setView('agenda')
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const months = monthsOf(range)
      const all = await Promise.all(
        months.map(async (p) => {
          const r = await fetch(`/api/marketing/plan?period=${encodeURIComponent(p)}`)
          const j = await r.json()
          if (!r.ok) throw new Error(j.error || 'No se pudo cargar')
          return j as PlanMonth
        })
      )
      const inRange = (d: string) => d >= range.since && d <= range.until
      const last = all[all.length - 1]
      setData({
        ...last,
        ready: all.every((m) => m.ready),
        items: all.flatMap((m) => m.items).filter((i) => inRange(i.fecha)),
        blog: all.flatMap((m) => m.blog ?? []).filter((b) => inRange(b.fecha)),
        external: all.flatMap((m) => m.external ?? []).filter((x) => inRange(x.fecha)),
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.since, range.until])
  useEffect(() => {
    void load()
  }, [load])
  // Mientras haya algo publicándose, refresca cada 15 s para ver cuándo termina
  useEffect(() => {
    if (!data?.items.some((i) => i.pub_estado === 'publicando')) return
    const t = setInterval(() => void load(), 15_000)
    return () => clearInterval(t)
  }, [data, load])

  const items = useMemo(() => (data?.items ?? []).filter((i) => !hidden.includes(i.canal)), [data, hidden])
  const blog = useMemo(() => (hidden.includes('blog') ? [] : (data?.blog ?? [])), [data, hidden])
  const byDay = useMemo(() => {
    const m = new Map<string, PlanItem[]>()
    for (const it of items) m.set(it.fecha, [...(m.get(it.fecha) || []), it])
    for (const list of Array.from(m.values())) list.sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'))
    return m
  }, [items])
  const external = useMemo(() => (data?.external ?? []).filter((x) => !hidden.includes(x.canal)), [data, hidden])
  const externalByDay = useMemo(() => {
    const m = new Map<string, PlanExternalItem[]>()
    for (const x of external) m.set(x.fecha, [...(m.get(x.fecha) || []), x])
    for (const list of Array.from(m.values())) list.sort((a, b) => (a.hora || '').localeCompare(b.hora || ''))
    return m
  }, [external])
  const blogByDay = useMemo(() => {
    const m = new Map<string, PlanBlogItem[]>()
    for (const b of blog) m.set(b.fecha, [...(m.get(b.fecha) || []), b])
    return m
  }, [blog])
  // Las cifras cuentan todo lo que se ve (según los canales que no estén ocultos): calendario del CRM, Zernio y blog
  const summary = useMemo(() => summarizePlan(items, data?.goals ?? null, todayStr()), [items, data])
  const extPublished = external.filter((x) => x.estado === 'publicada' || x.estado === 'parcial').length
  const extUpcoming = external.filter((x) => x.estado === 'programada' || x.estado === 'publicando').length
  const extErrors = external.filter((x) => x.estado === 'error').length
  const blogPublished = blog.filter((b) => b.estado === 'publicado').length
  const totalPieces = summary.total + external.length + blog.length
  const publishedPieces = summary.publicados + extPublished + blogPublished
  const autoPending = items.filter((i) => i.auto_publicar && i.pub_estado === 'pendiente').length + extUpcoming
  const errors = [...items.filter((i) => i.pub_estado === 'error'), ...Array(extErrors).fill(null)]
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const i of data?.items ?? []) c[i.canal] = (c[i.canal] || 0) + 1
    c.blog = (c.blog || 0) + (data?.blog?.length ?? 0)
    for (const x of data?.external ?? []) c[x.canal] = (c[x.canal] || 0) + 1
    return c
  }, [data])
  const today = todayStr()

  const openNew = (fecha?: string, canal?: string) => setDraft(emptyDraft(fecha || (today >= range.since && today <= range.until ? today : range.since), canal))
  const openEdit = (it: PlanItem) =>
    setDraft({
      id: it.id,
      fecha: it.fecha,
      hora: it.hora ?? '',
      titulo: it.titulo,
      formato: it.formato,
      canal: it.canal,
      pilar: it.pilar ?? '',
      sector: it.sector ?? '',
      estado: it.estado,
      responsable: it.responsable ?? '',
      enlace: it.enlace ?? '',
      notas: it.notas ?? '',
      texto: it.texto ?? '',
      media: it.media ?? [],
      auto_publicar: it.auto_publicar,
      yt_titulo: it.yt_titulo ?? '',
      tiktok_ok: it.tiktok_ok,
      pub_estado: it.pub_estado,
      pub_error: it.pub_error,
    })

  const payload = (d: Draft) => ({
    fecha: d.fecha,
    hora: d.hora || null,
    titulo: d.titulo,
    formato: d.formato,
    canal: d.canal,
    pilar: d.pilar || null,
    sector: d.sector || null,
    estado: d.auto_publicar && d.estado === 'idea' ? 'programado' : d.estado,
    responsable: d.responsable || null,
    enlace: d.enlace || null,
    notas: d.notas || null,
    texto: d.texto || null,
    media: d.media,
    auto_publicar: AUTO_CHANNELS.includes(d.canal) ? d.auto_publicar : false,
    yt_titulo: d.yt_titulo || null,
    tiktok_ok: d.tiktok_ok,
  })

  const save = async (andPublish = false) => {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const r = await fetch(draft.id ? `/api/marketing/plan?id=${draft.id}` : '/api/marketing/plan', {
        method: draft.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload(draft)),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar')
      const id = (j.item?.id as number | undefined) ?? draft.id
      if (andPublish && id) {
        setPublishing(true)
        const p = await fetch(`/api/marketing/plan-publish?id=${id}`, { method: 'POST' })
        const pj = await p.json().catch(() => ({}))
        if (!p.ok) throw new Error(pj.error || 'No se pudo publicar')
      }
      setDraft(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
      setPublishing(false)
      await load()
    }
  }

  const remove = async () => {
    if (!draft?.id) return
    if (!window.confirm('¿Borrar esta pieza del calendario? Si ya se ha publicado, en la red sigue publicada.')) return
    setSaving(true)
    try {
      const r = await fetch(`/api/marketing/plan?id=${draft.id}`, { method: 'DELETE' })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo borrar')
      setDraft(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  const moveTo = async (id: number, fecha: string) => {
    const it = data?.items.find((x) => x.id === id)
    if (!it || it.fecha === fecha || it.pub_estado === 'publicado') return
    setData((d) => (d ? { ...d, items: d.items.map((x) => (x.id === id ? { ...x, fecha } : x)) } : d))
    await fetch(`/api/marketing/plan?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fecha }) })
    void load()
  }

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || !draft) return
    setError(null)
    for (const f of Array.from(files)) {
      try {
        const media = await new Promise<PlanMedia[]>((resolve, reject) => {
          const xhr = new XMLHttpRequest()
          const fd = new FormData()
          fd.append('file', f)
          xhr.open('POST', '/api/marketing/plan-media')
          xhr.upload.onprogress = (e) => e.lengthComputable && setUpload({ name: f.name, pct: Math.round((e.loaded / e.total) * 100) })
          xhr.onload = () => {
            const j = (() => {
              try {
                return JSON.parse(xhr.responseText)
              } catch {
                return {}
              }
            })()
            if (xhr.status >= 200 && xhr.status < 300) resolve(j.media ?? [])
            else reject(new Error(j.error || 'No se pudo subir'))
          }
          xhr.onerror = () => reject(new Error('No se pudo subir'))
          setUpload({ name: f.name, pct: 0 })
          xhr.send(fd)
        })
        setDraft((d) => (d ? { ...d, media: [...d.media, ...media].slice(0, 10) } : d))
      } catch (e) {
        setError(`${f.name}: ${e instanceof Error ? e.message : 'Error'}`)
      }
    }
    setUpload(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const saveGoals = async () => {
    if (!goals) return
    setSaving(true)
    try {
      const r = await fetch('/api/marketing/plan', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(goals) })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar')
      setGoalsOpen(false)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  const isAuto = draft ? AUTO_CHANNELS.includes(draft.canal) : false
  const problems = draft && isAuto ? publishProblems({ canal: draft.canal as PlanItem['canal'], formato: draft.formato as PlanItem['formato'], media: draft.media, texto: draft.texto, tiktok_ok: draft.tiktok_ok }) : []
  const pubReady = data?.publishing
  const sourceMissing =
    draft && isAuto
      ? !pubReady?.media
        ? 'Falta NEXT_PUBLIC_BASE_URL en el servidor: sin ella las redes no pueden descargar los archivos.'
        : draft.canal === 'instagram' && !pubReady?.instagram
          ? 'Instagram no está conectado (META_INSTAGRAM_TOKEN).'
          : draft.canal !== 'instagram' && !pubReady?.zernio
            ? 'Zernio no está conectado (ZERNIO_API_KEY).'
            : null
      : null
  const locked = draft?.pub_estado === 'publicado' || draft?.pub_estado === 'publicando'
  const agendaDays = useMemo(() => {
    const set = new Set<string>([...items.map((i) => i.fecha), ...blog.map((b) => b.fecha), ...external.map((x) => x.fecha)])
    return Array.from(set).sort()
  }, [items, blog, external])

  return (
    <div className="space-y-4">
      {/* Una sola fila: vista, canales (se deslizan si no caben) y acciones */}
      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <div className="inline-flex shrink-0 rounded-xl border border-gray-200 bg-white p-0.5">
          {(['mes', 'agenda'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium', view === v ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900')}
            >
              {v === 'mes' ? <CalendarDays className="h-4 w-4" /> : <List className="h-4 w-4" />}
              {v === 'mes' ? 'Calendario' : 'Agenda'}
            </button>
          ))}
        </div>
        {/* Canales: con su color si se ven; en blanco si están ocultos. Pulsa para ocultar o enseñar */}
        <div className="hide-scrollbar order-last -mx-1 flex w-full min-w-0 gap-1.5 overflow-x-auto px-1 py-0.5 lg:order-none lg:mx-0 lg:w-auto lg:flex-1 lg:px-0 lg:[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)] lg:pr-6">
          {PLAN_CHANNELS.map((c) => {
            const off = hidden.includes(c.id)
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setHidden((h) => (h.includes(c.id) ? h.filter((x) => x !== c.id) : [...h, c.id]))}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors',
                  off ? 'border-gray-200 bg-white text-gray-400 line-through decoration-gray-300' : 'border-transparent'
                )}
                style={off ? undefined : { background: c.bg, color: c.text }}
                title={off ? 'Oculto: pulsa para enseñarlo' : 'Pulsa para ocultarlo'}
              >
                <ChannelIcon canal={c.id} className="h-3.5 w-3.5" />
                {c.label}
                {counts[c.id] ? <span className={cn('rounded-full px-1.5 tabular-nums', off ? 'bg-gray-100' : 'bg-white/25')}>{counts[c.id]}</span> : null}
              </button>
            )
          })}
        </div>
        <div className="ml-auto flex shrink-0 gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-xl"
            title="Objetivos del mes"
            onClick={() => {
              setGoals(data?.goals ?? null)
              setGoalsOpen(true)
            }}
            disabled={!data}
          >
            <Target className="h-4 w-4 2xl:mr-1.5" />
            <span className="hidden 2xl:inline">Objetivos</span>
          </Button>
          <Button size="sm" className="h-9 rounded-xl" onClick={() => openNew()}>
            <Plus className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Nueva pieza</span>
          </Button>
        </div>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { l: 'Piezas', v: `${totalPieces}${data?.goals.piezas_objetivo != null ? ` / ${data.goals.piezas_objetivo}` : ''}`, s: `${summary.total} del calendario · ${external.length} de Zernio · ${blog.length} del blog` },
          { l: 'Se publican solas', v: String(autoPending), s: 'Programadas en el CRM o en Zernio', icon: Zap },
          { l: 'Publicadas', v: String(publishedPieces), s: `${summary.en_curso + extUpcoming} programadas o en preparación` },
          { l: errors.length ? 'Con error al publicar' : 'Atrasadas', v: String(errors.length || summary.atrasados), s: errors.length ? 'pulsa la pieza o ábrela en Zernio para ver el motivo' : 'fecha pasada sin publicar', warn: errors.length > 0 || summary.atrasados > 0 },
        ].map((k) => (
          <div key={k.l} className={cn('rounded-2xl border bg-white px-4 py-3 shadow-sm', k.warn ? 'border-amber-300' : 'border-gray-200/80')}>
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
              {k.icon && <k.icon className="h-3 w-3" />}
              {k.l}
            </p>
            <p className={cn('mt-1 text-xl font-semibold tabular-nums', k.warn ? 'text-amber-700' : 'text-gray-900')}>{k.v}</p>
            <p className="mt-0.5 truncate text-[11px] text-gray-400">{k.s}</p>
          </div>
        ))}
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {loading && !data ? (
        <div className="h-96 animate-pulse rounded-2xl bg-gray-100" />
      ) : view === 'mes' ? (
        <Card className="overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-7 border-b border-gray-100 bg-gray-50 text-center text-[11px] font-medium uppercase tracking-wide text-gray-500">
                {WEEKDAYS.map((d) => (
                  <div key={d} className="py-2">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {rangeGrid(range).map((day, i) => (
                  <div
                    key={i}
                    onDragOver={(e) => {
                      if (!day) return
                      e.preventDefault()
                      setDragOver(day)
                    }}
                    onDragLeave={() => setDragOver(null)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setDragOver(null)
                      const id = Number(e.dataTransfer.getData('text/plain'))
                      if (day && id) void moveTo(id, day)
                    }}
                    onDoubleClick={() => day && openNew(day)}
                    className={cn(
                      'group min-h-[124px] border-b border-r border-gray-100 p-1.5 transition-colors',
                      !day && 'bg-gray-50/50',
                      day && day < today && 'bg-gray-50/40',
                      day === today && 'bg-emerald-50/50',
                      !!day && dragOver === day && 'bg-blue-50 ring-2 ring-inset ring-blue-300'
                    )}
                  >
                    {day && (
                      <>
                        <div className="mb-1 flex items-center justify-between">
                          <span
                            className={cn(
                              'flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums',
                              day === today ? 'bg-emerald-600 font-bold text-white' : 'text-gray-400'
                            )}
                          >
                            {Number(day.slice(8))}
                            {(day.endsWith('-01') || day === range.since) && (
                              <span className="ml-0.5">{new Date(`${day}T12:00:00`).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => openNew(day)}
                            className="rounded p-0.5 text-gray-300 opacity-0 hover:bg-gray-100 hover:text-gray-700 group-hover:opacity-100"
                            title="Añadir pieza este día"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="space-y-1">
                          {(byDay.get(day) || []).map((it) => (
                            <Chip
                              key={it.id}
                              it={it}
                              onClick={() => openEdit(it)}
                              draggable={it.pub_estado !== 'publicado'}
                              onDragStart={(e) => e.dataTransfer.setData('text/plain', String(it.id))}
                            />
                          ))}
                          {(blogByDay.get(day) || []).map((b) => (
                            <BlogChip key={b.id} b={b} />
                          ))}
                          {(externalByDay.get(day) || []).map((x) => (
                            <ExternalChip key={x.id} e={x} />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="border-t border-gray-100 px-3 py-2 text-[11px] text-gray-400">
            Arrastra una pieza a otro día para moverla · doble clic en un día para añadir · <Zap className="inline h-3 w-3" /> se publica sola ·{' '}
            <CheckCircle className="inline h-3 w-3" /> publicada · borde discontinuo = programado en Zernio (solo se ve) · el blog lo programa su módulo
          </p>
        </Card>
      ) : (
        <Card className="shadow-sm">
          <CardContent className="p-0">
            {agendaDays.length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-400">No hay nada este mes. Pulsa «Nueva pieza» para empezar.</p>
            ) : (
              agendaDays.map((d) => (
                <div key={d} className={cn('border-b border-gray-100 px-4 py-3 last:border-0', d === today && 'bg-emerald-50/40')}>
                  <p className={cn('mb-2 text-xs font-semibold uppercase tracking-wide', d === today ? 'text-emerald-700' : d < today ? 'text-gray-400' : 'text-gray-600')}>
                    {d === today ? 'Hoy · ' : ''}
                    {dayLabel(d)}
                  </p>
                  <div className="space-y-1.5">
                    {(byDay.get(d) || []).map((it) => {
                      const ch = channelMeta(it.canal)
                      const late = it.estado !== 'publicado' && it.fecha < today
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => openEdit(it)}
                          className="flex w-full items-center gap-3 rounded-xl border border-gray-100 bg-white px-3 py-2 text-left hover:border-gray-300"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: ch.bg, color: ch.text }}>
                            <ChannelIcon canal={it.canal} className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-gray-900">{it.titulo}</span>
                            <span className="block truncate text-xs text-gray-500">
                              {it.hora ? `${it.hora} · ` : ''}
                              {ch.label} · {labelOf(PLAN_FORMATS, it.formato)}
                              {it.responsable ? ` · ${it.responsable}` : ''}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 text-xs">
                            {it.pub_estado === 'error' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700">
                                <AlertCircle className="h-3 w-3" /> Error
                              </span>
                            ) : it.auto_publicar && it.pub_estado === 'pendiente' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700">
                                <Zap className="h-3 w-3" /> Se publica sola
                              </span>
                            ) : (
                              <span className="rounded-full px-2 py-0.5 font-medium" style={{ color: statusColor(it.estado), background: `${statusColor(it.estado)}1a` }}>
                                {late ? 'Atrasada' : labelOf(PLAN_STATUSES, it.estado)}
                              </span>
                            )}
                            {it.enlace && (
                              <a href={it.enlace} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-gray-300 hover:text-gray-700">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </span>
                        </button>
                      )
                    })}
                    {(externalByDay.get(d) || []).map((x) => (
                      <div key={x.id} className="flex items-center gap-3 rounded-xl border border-dashed border-gray-200 bg-white px-3 py-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: channelMeta(x.canal).bg, color: channelMeta(x.canal).text }}>
                          <ChannelIcon canal={x.canal} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">{x.titulo}</span>
                          <span className="block text-xs text-gray-500">
                            {x.hora ? `${x.hora} · ` : ''}
                            {x.red} · {EXT_ESTADO[x.estado]}
                          </span>
                        </span>
                        {x.url && (
                          <a href={x.url} target="_blank" rel="noreferrer" className="shrink-0 text-gray-400 hover:text-gray-700" title="Abrir">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))}
                    {(blogByDay.get(d) || []).map((b) => (
                      <a
                        key={b.id}
                        href={b.url ?? '/marketing?tab=blog'}
                        target={b.url ? '_blank' : undefined}
                        rel="noreferrer"
                        className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white px-3 py-2 hover:border-gray-300"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: channelMeta('blog').bg, color: '#fff' }}>
                          <BookOpen className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-gray-900">{b.titulo}</span>
                          <span className="block text-xs text-gray-500">
                            {b.hora ? `${b.hora} · ` : ''}Blog · {b.estado === 'publicado' ? 'publicado' : 'programado en el módulo Blog'}
                          </span>
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Crear / editar pieza */}
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Editar pieza' : 'Nueva pieza'}</DialogTitle>
            <DialogDescription>
              {isAuto ? 'Sube el archivo y el texto, elige día y hora y marca «Publicar sola»: el CRM la publica a su hora.' : 'Apúntalo en el calendario para que todo el equipo lo vea.'}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              {/* Canal */}
              <div>
                <Lbl>Canal</Lbl>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {PLAN_CHANNELS.map((c) => {
                    const on = draft.canal === c.id
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={locked}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            canal: c.id,
                            formato: (formatsOf(c.id) as readonly { id: string }[]).some((f) => f.id === draft.formato) ? draft.formato : formatsOf(c.id)[0]?.id ?? 'tarea',
                            auto_publicar: c.auto ? draft.auto_publicar : false,
                          })
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all',
                          on ? 'border-transparent shadow-md' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
                        )}
                        style={on ? { background: c.bg, color: c.text } : undefined}
                      >
                        <ChannelIcon canal={c.id} className="h-3.5 w-3.5" />
                        <span className="truncate">{c.label}</span>
                        {c.auto && <Zap className={cn('ml-auto h-3 w-3 shrink-0', on ? 'opacity-80' : 'text-gray-300')} />}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Formato */}
              <div>
                <Lbl>Qué es</Lbl>
                <div className="flex flex-wrap gap-1.5">
                  {formatsOf(draft.canal).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      disabled={locked}
                      onClick={() => setDraft({ ...draft, formato: f.id })}
                      className={cn('rounded-full px-3 py-1.5 text-xs font-medium', draft.formato === f.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_150px_110px]">
                <div>
                  <Lbl>Título (para el equipo)</Lbl>
                  <input
                    className={field}
                    value={draft.titulo}
                    onChange={(e) => setDraft({ ...draft, titulo: e.target.value })}
                    placeholder={draft.canal === 'email' ? 'Ej.: Lanzar campaña Fincas Lote 5' : 'Ej.: Reel «¿Cuántas llamadas pierde tu despacho?»'}
                  />
                </div>
                <div>
                  <Lbl>Día</Lbl>
                  <input type="date" className={field} value={draft.fecha} disabled={locked} onChange={(e) => setDraft({ ...draft, fecha: e.target.value })} />
                </div>
                <div>
                  <Lbl>Hora</Lbl>
                  <input type="time" className={field} value={draft.hora} disabled={locked} onChange={(e) => setDraft({ ...draft, hora: e.target.value })} />
                </div>
              </div>

              {/* Publicación (Instagram, YouTube, TikTok) */}
              {isAuto && (
                <div className="space-y-3 rounded-2xl border border-gray-200 bg-gray-50/60 p-3">
                  {draft.canal === 'youtube' && (
                    <div>
                      <Lbl>Título en YouTube ({draft.yt_titulo.length}/100)</Lbl>
                      <input className={field} maxLength={100} value={draft.yt_titulo} disabled={locked} onChange={(e) => setDraft({ ...draft, yt_titulo: e.target.value })} placeholder="Si lo dejas vacío, el título de arriba" />
                    </div>
                  )}
                  <div>
                    <Lbl>
                      {draft.canal === 'youtube' ? 'Descripción' : 'Texto de la publicación'} ({draft.texto.length}/{LIMITS[draft.canal]})
                    </Lbl>
                    <textarea
                      rows={4}
                      className={cn(field, draft.texto.length > (LIMITS[draft.canal] ?? 99999) && 'border-red-300')}
                      value={draft.texto}
                      disabled={locked}
                      onChange={(e) => setDraft({ ...draft, texto: e.target.value })}
                      placeholder="El texto tal cual saldrá publicado, con sus hashtags"
                    />
                  </div>
                  <div>
                    <Lbl>
                      {draft.canal === 'instagram' && draft.formato === 'carrusel' ? 'Imágenes o vídeos (de 2 a 10, en orden)' : draft.canal === 'instagram' && draft.formato !== 'reel' ? 'Imagen o vídeo' : 'Vídeo (vertical 9:16)'}
                    </Lbl>
                    <div className="flex flex-wrap gap-2">
                      {draft.media.map((m, idx) => (
                        <div key={m.id} className="group relative h-24 w-20 overflow-hidden rounded-xl border border-gray-200 bg-white">
                          {m.kind === 'image' ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={m.url} alt={m.name} className="h-full w-full object-cover" />
                          ) : (
                            <video src={m.url} className="h-full w-full object-cover" muted />
                          )}
                          <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{idx + 1}</span>
                          <span className="absolute bottom-1 left-1 text-white">{m.kind === 'video' ? <Film className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}</span>
                          {!locked && (
                            <button
                              type="button"
                              onClick={() => setDraft({ ...draft, media: draft.media.filter((x) => x.id !== m.id) })}
                              className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100"
                              aria-label="Quitar"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                      {!locked && draft.media.length < 10 && (
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault()
                            void uploadFiles(e.dataTransfer.files)
                          }}
                          disabled={!!upload}
                          className="flex h-24 w-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 bg-white text-[10px] text-gray-500 hover:border-gray-400"
                        >
                          {upload ? (
                            <>
                              <span className="text-sm font-semibold text-gray-800">{upload.pct}%</span>
                              <span className="max-w-[70px] truncate">{upload.name}</span>
                            </>
                          ) : (
                            <>
                              <Upload className="h-4 w-4" />
                              Subir o arrastrar
                            </>
                          )}
                        </button>
                      )}
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                        multiple={draft.formato === 'carrusel'}
                        className="hidden"
                        onChange={(e) => void uploadFiles(e.target.files)}
                      />
                    </div>
                  </div>
                  {draft.canal === 'tiktok' && (
                    <label className="flex items-start gap-2 text-xs text-gray-600">
                      <input type="checkbox" className="mt-0.5" checked={draft.tiktok_ok} disabled={locked} onChange={(e) => setDraft({ ...draft, tiktok_ok: e.target.checked })} />
                      He revisado el vídeo y el texto y acepto que se publique en TikTok (pública, con comentarios, dúos y stitch). TikTok lo exige.
                    </label>
                  )}
                  <label className={cn('flex items-center justify-between gap-3 rounded-xl border bg-white px-3 py-2.5', draft.auto_publicar ? 'border-blue-300' : 'border-gray-200')}>
                    <span className="text-sm">
                      <span className="flex items-center gap-1.5 font-medium text-gray-900">
                        <Zap className="h-4 w-4 text-blue-600" /> Publicar sola a su hora
                      </span>
                      <span className="block text-xs text-gray-500">
                        {draft.canal === 'instagram' ? 'Con la API oficial de Meta' : 'A través de Zernio'} · el {draft.fecha ? dayLabel(draft.fecha) : '—'} a las {draft.hora || '10:00'}
                      </span>
                    </span>
                    <input type="checkbox" className="h-5 w-5" checked={draft.auto_publicar} disabled={locked} onChange={(e) => setDraft({ ...draft, auto_publicar: e.target.checked })} />
                  </label>
                  {sourceMissing && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{sourceMissing}</p>}
                  {(draft.auto_publicar || draft.id) && problems.length > 0 && draft.pub_estado !== 'publicado' && (
                    <ul className="space-y-0.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      {problems.map((p) => (
                        <li key={p}>· {p}</li>
                      ))}
                    </ul>
                  )}
                  {draft.pub_estado === 'error' && draft.pub_error && (
                    <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                      <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                      No se pudo publicar: {draft.pub_error}
                    </p>
                  )}
                  {draft.pub_estado === 'publicado' && (
                    <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <CheckCircle className="mr-1 inline h-3.5 w-3.5" />
                      Publicada.{' '}
                      {draft.enlace && (
                        <a href={draft.enlace} target="_blank" rel="noreferrer" className="font-medium underline">
                          Ver publicación
                        </a>
                      )}
                    </p>
                  )}
                  {draft.pub_estado === 'publicando' && (
                    <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-800">
                      <Clock className="mr-1 inline h-3.5 w-3.5" />
                      Publicándose ahora (los vídeos pueden tardar unos minutos)…
                    </p>
                  )}
                </div>
              )}

              {/* Organización */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Lbl>Estado</Lbl>
                  <Select value={draft.estado} onChange={(v) => setDraft({ ...draft, estado: v })} options={PLAN_STATUSES} />
                </div>
                <div>
                  <Lbl>Responsable</Lbl>
                  <input className={field} value={draft.responsable} onChange={(e) => setDraft({ ...draft, responsable: e.target.value })} placeholder="Quién se encarga" />
                </div>
                {['instagram', 'tiktok', 'youtube', 'linkedin', 'blog'].includes(draft.canal) && (
                  <>
                    <div>
                      <Lbl>Pilar</Lbl>
                      <Select value={draft.pilar} onChange={(v) => setDraft({ ...draft, pilar: v })} options={PLAN_PILLARS} empty="—" />
                    </div>
                    <div>
                      <Lbl>Sector</Lbl>
                      <Select value={draft.sector} onChange={(v) => setDraft({ ...draft, sector: v })} options={PLAN_SECTORS} empty="—" />
                    </div>
                  </>
                )}
                <div className="sm:col-span-2">
                  <Lbl>Enlace {isAuto ? '(se pone solo al publicar)' : ''}</Lbl>
                  <input className={field} value={draft.enlace} onChange={(e) => setDraft({ ...draft, enlace: e.target.value })} placeholder="https://…" />
                </div>
                <div className="sm:col-span-2">
                  <Lbl>Notas / guion</Lbl>
                  <textarea rows={3} className={field} value={draft.notas} onChange={(e) => setDraft({ ...draft, notas: e.target.value })} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
                {draft.id && (
                  <Button variant="outline" size="sm" className="rounded-xl text-red-600" onClick={remove} disabled={saving}>
                    <Trash2 className="mr-1.5 h-4 w-4" /> Borrar
                  </Button>
                )}
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setDraft(null)}>
                    Cancelar
                  </Button>
                  {isAuto && draft.pub_estado !== 'publicado' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      onClick={() => {
                        if (window.confirm(`¿Publicar ya en ${channelMeta(draft.canal).label}?`)) void save(true)
                      }}
                      disabled={saving || publishing || problems.length > 0 || !!sourceMissing || !draft.titulo.trim() || draft.pub_estado === 'publicando'}
                    >
                      <Send className="mr-1.5 h-4 w-4" />
                      {publishing ? 'Publicando…' : draft.pub_estado === 'error' ? 'Reintentar ahora' : 'Publicar ahora'}
                    </Button>
                  )}
                  <Button size="sm" className="rounded-xl" onClick={() => void save()} disabled={saving || !draft.titulo.trim() || (draft.auto_publicar && problems.length > 0)}>
                    {saving && !publishing ? 'Guardando…' : draft.auto_publicar && draft.pub_estado !== 'publicado' ? 'Programar' : 'Guardar'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Objetivos */}
      <Dialog open={goalsOpen} onOpenChange={setGoalsOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Objetivos del mes</DialogTitle>
          </DialogHeader>
          {goals && (
            <div className="space-y-3">
              {(
                [
                  ['piezas_objetivo', 'Piezas a publicar'],
                  ['reuniones_objetivo', 'Reuniones'],
                  ['clientes_objetivo', 'Clientes nuevos'],
                ] as const
              ).map(([k, l]) => (
                <div key={k}>
                  <Lbl>{l}</Lbl>
                  <input
                    type="number"
                    min={0}
                    className={field}
                    value={goals[k] ?? ''}
                    onChange={(e) => setGoals({ ...goals, [k]: e.target.value === '' ? null : Number(e.target.value) })}
                  />
                </div>
              ))}
              <div>
                <Lbl>Notas</Lbl>
                <textarea rows={3} className={field} value={goals.notas ?? ''} onChange={(e) => setGoals({ ...goals, notas: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setGoalsOpen(false)}>
                  Cancelar
                </Button>
                <Button size="sm" className="rounded-xl" onClick={saveGoals} disabled={saving}>
                  Guardar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
