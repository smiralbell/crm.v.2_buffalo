/** Planificación de marketing: el calendario de todo el marketing (redes, blog, web, email, anuncios, eventos) + objetivos del mes. */

export const PLAN_FORMATS = [
  { id: 'reel', label: 'Reel' },
  { id: 'carrusel', label: 'Carrusel' },
  { id: 'historia', label: 'Historia' },
  { id: 'post', label: 'Post' },
  { id: 'video', label: 'Vídeo' },
  { id: 'short', label: 'Short' },
  { id: 'articulo', label: 'Artículo' },
  { id: 'landing', label: 'Página / landing' },
  { id: 'seo', label: 'Mejora SEO' },
  { id: 'campana', label: 'Lanzar campaña' },
  { id: 'secuencia', label: 'Cambiar secuencia' },
  { id: 'evento', label: 'Evento' },
  { id: 'ponencia', label: 'Ponencia / webinar' },
  { id: 'tarea', label: 'Tarea' },
] as const

/**
 * Canales con su color de marca. `bg` puede ser un degradado (Instagram); `color` es el color plano para puntos y bordes.
 * `auto`: se puede publicar solo desde aquí (Instagram por la API de Meta; YouTube y TikTok por Zernio).
 */
export const PLAN_CHANNELS = [
  { id: 'instagram', label: 'Instagram', color: '#E1306C', bg: 'linear-gradient(45deg,#F58529 0%,#DD2A7B 50%,#8134AF 80%,#515BD4 100%)', text: '#fff', auto: true, formats: ['reel', 'carrusel', 'post', 'historia'] },
  { id: 'tiktok', label: 'TikTok', color: '#000000', bg: 'linear-gradient(135deg,#000 60%,#FE2C55 85%,#25F4EE 100%)', text: '#fff', auto: true, formats: ['video'] },
  { id: 'youtube', label: 'YouTube Shorts', color: '#FF0000', bg: '#FF0000', text: '#fff', auto: true, formats: ['short', 'video'] },
  { id: 'linkedin', label: 'LinkedIn', color: '#0A66C2', bg: '#0A66C2', text: '#fff', auto: false, formats: ['post', 'carrusel', 'video', 'articulo'] },
  { id: 'blog', label: 'Blog', color: '#0F9D76', bg: '#0F9D76', text: '#fff', auto: false, formats: ['articulo'] },
  { id: 'web', label: 'Web', color: '#0B7A5C', bg: 'linear-gradient(135deg,#0B7A5C,#14B8A6)', text: '#fff', auto: false, formats: ['landing', 'seo', 'tarea'] },
  { id: 'email', label: 'Email outreach', color: '#F97316', bg: '#F97316', text: '#fff', auto: false, formats: ['campana', 'secuencia', 'tarea'] },
  { id: 'meta_ads', label: 'Meta Ads', color: '#0866FF', bg: '#0866FF', text: '#fff', auto: false, formats: ['campana', 'tarea'] },
  { id: 'cold_calling', label: 'Cold calling', color: '#7C3AED', bg: '#7C3AED', text: '#fff', auto: false, formats: ['campana', 'tarea'] },
  { id: 'evento', label: 'Eventos', color: '#B45309', bg: '#B45309', text: '#fff', auto: false, formats: ['evento', 'ponencia', 'tarea'] },
  { id: 'otro', label: 'Otro', color: '#6B7280', bg: '#6B7280', text: '#fff', auto: false, formats: ['tarea'] },
] as const

export const channelMeta = (id: string) => PLAN_CHANNELS.find((c) => c.id === id) ?? PLAN_CHANNELS[PLAN_CHANNELS.length - 1]
/** Formatos que tienen sentido en un canal (el primero es el de por defecto). */
export const formatsOf = (canal: string) => {
  const ids = channelMeta(canal).formats as readonly string[]
  return PLAN_FORMATS.filter((f) => ids.includes(f.id))
}
/** Canales que se publican solos desde Planificación. */
export const AUTO_CHANNELS = PLAN_CHANNELS.filter((c) => c.auto).map((c) => c.id) as string[]

/** Archivo de una pieza (imagen o vídeo) guardado en el CRM, con su dirección pública para Instagram y Zernio. */
export type PlanMedia = { id: string; url: string; mime: string; kind: 'image' | 'video'; name: string; size: number }

export type PublishState = 'pendiente' | 'publicando' | 'publicado' | 'error'

export const PLAN_STATUSES = [
  { id: 'idea', label: 'Idea', color: '#9CA3AF' },
  { id: 'guion', label: 'Guion', color: '#A78BFA' },
  { id: 'diseno', label: 'Diseño / grabación', color: '#F59E0B' },
  { id: 'programado', label: 'Programado', color: '#3B82F6' },
  { id: 'publicado', label: 'Publicado', color: '#10B981' },
] as const

