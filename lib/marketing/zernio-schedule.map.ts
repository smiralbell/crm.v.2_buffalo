import type { PlanChannel, PlanExternalItem } from '@/lib/marketing/plan.types'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

const CHANNEL: Record<string, PlanChannel> = { instagram: 'instagram', tiktok: 'tiktok', youtube: 'youtube', linkedin: 'linkedin' }

/** Fecha (YYYY-MM-DD) y hora (HH:MM) de un instante ISO, en la zona del post (Madrid por defecto). */
export function localParts(iso: string, tz = 'Europe/Madrid'): { fecha: string; hora: string } | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)
  } catch {
    return localParts(iso, 'Europe/Madrid')
  }
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { fecha: `${g('year')}-${g('month')}-${g('day')}`, hora: `${g('hour')}:${g('minute')}` }
}

function estadoOf(postStatus: string, platStatus: string): PlanExternalItem['estado'] | null {
  const s = (platStatus || postStatus).toLowerCase()
  if (s === 'scheduled' || s === 'pending' || s === 'queued') return 'programada'
  if (s === 'publishing') return 'publicando'
  if (s === 'published') return 'publicada'
  if (s === 'partial') return 'parcial'
  if (s === 'failed') return 'error'
  return null // borradores, cancelados, pendientes de aprobar…
}

/** Publicaciones de Zernio → piezas de solo lectura del calendario (una por red). Salta las que ya salen del propio calendario. */
export function mapZernioScheduled(posts: unknown[]): PlanExternalItem[] {
  const out: PlanExternalItem[] = []
  for (const raw of posts) {
    const p = obj(raw)
    if (str(p.externalId).startsWith('crm-plan-')) continue
    const id = str(p._id) || str(p.id)
    if (!id) continue
    const platforms = Array.isArray(p.platforms) ? p.platforms : []
    const content = str(p.content)
    for (let i = 0; i < platforms.length; i++) {
      const plat = obj(platforms[i])
      const red = str(plat.platform).toLowerCase()
      const estado = estadoOf(str(p.status), str(plat.status))
      const when = str(plat.publishedAt) || str(plat.scheduledFor) || str(p.scheduledFor)
      const parts = when ? localParts(when, str(p.timezone) || undefined) : null
      if (!red || !estado || !parts) continue
      const title = str(p.title) || str(obj(plat.platformSpecificData).title) || content.split('\n')[0].slice(0, 80) || 'Publicación de Zernio'
      out.push({
        id: `${id}:${i}`,
        fecha: parts.fecha,
        hora: parts.hora,
        titulo: title,
        canal: CHANNEL[red] ?? 'otro',
        red,
        estado,
        url: str(plat.platformPostUrl) || null,
      })
    }
  }
  return out
}
