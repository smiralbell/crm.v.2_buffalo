/**
 * Search Console: tipos y cálculos puros (sin red). Las «webs» del desplegable son la principal y los
 * subdominios (academy, creative). Se pueden cambiar con GSC_SITES="Principal=buffaloia.com,Academy=academy.buffaloia.com".
 */

export type WebSiteOption = { id: string; label: string; host: string | null }

export const DEFAULT_WEB_SITES: WebSiteOption[] = [
  { id: 'all', label: 'Toda la web', host: null },
  { id: 'main', label: 'buffaloia.com', host: 'buffaloia.com' },
  { id: 'academy', label: 'Academy', host: 'academy.buffaloia.com' },
  { id: 'creative', label: 'Creative', host: 'creative.buffaloia.com' },
]

export function webSitesFromEnv(raw: string | undefined): WebSiteOption[] {
  const parts = (raw || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  const custom = parts
    .map((p) => {
      const [label, host] = p.split('=').map((s) => s.trim())
      if (!label || !host) return null
      const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || host
      return { id, label, host: host.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() }
    })
    .filter((x): x is { id: string; label: string; host: string } => !!x)
  return custom.length ? [{ id: 'all', label: 'Toda la web', host: null }, ...custom] : DEFAULT_WEB_SITES
}

/** Propiedad de Search Console que cubre un host: dominio entero (sc-domain:) o prefijo de URL. */
export type PropertyMatch = { siteUrl: string; kind: 'domain' | 'prefix'; host: string | null }

const hostOf = (siteUrl: string) =>
  siteUrl.startsWith('sc-domain:') ? siteUrl.slice('sc-domain:'.length).toLowerCase() : siteUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase()

/**
 * Qué propiedad usar para una web del desplegable y si hay que filtrar por host.
 * Prefiere la propiedad de dominio (incluye todos los subdominios) filtrando por la URL; si no hay, la de prefijo exacta.
 */
export function resolveProperties(site: WebSiteOption, properties: string[]): { siteUrl: string; hostFilter: string | null }[] {
  const domains = properties.filter((p) => p.startsWith('sc-domain:'))
  const prefixes = properties.filter((p) => !p.startsWith('sc-domain:'))
  if (!site.host) {
    // Toda la web: un dominio que cubra la principal, o todas las de prefijo de nuestras webs
    if (domains.length) return [{ siteUrl: domains[0], hostFilter: null }]
    return prefixes.map((p) => ({ siteUrl: p, hostFilter: null }))
  }
  const host = site.host.toLowerCase()
  const exact = prefixes.find((p) => hostOf(p) === host || hostOf(p) === `www.${host}`)
  const domain = domains.find((d) => host === hostOf(d) || host.endsWith(`.${hostOf(d)}`))
  if (domain) return [{ siteUrl: domain, hostFilter: host }]
  if (exact) return [{ siteUrl: exact, hostFilter: null }]
  return []
}

/** Regex de Search Console (RE2) para quedarse con las URLs de un host (con o sin www). */
export function hostRegex(host: string): string {
  const h = host.replace(/^www\./, '').replace(/\./g, '\\.')
  return `^https?://(www\\.)?${h}(/|$)`
}

export type GscRow = { keys?: string[] | null; clicks?: number | null; impressions?: number | null; ctr?: number | null; position?: number | null }

export type GscTotals = { clicks: number; impressions: number; ctr: number | null; position: number | null }

/** Suma filas (de varias propiedades o días): clics e impresiones se suman; la posición se pondera por impresiones. */
export function sumRows(rows: GscRow[]): GscTotals {
  let clicks = 0
  let impressions = 0
  let posW = 0
  for (const r of rows) {
    const imp = r.impressions ?? 0
    clicks += r.clicks ?? 0
    impressions += imp
    posW += (r.position ?? 0) * imp
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : null,
    position: impressions > 0 ? Math.round((posW / impressions) * 10) / 10 : null,
  }
}

/** Une filas de varias propiedades por su clave (día, búsqueda o página). */
export function mergeByKey(rows: GscRow[]): { key: string; totals: GscTotals }[] {
  const g = new Map<string, GscRow[]>()
  for (const r of rows) {
    const k = r.keys?.[0]
    if (!k) continue
    g.set(k, [...(g.get(k) ?? []), r])
  }
  return Array.from(g.entries()).map(([key, rs]) => ({ key, totals: sumRows(rs) }))
}

export type SearchConsoleData = {
  connected: boolean
  /** Hay conexión pero ninguna propiedad cubre esta web */
  no_property: boolean
  google_email: string | null
  properties: string[]
  site: WebSiteOption
  sites: (WebSiteOption & { available: boolean })[]
  range: { since: string; until: string }
  totals: GscTotals | null
  prev: GscTotals | null
  daily: { date: string; clicks: number; impressions: number; ctr: number | null; position: number | null }[]
  queries: { query: string; clicks: number; impressions: number; ctr: number | null; position: number | null }[]
  pages: { page: string; clicks: number; impressions: number; ctr: number | null; position: number | null }[]
  last_date: string | null
  error: string | null
}
