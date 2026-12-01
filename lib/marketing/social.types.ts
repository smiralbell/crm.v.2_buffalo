/**
 * Redes sociales: tipos y cálculos puros. Fuentes acordadas (30-nov-2026):
 * Instagram oficial → API oficial de Meta (lib/marketing/instagram.ts) · YouTube Shorts y TikTok oficiales → Zernio · LinkedIn → a mano (de momento).
 */
import type { PlanItem, PlanPillar } from '@/lib/marketing/plan.types'
import { PLAN_PILLARS, PLAN_FORMATS, labelOf } from '@/lib/marketing/plan.types'

export const NETWORKS = [
  { id: 'instagram', label: 'Instagram', source: 'Meta (oficial)' },
  { id: 'youtube', label: 'YouTube Shorts', source: 'Zernio' },
  { id: 'tiktok', label: 'TikTok', source: 'Zernio' },
  { id: 'linkedin', label: 'LinkedIn', source: 'A mano' },
] as const
export type Network = (typeof NETWORKS)[number]['id']
export const networkLabel = (n: string) => NETWORKS.find((x) => x.id === n)?.label ?? n

export const SOCIAL_FORMATS = ['reel', 'carrusel', 'post', 'historia', 'short', 'video'] as const
export type SocialFormat = (typeof SOCIAL_FORMATS)[number]

/** Una publicación, venga de donde venga. Los campos que una red no da van en null. */
export type SocialPost = {
  network: Network
  external_id: string
  source: 'zernio' | 'metricool' | 'meta' | 'manual'
  account: string | null
  url: string | null
  published_at: string // ISO
  formato: SocialFormat
  texto: string | null
  miniatura: string | null
  duracion_s: number | null
  vistas: number
  alcance: number | null
  me_gusta: number
  comentarios: number
  compartidos: number
  guardados: number | null
  tiempo_medio_s: number | null
  /** % medio del vídeo que se ve (Metricool «retention»; si falta, tiempo medio ÷ duración) */
  retencion_pct: number | null
  /** % que se va en los primeros 3 s (Instagram) */
  salto_pct: number | null
  seguidores_nuevos: number | null
  visitas_perfil: number | null
  clics: number | null
  plan_item_id: number | null
}
export type AccountDay = { fecha: string; network: Network; account: string; seguidores: number | null; seguidores_nuevos: number | null; alcance: number | null; visitas_perfil: number | null }

export type NetworkRow = {
  network: Network
  label: string
  source: string
  account: string | null
  piezas: number
  vistas: number
  interacciones: number
  retencion_pct: number | null
  seguidores_nuevos: number | null
  seguidores: number | null
  leads: number
  reuniones: number
}
export type InsightRow = { label: string; piezas: number; vistas_media: number; ratio: number | null }
export type PlanRow = {
  id: number
  fecha: string
  titulo: string
  canal: string
  formato: string
  estado: string
  /** publicado (con resultados) · programado · atrasado · pendiente */
  situacion: 'publicado' | 'programado' | 'atrasado' | 'pendiente'
  post: Pick<SocialPost, 'url' | 'vistas' | 'me_gusta' | 'comentarios' | 'guardados' | 'source'> | null
}
/** Lead que ha entrado por un canal orgánico (red social, web o asistente de IA) en las fechas elegidas. */
export type SocialLeadItem = {
  id: number
  name: string
  empresa: string | null
  channel: string
  channel_label: string
  created_at: string
  reunion: boolean
  estado: string | null
}

export type SocialPostRow = SocialPost & { pilar: string | null; titulo_plan: string | null }

export type SocialData = {
  period: string
  /** Fechas que cubre (YYYY-MM-DD, ambas incluidas) */
  range: { since: string; until: string }
  red: Network | null
  demo: boolean
  connected: Record<Network, boolean>
  last_sync: string | null
  kpis: {
    leads: number
    reuniones: number
    publicadas: number
    planificadas: number
    plan_publicadas: number
    vistas: number
    vistas_prev: number
    seguidores_nuevos: number | null
    seguidores: number | null
    alcance: number | null
    interacciones: number
    /** interacciones ÷ alcance (o ÷ vistas si no hay alcance), en % */
    engagement_pct: number | null
    guardados: number | null
    compartidos: number
  }
  redes: NetworkRow[]
  top: SocialPostRow[]
  /** Todas las piezas de las fechas (sin historias), de la más reciente a la más antigua */
  posts: SocialPostRow[]
  accounts: AccountDay[]
  lead_items: SocialLeadItem[]
  por_pilar: InsightRow[]
  por_formato: InsightRow[]
  por_duracion: (InsightRow & { retencion_pct: number | null })[]
  por_dia: InsightRow[]
  por_hora: InsightRow[]
  plan: PlanRow[]
  alerts: { tone: 'good' | 'warn' | 'bad' | 'neutral'; text: string }[]
}