export const PLAN_PILLARS = [
  { id: 'dolor', label: 'Dolor' },
  { id: 'autoridad', label: 'Autoridad / método' },
  { id: 'prueba', label: 'Prueba / casos' },
  { id: 'opinion', label: 'Opinión' },
  { id: 'equipo', label: 'Equipo / marca' },
] as const

export const PLAN_SECTORS = [
  { id: 'legal', label: 'Sector legal' },
  { id: 'transversal', label: 'Transversal' },
] as const

export type PlanFormat = (typeof PLAN_FORMATS)[number]['id']
export type PlanChannel = (typeof PLAN_CHANNELS)[number]['id']
export type PlanStatus = (typeof PLAN_STATUSES)[number]['id']
export type PlanPillar = (typeof PLAN_PILLARS)[number]['id']
export type PlanSector = (typeof PLAN_SECTORS)[number]['id']

export type PlanItem = {
  id: number
  /** YYYY-MM-DD */
  fecha: string
  titulo: string
  formato: PlanFormat
  canal: PlanChannel
  pilar: PlanPillar | null
  sector: PlanSector | null
  estado: PlanStatus
  responsable: string | null
  enlace: string | null
  notas: string | null
  /** HH:MM (hora de Madrid) a la que se publica; null = sin hora */
  hora: string | null
  /** Texto de la publicación (pie de foto / descripción) */
  texto: string | null
  media: PlanMedia[]
  /** Se publica solo a su hora (Instagram, YouTube, TikTok) */
  auto_publicar: boolean
  /** Título del vídeo en YouTube */
  yt_titulo: string | null
  /** TikTok: la persona ha revisado el vídeo y acepta publicarlo (lo exige TikTok) */
  tiktok_ok: boolean
  pub_estado: PublishState | null
  pub_error: string | null
  pub_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/** Artículo del blog en el calendario (solo lectura: el blog se publica desde su módulo). */
export type PlanBlogItem = { id: string; fecha: string; hora: string | null; titulo: string; estado: string; url: string | null }

/** Publicación programada o publicada desde Zernio (solo lectura: se gestiona en Zernio). */
export type PlanExternalItem = {
  id: string
  fecha: string
  hora: string | null
  titulo: string
  canal: PlanChannel
  /** Nombre de la red tal y como la da Zernio (facebook, linkedin…) */
  red: string
  estado: 'programada' | 'publicando' | 'publicada' | 'parcial' | 'error'
  url: string | null
}

export type PlanGoals = {
  /** YYYY-MM */
  period: string
  piezas_objetivo: number | null
  reuniones_objetivo: number | null
  clientes_objetivo: number | null
  notas: string | null
}

export type PlanMonth = {
  period: string
  items: PlanItem[]
  /** Artículos del blog programados o publicados ese mes */
  blog?: PlanBlogItem[]
  /** Publicaciones programadas desde Zernio (también las que no salen del calendario del CRM) */
  external?: PlanExternalItem[]
  /** Qué publicaciones automáticas están listas en el servidor */
  publishing?: { instagram: boolean; zernio: boolean; media: boolean }
  goals: PlanGoals
  /** false si la tabla todavía no existe en la base de datos */
  ready: boolean
}

export type PlanSummary = {
  total: number
  publicados: number
  en_curso: number
  /** Fecha pasada y sin publicar */
  atrasados: number
  por_estado: Record<PlanStatus, number>
  por_canal: Partial<Record<PlanChannel, number>>
  piezas_objetivo: number | null
}

export const labelOf = <T extends { id: string; label: string }>(list: readonly T[], id: string | null | undefined) =>
  list.find((x) => x.id === id)?.label ?? id ?? '—'

/** Resumen del mes: lo usa el Panel general. `today` en YYYY-MM-DD. */
export function summarizePlan(items: PlanItem[], goals: PlanGoals | null, today: string): PlanSummary {
  const por_estado = { idea: 0, guion: 0, diseno: 0, programado: 0, publicado: 0 } as Record<PlanStatus, number>
  const por_canal: Partial<Record<PlanChannel, number>> = {}
  let atrasados = 0
  for (const it of items) {
    por_estado[it.estado] = (por_estado[it.estado] || 0) + 1
    por_canal[it.canal] = (por_canal[it.canal] || 0) + 1
    if (it.estado !== 'publicado' && it.fecha < today) atrasados += 1
  }
  const publicados = por_estado.publicado
  return {
    total: items.length,
    publicados,
    en_curso: items.length - publicados,
    atrasados,
    por_estado,
    por_canal,
    piezas_objetivo: goals?.piezas_objetivo ?? null,
  }
}
