import { mapZernioScheduled } from '@/lib/marketing/zernio-schedule.map'
import type { PlanExternalItem } from '@/lib/marketing/plan.types'

const BASE = 'https://zernio.com/api/v1'
let cache: { at: number; items: PlanExternalItem[] } | null = null

/**
 * Publicaciones que hay en Zernio (programadas, en curso, publicadas o con error), también las que no se
 * programaron desde el CRM. Se piden las más recientes y se recortan por fecha aquí (Zernio filtra por
 * otra fecha). Caché de 2 minutos: el calendario pide un mes tras otro.
 */
async function loadAll(): Promise<PlanExternalItem[]> {
  const key = (process.env.ZERNIO_API_KEY || '').trim()
  if (!key) return []
  if (cache && Date.now() - cache.at < 120_000) return cache.items
  const posts: unknown[] = []
  for (let page = 1; page <= 5; page++) {
    const url = new URL(`${BASE}/posts`)
    url.searchParams.set('limit', '100')
    url.searchParams.set('page', String(page))
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`Zernio /posts respondió ${res.status}`)
    const json = (await res.json().catch(() => ({}))) as { posts?: unknown[] }
    const list = Array.isArray(json.posts) ? json.posts : []
    posts.push(...list)
    if (list.length < 100) break
  }
  const items = mapZernioScheduled(posts)
  cache = { at: Date.now(), items }
  return items
}

export async function zernioInRange(from: string, to: string): Promise<PlanExternalItem[]> {
  return (await loadAll()).filter((i) => i.fecha >= from && i.fecha <= to)
}