const r1 = (n: number) => Math.round(n * 10) / 10
export const interactions = (p: SocialPost) => p.me_gusta + p.comentarios + p.compartidos + (p.guardados ?? 0)
export const retention = (p: SocialPost): number | null =>
  p.retencion_pct ?? (p.tiempo_medio_s != null && p.duracion_s ? Math.min(100, r1((p.tiempo_medio_s / p.duracion_s) * 100)) : null)
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null)
  return v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null
}
const ymd = (iso: string) => iso.slice(0, 10)
const days = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000
const norm = (u: string | null | undefined) => (u || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '')

/** Une cada pieza del calendario con su publicación: por id, por enlace o por red + fecha (±1 día). */
export function matchPlan(items: PlanItem[], posts: SocialPost[]): Map<number, SocialPost> {
  const out = new Map<number, SocialPost>()
  const used = new Set<string>()
  const key = (p: SocialPost) => `${p.network}:${p.external_id}`
  for (const p of posts) if (p.plan_item_id != null && items.some((i) => i.id === p.plan_item_id)) {
    out.set(p.plan_item_id, p)
    used.add(key(p))
  }
  for (const i of items) {
    if (out.has(i.id) || !i.enlace) continue
    const p = posts.find((x) => !used.has(key(x)) && x.url && norm(x.url) === norm(i.enlace))
    if (p) {
      out.set(i.id, p)
      used.add(key(p))
    }
  }
  for (const i of items) {
    if (out.has(i.id)) continue
    const cands = posts.filter((x) => !used.has(key(x)) && x.network === i.canal && days(ymd(x.published_at), i.fecha) <= 1)
    if (cands.length === 1) {
      out.set(i.id, cands[0])
      used.add(key(cands[0]))
    }
  }
  return out
}

function insight<T extends string>(posts: SocialPost[], keyOf: (p: SocialPost) => T | null, labelOfKey: (k: T) => string): InsightRow[] {
  const all = posts.length ? posts.reduce((s, p) => s + p.vistas, 0) / posts.length : 0
  const g = new Map<T, SocialPost[]>()
  for (const p of posts) {
    const k = keyOf(p)
    if (k != null) g.set(k, [...(g.get(k) ?? []), p])
  }
  return Array.from(g.entries())
    .map(([k, ps]) => {
      const m = ps.reduce((s, p) => s + p.vistas, 0) / ps.length
      return { label: labelOfKey(k), piezas: ps.length, vistas_media: Math.round(m), ratio: all > 0 ? r1(m / all) : null }
    })
    .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))
}
export const durationBucket = (s: number | null) => (s == null ? null : s <= 20 ? '≤ 20 s' : s <= 35 ? '21-35 s' : s <= 60 ? '36-60 s' : '> 60 s')

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
/** Día de la semana y hora de publicación en hora de Madrid. */
export function madridParts(iso: string): { weekday: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(new Date(iso))
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun'
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24
  return { weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd), hour }
}
export const hourBucket = (h: number) => (h < 10 ? 'Mañana temprano (antes de 10 h)' : h < 14 ? 'Mañana (10–14 h)' : h < 18 ? 'Tarde (14–18 h)' : h < 21 ? 'Tarde-noche (18–21 h)' : 'Noche (21 h o más)')

/** Monthly → rango del mes (para llamadas antiguas con solo period). */
function monthRange(period: string): { since: string; until: string } {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return { since: `${period}-01`, until: `${period}-${String(last).padStart(2, '0')}` }
}

const ORGANIC_LEAD_CHANNELS = ['web', 'ai_search', 'instagram', 'youtube', 'tiktok', 'linkedin']

