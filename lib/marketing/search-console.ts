import { google } from 'googleapis'
import { prisma } from '@/lib/prisma'
import { getGoogleOAuth2Client, hasSearchConsoleScope } from '@/lib/integrations/google/oauth'
import { decryptConnectionTokens, ensureGoogleConnectionsTable, markNeedsReauth, updateAccessToken, type GoogleConnectionRow } from '@/lib/integrations/google/store'
import { normalizeRange, type DateRange } from '@/lib/marketing/date-range'
import {
  hostRegex,
  mergeByKey,
  resolveProperties,
  sumRows,
  webSitesFromEnv,
  type GscRow,
  type SearchConsoleData,
  type WebSiteOption,
} from '@/lib/marketing/search-console.types'

/*
 * Web ← Google Search Console (clics, impresiones, CTR y posición). Usa la conexión de Google que ya tiene el CRM
 * (la misma de Gmail y Calendar) con un permiso más: webmasters.readonly. Se conecta una vez desde Marketing → Web.
 * Search Console va 2-3 días por detrás: es normal que los últimos días salgan vacíos.
 */

type Conn = GoogleConnectionRow

async function findConnection(): Promise<Conn | null> {
  await ensureGoogleConnectionsTable()
  const rows = await prisma.$queryRaw<Conn[]>`
    SELECT id, owner_key, google_email, access_token_enc, refresh_token_enc, expiry_date, scopes, needs_reauth
    FROM google_calendar_connections
    WHERE refresh_token_enc IS NOT NULL AND needs_reauth = FALSE
    ORDER BY updated_at DESC
  `
  return rows.find((r) => hasSearchConsoleScope(r.scopes)) ?? null
}

function clientFor(conn: Conn) {
  const client = getGoogleOAuth2Client()
  const { accessToken, refreshToken } = decryptConnectionTokens(conn)
  client.setCredentials({ access_token: accessToken, refresh_token: refreshToken ?? undefined, expiry_date: conn.expiry_date ? conn.expiry_date.getTime() : undefined })
  client.on('tokens', (t) => {
    if (t.access_token) void updateAccessToken(conn.owner_key, t.access_token, t.expiry_date ? new Date(t.expiry_date) : null, t.refresh_token ?? null).catch(() => undefined)
  })
  return google.searchconsole({ version: 'v1', auth: client })
}

const cache = new Map<string, { at: number; data: SearchConsoleData }>()
const TTL = 20 * 60_000

const shift = (iso: string, days: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1

export async function getSearchConsole(rangeIn: DateRange, siteId: string, opts: { force?: boolean } = {}): Promise<SearchConsoleData> {
  const range = normalizeRange(rangeIn)
  const sites = webSitesFromEnv(process.env.GSC_SITES)
  const site: WebSiteOption = sites.find((s) => s.id === siteId) ?? sites[0]
  const empty = (over: Partial<SearchConsoleData>): SearchConsoleData => ({
    connected: false,
    no_property: false,
    google_email: null,
    properties: [],
    site,
    sites: sites.map((s) => ({ ...s, available: false })),
    range,
    totals: null,
    prev: null,
    daily: [],
    queries: [],
    pages: [],
    last_date: null,
    error: null,
    ...over,
  })

  const conn = await findConnection()
  if (!conn) return empty({})
  const key = `${conn.owner_key}:${range.since}:${range.until}:${site.id}`
  const hit = cache.get(key)
  if (!opts.force && hit && Date.now() - hit.at < TTL) return hit.data

  const sc = clientFor(conn)
  let properties: string[] = []
  try {
    const list = await sc.sites.list()
    properties = (list.data.siteEntry ?? [])
      .filter((s) => s.siteUrl && s.permissionLevel !== 'siteUnverifiedUser')
      .map((s) => s.siteUrl as string)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (/invalid_grant|unauthorized|401/i.test(msg)) await markNeedsReauth(conn.owner_key).catch(() => undefined)
    return empty({ connected: true, google_email: conn.google_email, error: `Search Console: ${msg}` })
  }

  const sitesWithAvail = sites.map((s) => ({ ...s, available: resolveProperties(s, properties).length > 0 }))
  const targets = resolveProperties(site, properties)
  if (!targets.length) return empty({ connected: true, no_property: true, google_email: conn.google_email, properties, sites: sitesWithAvail })

  const query = async (startDate: string, endDate: string, dimensions: string[], rowLimit: number): Promise<GscRow[]> => {
    const all: GscRow[] = []
    for (const t of targets) {
      const res = await sc.searchanalytics.query({
        siteUrl: t.siteUrl,
        requestBody: {
          startDate,
          endDate,
          dimensions,
          rowLimit,
          dataState: 'all',
          ...(t.hostFilter
            ? { dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'includingRegex', expression: hostRegex(t.hostFilter) }] }] }
            : {}),
        },
      })
      all.push(...((res.data.rows ?? []) as GscRow[]))
    }
    return all
  }

  try {
    const len = daysBetween(range.since, range.until)
    const prevRange = { since: shift(range.since, -len), until: shift(range.since, -1) }
    const [daily, queries, pages, totalRows, prevRows] = await Promise.all([
      query(range.since, range.until, ['date'], 1000),
      query(range.since, range.until, ['query'], 250),
      query(range.since, range.until, ['page'], 250),
      query(range.since, range.until, [], 1),
      query(prevRange.since, prevRange.until, [], 1),
    ])
    const dailyMerged = mergeByKey(daily)
      .map((r) => ({ date: r.key, ...r.totals }))
      .sort((a, b) => a.date.localeCompare(b.date))
    const top = <K extends 'query' | 'page'>(rows: GscRow[], k: K) =>
      mergeByKey(rows)
        .map((r) => ({ [k]: r.key, ...r.totals }) as { [P in K]: string } & ReturnType<typeof sumRows>)
        .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
        .slice(0, 200)
    const data: SearchConsoleData = {
      connected: true,
      no_property: false,
      google_email: conn.google_email,
      properties,
      site,
      sites: sitesWithAvail,
      range,
      totals: sumRows(totalRows),
      prev: sumRows(prevRows),
      daily: dailyMerged,
      queries: top(queries, 'query'),
      pages: top(pages, 'page'),
      last_date: dailyMerged.length ? dailyMerged[dailyMerged.length - 1].date : null,
      error: null,
    }
    cache.set(key, { at: Date.now(), data })
    return data
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return empty({ connected: true, google_email: conn.google_email, properties, sites: sitesWithAvail, error: `Search Console: ${msg}` })
  }
}