export function buildSocialData(input: {
  period: string
  since?: string
  until?: string
  red: Network | null
  demo?: boolean
  last_sync: string | null
  posts: SocialPost[]
  prevVistas: Partial<Record<Network, number>>
  accounts: AccountDay[]
  planItems: PlanItem[]
  leads: Partial<Record<Network, { leads: number; reuniones: number }>>
  /** Si llega, manda sobre `leads` (cuenta por red y lista para la pantalla) */
  leadItems?: SocialLeadItem[]
  today?: string
}): SocialData {
  const today = input.today ?? new Date().toISOString().slice(0, 10)
  const range = input.since && input.until ? { since: input.since, until: input.until } : monthRange(input.period)
  const nets = (NETWORKS.map((n) => n.id) as Network[]).filter((n) => !input.red || n === input.red)
  const leadItems = (input.leadItems ?? []).filter((l) => (input.red ? l.channel === input.red : ORGANIC_LEAD_CHANNELS.includes(l.channel)))
  const leadsOf = (n: Network) =>
    input.leadItems
      ? { leads: leadItems.filter((l) => l.channel === n).length, reuniones: leadItems.filter((l) => l.channel === n && l.reunion).length }
      : input.leads[n]
  const posts = input.posts.filter((p) => nets.includes(p.network))
  const plan = input.planItems.filter((i) => nets.includes(i.canal as Network))
  const matched = matchPlan(plan, posts)
  const planOf = new Map<string, PlanItem>()
  for (const [id, p] of Array.from(matched.entries())) {
    const it = plan.find((x) => x.id === id)
    if (it) planOf.set(`${p.network}:${p.external_id}`, it)
  }
  const lastAcc = (n: Network) => {
    const a = input.accounts.filter((x) => x.network === n).sort((x, y) => x.fecha.localeCompare(y.fecha))
    return a.length ? a[a.length - 1] : null
  }
  const redes: NetworkRow[] = nets.map((n) => {
    const ps = posts.filter((p) => p.network === n)
    const acc = input.accounts.filter((x) => x.network === n)
    const nuevos = acc.some((x) => x.seguidores_nuevos != null)
      ? acc.reduce((s, x) => s + (x.seguidores_nuevos ?? 0), 0)
      : ps.some((p) => p.seguidores_nuevos != null)
      ? ps.reduce((s, p) => s + (p.seguidores_nuevos ?? 0), 0)
      : null
    const meta = NETWORKS.find((x) => x.id === n)!
    return {
      network: n,
      label: meta.label,
      source: meta.source,
      account: lastAcc(n)?.account ?? ps.find((p) => p.account)?.account ?? null,
      piezas: ps.length,
      vistas: ps.reduce((s, p) => s + p.vistas, 0),
      interacciones: ps.reduce((s, p) => s + interactions(p), 0),
      retencion_pct: avg(ps.filter((p) => p.formato !== 'carrusel' && p.formato !== 'post').map(retention)),
      seguidores_nuevos: nuevos,
      seguidores: lastAcc(n)?.seguidores ?? null,
      leads: leadsOf(n)?.leads ?? 0,
      reuniones: leadsOf(n)?.reuniones ?? 0,
    }
  })
  const vistas = redes.reduce((s, x) => s + x.vistas, 0)
  const nuevosAll = redes.some((x) => x.seguidores_nuevos != null) ? redes.reduce((s, x) => s + (x.seguidores_nuevos ?? 0), 0) : null
  const pilarOf = (p: SocialPost) => (planOf.get(`${p.network}:${p.external_id}`)?.pilar ?? null) as PlanPillar | null
  const videos = posts.filter((p) => p.duracion_s != null)

  const planRows: PlanRow[] = plan
    .slice()
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((i) => {
      const p = matched.get(i.id) ?? null
      const situacion: PlanRow['situacion'] = p || i.estado === 'publicado' ? 'publicado' : i.estado === 'programado' ? 'programado' : i.fecha < today ? 'atrasado' : 'pendiente'
      return {
        id: i.id,
        fecha: i.fecha,
        titulo: i.titulo,
        canal: i.canal,
        formato: labelOf(PLAN_FORMATS, i.formato),
        estado: i.estado,
        situacion,
        post: p ? { url: p.url, vistas: p.vistas, me_gusta: p.me_gusta, comentarios: p.comentarios, guardados: p.guardados, source: p.source } : null,
      }
    })

  const connected = Object.fromEntries(
    (NETWORKS.map((n) => n.id) as Network[]).map((n) => [n, input.posts.some((p) => p.network === n && p.source !== 'manual') || input.accounts.some((a) => a.network === n)])
  ) as Record<Network, boolean>

  const alerts: SocialData['alerts'] = []
  const late = planRows.filter((p) => p.situacion === 'atrasado').length
  if (late) alerts.push({ tone: 'warn', text: `${late} ${late === 1 ? 'pieza del calendario con fecha pasada' : 'piezas del calendario con fecha pasada'} sin publicar ni programar` })
  const noResult = planRows.filter((p) => p.estado === 'publicado' && !p.post).length
  if (noResult) alerts.push({ tone: 'neutral', text: `${noResult} ${noResult === 1 ? 'pieza marcada como publicada no tiene' : 'piezas marcadas como publicadas no tienen'} resultados (pon el enlace o apúntalos a mano)` })
  for (const r of redes) {
    if (r.network !== 'linkedin' && !connected[r.network]) alerts.push({ tone: 'neutral', text: `${r.label} todavía no manda datos (${r.source})` })
    if (r.retencion_pct != null && r.retencion_pct < 30 && r.piezas >= 3) alerts.push({ tone: 'bad', text: `${r.label}: la gente ve de media solo el ${r.retencion_pct} % de cada vídeo. Revisa los primeros segundos` })
  }

  const withPlan = (p: SocialPost): SocialPostRow => {
    const it = planOf.get(`${p.network}:${p.external_id}`)
    return { ...p, pilar: it?.pilar ? labelOf(PLAN_PILLARS, it.pilar) : null, titulo_plan: it?.titulo ?? null }
  }
  const feed = posts.filter((p) => p.formato !== 'historia')
  const interTotal = feed.reduce((s, p) => s + interactions(p), 0)
  const alcanceKnown = feed.filter((p) => p.alcance != null)
  const alcance = alcanceKnown.length ? alcanceKnown.reduce((s, p) => s + (p.alcance ?? 0), 0) : null
  const interOfReach = alcanceKnown.reduce((s, p) => s + interactions(p), 0)
  const feedViews = feed.reduce((s, p) => s + p.vistas, 0)
  const engagement_pct = alcance && alcance > 0 ? r1((interOfReach / alcance) * 100) : feedViews > 0 ? r1((interTotal / feedViews) * 100) : null
  const guardKnown = feed.filter((p) => p.guardados != null)
  const accs = input.accounts.filter((a) => nets.includes(a.network))
  const seguidores = nets.some((n) => lastAcc(n)?.seguidores != null) ? nets.reduce((s, n) => s + (lastAcc(n)?.seguidores ?? 0), 0) : null

  return {
    period: input.period,
    range,
    red: input.red,
    demo: !!input.demo,
    connected,
    last_sync: input.last_sync,
    kpis: {
      leads: input.leadItems ? leadItems.length : redes.reduce((s, x) => s + x.leads, 0),
      reuniones: input.leadItems ? leadItems.filter((l) => l.reunion).length : redes.reduce((s, x) => s + x.reuniones, 0),
      publicadas: feed.length,
      planificadas: plan.length,
      plan_publicadas: planRows.filter((p) => p.situacion === 'publicado').length,
      vistas,
      vistas_prev: nets.reduce((s, n) => s + (input.prevVistas[n] ?? 0), 0),
      seguidores_nuevos: nuevosAll,
      seguidores,
      alcance,
      interacciones: interTotal,
      engagement_pct,
      guardados: guardKnown.length ? guardKnown.reduce((s, p) => s + (p.guardados ?? 0), 0) : null,
      compartidos: feed.reduce((s, p) => s + p.compartidos, 0),
    },
    redes,
    top: feed
      .slice()
      .sort((a, b) => b.vistas - a.vistas)
      .slice(0, 6)
      .map(withPlan),
    posts: feed
      .slice()
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .map(withPlan),
    accounts: accs.slice().sort((a, b) => a.fecha.localeCompare(b.fecha)),
    lead_items: leadItems.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)),
    por_dia: insight(feed, (p) => String(madridParts(p.published_at).weekday), (k) => WEEKDAYS[Number(k)]),
    por_hora: insight(feed, (p) => hourBucket(madridParts(p.published_at).hour), (k) => k),
    por_pilar: insight(posts, pilarOf, (k) => labelOf(PLAN_PILLARS, k)),
    por_formato: insight(posts.filter((p) => p.formato !== 'historia'), (p) => p.formato, (k) => ({ reel: 'Reel', carrusel: 'Carrusel', post: 'Post', historia: 'Historia', short: 'Short', video: 'Vídeo' })[k] ?? k),
    por_duracion: insight(videos, (p) => durationBucket(p.duracion_s), (k) => k).map((row) => ({
      ...row,
      retencion_pct: avg(videos.filter((p) => durationBucket(p.duracion_s) === row.label).map(retention)),
    })),
    plan: planRows,
    alerts,
  }
}

/** Datos inventados para ver la pantalla antes de conectar. */
export function demoSocialData(period: string, red: Network | null, today = `${period}-26`): SocialData {
  const d = (n: number, h = 8) => `${period}-${String(n).padStart(2, '0')}T0${h}:30:00Z`
  const P = (o: Partial<SocialPost> & Pick<SocialPost, 'network' | 'external_id' | 'published_at' | 'formato' | 'vistas'>): SocialPost => ({
    source: o.network === 'instagram' ? 'meta' : o.network === 'linkedin' ? 'manual' : 'zernio',
    account: o.network === 'instagram' ? 'buffalo.ia' : o.network === 'linkedin' ? 'Buffalo IA' : 'buffaloia',
    url: null, texto: null, miniatura: null, duracion_s: null, alcance: null, me_gusta: 0, comentarios: 0, compartidos: 0, guardados: null,
    tiempo_medio_s: null, retencion_pct: null, salto_pct: null, seguidores_nuevos: null, visitas_perfil: null, clics: null, plan_item_id: null, ...o,
  })
  const posts: SocialPost[] = [
    P({ network: 'instagram', external_id: 'ig1', published_at: d(3), formato: 'carrusel', vistas: 890, guardados: 41, me_gusta: 38, comentarios: 6, compartidos: 9, plan_item_id: 1 }),
    P({ network: 'instagram', external_id: 'ig2', published_at: d(4), formato: 'reel', vistas: 1240, duracion_s: 34, tiempo_medio_s: 14, retencion_pct: 58, salto_pct: 31, me_gusta: 52, comentarios: 9, compartidos: 14, guardados: 11, plan_item_id: 2 }),
    P({ network: 'instagram', external_id: 'ig3', published_at: d(10), formato: 'carrusel', vistas: 520, guardados: 22, me_gusta: 19, comentarios: 2, compartidos: 3, plan_item_id: 4 }),
    P({ network: 'instagram', external_id: 'ig4', published_at: d(12), formato: 'reel', vistas: 410, duracion_s: 19, tiempo_medio_s: 6, retencion_pct: 41, salto_pct: 52, me_gusta: 12, comentarios: 1, compartidos: 2, guardados: 1, plan_item_id: 5 }),
    P({ network: 'instagram', external_id: 'ig5', published_at: d(17), formato: 'carrusel', vistas: 610, guardados: 18, me_gusta: 24, comentarios: 3, compartidos: 4, plan_item_id: 7 }),
    P({ network: 'instagram', external_id: 'ig6', published_at: d(19), formato: 'reel', vistas: 640, duracion_s: 31, tiempo_medio_s: 12, retencion_pct: 55, salto_pct: 35, me_gusta: 21, comentarios: 3, compartidos: 5, guardados: 4, plan_item_id: 8 }),
    P({ network: 'youtube', external_id: 'yt1', texto: '¿Qué pasa con un WhatsApp a las 23:00?', published_at: d(4, 9), formato: 'short', vistas: 1150, duracion_s: 34, tiempo_medio_s: 15, me_gusta: 18, comentarios: 2, compartidos: 3 }),
    P({ network: 'youtube', external_id: 'yt2', texto: 'Un día en un despacho', published_at: d(12, 9), formato: 'short', vistas: 85, duracion_s: 19, tiempo_medio_s: 7, me_gusta: 2 }),
    P({ network: 'youtube', external_id: 'yt3', texto: 'Reseña de Alex', published_at: d(19, 9), formato: 'short', vistas: 980, duracion_s: 31, tiempo_medio_s: 13, me_gusta: 11, comentarios: 1 }),
    P({ network: 'youtube', external_id: 'yt4', texto: 'Cinco minutos', published_at: d(24, 9), formato: 'short', vistas: 925, duracion_s: 29, tiempo_medio_s: 12, me_gusta: 9 }),
    P({ network: 'tiktok', texto: '¿Qué pasa con un WhatsApp a las 23:00?', external_id: 'tk1', published_at: d(4, 7), formato: 'video', vistas: 240, duracion_s: 34, tiempo_medio_s: 9, me_gusta: 6, seguidores_nuevos: 2 }),
    P({ network: 'tiktok', external_id: 'tk2', published_at: d(12, 7), formato: 'video', vistas: 120, duracion_s: 19, tiempo_medio_s: 4, me_gusta: 3, seguidores_nuevos: 0 }),
    P({ network: 'tiktok', external_id: 'tk3', published_at: d(19, 7), formato: 'video', vistas: 250, duracion_s: 31, tiempo_medio_s: 8, me_gusta: 5, seguidores_nuevos: 1 }),
    P({ network: 'linkedin', external_id: 'li1', published_at: d(6), formato: 'post', vistas: 360, me_gusta: 22, comentarios: 5, compartidos: 1, plan_item_id: 3 }),
  ]
  const it = (id: number, dia: number, titulo: string, canal: string, formato: PlanItem['formato'], pilar: PlanPillar, estado: PlanItem['estado']): PlanItem => ({
    id, fecha: `${period}-${String(dia).padStart(2, '0')}`, titulo, formato, canal: canal as PlanItem['canal'], pilar, sector: null, estado,
    responsable: 'Ekaitz', enlace: null, notas: null, created_by: null, created_at: '', updated_at: '',
    hora: null, texto: null, media: [], auto_publicar: false, yt_titulo: null, tiktok_ok: false, pub_estado: null, pub_error: null, pub_at: null,
  })
  const planItems: PlanItem[] = [
    it(1, 3, '¿Cuántas horas facturables pierde tu despacho?', 'instagram', 'carrusel', 'dolor', 'publicado'),
    it(2, 4, 'Reel Alex · Kontactalia', 'instagram', 'reel', 'prueba', 'publicado'),
    it(3, 6, 'Lo que aprendimos de 136 reuniones', 'linkedin', 'post', 'autoridad', 'publicado'),
    it(4, 10, 'No automatices nada sin hacer esto antes', 'instagram', 'carrusel', 'autoridad', 'publicado'),
    it(5, 12, 'Un día en un despacho', 'instagram', 'reel', 'dolor', 'publicado'),
    it(6, 13, 'Post de Sergi: por qué rechazamos un proyecto', 'linkedin', 'post', 'opinion', 'publicado'),
    it(7, 17, '5 tareas que no deberían hacer tus abogados', 'instagram', 'carrusel', 'dolor', 'publicado'),
    it(8, 19, 'Reseña de Alex', 'instagram', 'reel', 'prueba', 'publicado'),
    it(9, 21, 'Demo bonita vs sistema que funciona', 'instagram', 'carrusel', 'opinion', 'diseno'),
    it(10, 27, 'Un día en un despacho (parte 2)', 'instagram', 'reel', 'dolor', 'programado'),
    it(11, 28, 'Resumen del mes', 'linkedin', 'post', 'equipo', 'guion'),
  ]
  return buildSocialData({
    period,
    red,
    demo: true,
    last_sync: new Date(Date.now() - 60 * 60_000).toISOString(),
    posts,
    prevVistas: { instagram: 2100, youtube: 1900, tiktok: 480, linkedin: 300 },
    accounts: [
      { fecha: `${period}-25`, network: 'instagram', account: 'buffalo.ia', seguidores: 612, seguidores_nuevos: 41, alcance: null, visitas_perfil: null },
      { fecha: `${period}-25`, network: 'youtube', account: 'buffaloia', seguidores: 96, seguidores_nuevos: 17, alcance: null, visitas_perfil: null },
    ],
    planItems,
    leads: { instagram: { leads: 3, reuniones: 1 }, linkedin: { leads: 2, reuniones: 1 } },
    today,
  })
}
