import { createHash, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { getPool } from '@/lib/db'
import { loadScheduledLeadIds } from '@/lib/leads/analytics'
import { CHANNEL_LABELS, type ChannelKey } from '@/lib/leads/analytics.types'
import { normalizeChannel } from '@/lib/leads/channel-normalize'
import { loadAttributionChannels } from '@/lib/marketing/attribution'
import { getPlanMonth } from '@/lib/marketing/plan'
import { prisma } from '@/lib/prisma'
import { NETWORKS, SOCIAL_FORMATS, buildSocialData, type Network, type SocialData, type SocialLeadItem, type SocialPost } from '@/lib/marketing/social.types'

/*
 * Redes sociales. Tablas NUEVAS que rellenan Zernio (YouTube, TikTok) por /api/webhooks/social,
 * el propio CRM desde la API oficial de Meta (Instagram, lib/marketing/instagram.ts) y el equipo a mano (LinkedIn). Guía: docs/REDES_SOCIALES_CONEXION.md.
 * Mismo SQL en prisma/CREATE_SOCIAL.sql. Idempotente.
 */
export const SQL_CREATE_SOCIAL = `
CREATE TABLE IF NOT EXISTS social_posts (
  network            TEXT NOT NULL,
  external_id        TEXT NOT NULL,
  source             TEXT NOT NULL,
  account            TEXT,
  url                TEXT,
  published_at       TIMESTAMPTZ NOT NULL,
  formato            TEXT NOT NULL,
  texto              TEXT,
  miniatura          TEXT,
  duracion_s         NUMERIC,
  vistas             INTEGER NOT NULL DEFAULT 0,
  alcance            INTEGER,
  me_gusta           INTEGER NOT NULL DEFAULT 0,
  comentarios        INTEGER NOT NULL DEFAULT 0,
  compartidos        INTEGER NOT NULL DEFAULT 0,
  guardados          INTEGER,
  tiempo_medio_s     NUMERIC,
  retencion_pct      NUMERIC,
  salto_pct          NUMERIC,
  seguidores_nuevos  INTEGER,
  visitas_perfil     INTEGER,
  clics              INTEGER,
  plan_item_id       INTEGER,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (network, external_id)
);
CREATE INDEX IF NOT EXISTS idx_social_posts_published ON social_posts (published_at);
CREATE TABLE IF NOT EXISTS social_accounts_daily (
  fecha              DATE NOT NULL,
  network            TEXT NOT NULL,
  account            TEXT NOT NULL,
  seguidores         INTEGER,
  seguidores_nuevos  INTEGER,
  alcance            INTEGER,
  visitas_perfil     INTEGER,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (fecha, network, account)
);
CREATE TABLE IF NOT EXISTS social_sync (
  source     TEXT PRIMARY KEY,
  last_sync  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`

let ensured: Promise<void> | null = null
export function ensureSocialTables(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(SQL_CREATE_SOCIAL)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

/** Clave para que Zernio/Metricool manden datos (Authorization: Bearer …). Sin clave configurada, cerrado. */
export function checkSocialSecret(header: string | undefined): 'ok' | 'off' | 'bad' {
  const secret = (process.env.SOCIAL_INGEST_SECRET || '').trim()
  if (secret.length < 24) return 'off'
  const got = (header || '').replace(/^Bearer\s+/i, '').trim()
  const h = (s: string) => createHash('sha256').update(s).digest()
  return got && timingSafeEqual(h(got), h(secret)) ? 'ok' : 'bad'
}

const nn = z.coerce.number().min(0).max(1e9)
const opt = nn.nullish().transform((v) => (v == null ? null : v))
const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Fecha inválida')
const netEnum = z.enum(NETWORKS.map((n) => n.id) as [Network, ...Network[]])
const postSchema = z.object({
  network: netEnum,
  external_id: z.string().trim().min(1).max(200),
  account: z.string().trim().max(200).nullish(),
  url: z.string().trim().max(1000).nullish(),
  published_at: iso,
  formato: z.enum(SOCIAL_FORMATS),
  texto: z.string().max(5000).nullish(),
  miniatura: z.string().trim().max(2000).nullish(),
  duracion_s: opt,
  vistas: nn.default(0),
  alcance: opt,
  me_gusta: nn.default(0),
  comentarios: nn.default(0),
  compartidos: nn.default(0),
  guardados: opt,
  tiempo_medio_s: opt,
  retencion_pct: z.coerce.number().min(0).max(100).nullish(),
  salto_pct: z.coerce.number().min(0).max(100).nullish(),
  seguidores_nuevos: z.coerce.number().int().min(-1e6).max(1e6).nullish(),
  visitas_perfil: opt,
  clics: opt,
  plan_item_id: z.coerce.number().int().positive().nullish(),
})
export const socialIngestInput = z.object({
  source: z.enum(['zernio', 'metricool', 'meta']),
  posts: z.array(postSchema).max(5000).default([]),
  accounts: z
    .array(
      z.object({
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        network: netEnum,
        account: z.string().trim().min(1).max(200),
        seguidores: z.coerce.number().int().min(0).nullish(),
        seguidores_nuevos: z.coerce.number().int().min(-1e6).max(1e6).nullish(),
        alcance: z.coerce.number().int().min(0).nullish(),
        visitas_perfil: z.coerce.number().int().min(0).nullish(),
      })
    )
    .max(5000)
    .default([]),
})

const COLS = [
  'network', 'external_id', 'source', 'account', 'url', 'published_at', 'formato', 'texto', 'miniatura', 'duracion_s', 'vistas', 'alcance', 'me_gusta',
  'comentarios', 'compartidos', 'guardados', 'tiempo_medio_s', 'retencion_pct', 'salto_pct', 'seguidores_nuevos', 'visitas_perfil', 'clics', 'plan_item_id',
] as const
const UPSERT = `INSERT INTO social_posts (${COLS.join(',')}) VALUES (${COLS.map((_, i) => `$${i + 1}`).join(',')})
 ON CONFLICT (network, external_id) DO UPDATE SET ${COLS.filter((c) => c !== 'network' && c !== 'external_id' && c !== 'plan_item_id')
   .map((c) => `${c}=EXCLUDED.${c}`)
   .join(', ')}, plan_item_id=COALESCE(EXCLUDED.plan_item_id, social_posts.plan_item_id), updated_at=NOW()`

type PostIn = z.infer<typeof postSchema> & { source: SocialPost['source'] }
const values = (p: PostIn) => COLS.map((c) => (p as Record<string, unknown>)[c] ?? null)

export async function ingestSocial(data: z.infer<typeof socialIngestInput>): Promise<{ posts: number; accounts: number }> {
  await ensureSocialTables()
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    for (const p of data.posts) await client.query(UPSERT, values({ ...p, source: data.source }))
    for (const a of data.accounts)
      await client.query(
        `INSERT INTO social_accounts_daily (fecha, network, account, seguidores, seguidores_nuevos, alcance, visitas_perfil) VALUES ($1::date,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (fecha, network, account) DO UPDATE SET
           seguidores=COALESCE(EXCLUDED.seguidores, social_accounts_daily.seguidores),
           seguidores_nuevos=COALESCE(EXCLUDED.seguidores_nuevos, social_accounts_daily.seguidores_nuevos),
           alcance=COALESCE(EXCLUDED.alcance, social_accounts_daily.alcance),
           visitas_perfil=COALESCE(EXCLUDED.visitas_perfil, social_accounts_daily.visitas_perfil), updated_at=NOW()`,
        [a.fecha, a.network, a.account, a.seguidores ?? null, a.seguidores_nuevos ?? null, a.alcance ?? null, a.visitas_perfil ?? null]
      )
    await client.query(`INSERT INTO social_sync (source, last_sync) VALUES ($1, NOW()) ON CONFLICT (source) DO UPDATE SET last_sync = NOW()`, [data.source])
    await client.query('COMMIT')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
  return { posts: data.posts.length, accounts: data.accounts.length }
}

/** Resultados apuntados a mano para una pieza del calendario (LinkedIn o lo que no conecte solo). */
export const manualResultInput = z.object({
  plan_item_id: z.number().int().positive(),
  network: netEnum,
  formato: z.enum(SOCIAL_FORMATS),
  published_at: iso,
  url: z.string().trim().max(1000).nullish(),
  vistas: nn.default(0),
  me_gusta: nn.default(0),
  comentarios: nn.default(0),
  compartidos: nn.default(0),
  guardados: opt,
  clics: opt,
})
export async function saveManualResult(input: z.infer<typeof manualResultInput>): Promise<void> {
  await ensureSocialTables()
  const p: PostIn = {
    ...input,
    source: 'manual',
    external_id: `manual-${input.plan_item_id}`,
    account: null,
    texto: null,
    miniatura: null,
    duracion_s: null,
    alcance: null,
    tiempo_medio_s: null,
    retencion_pct: null,
    salto_pct: null,
    seguidores_nuevos: null,
    visitas_perfil: null,
  }
  await getPool().query(UPSERT, values(p))
}

const num = (v: unknown) => (v == null ? null : Number(v))
type Row = Record<string, unknown>
const toPost = (r: Row): SocialPost => ({
  network: r.network as Network,
  external_id: String(r.external_id),
  source: r.source as SocialPost['source'],
  account: (r.account as string) ?? null,
  url: (r.url as string) ?? null,
  published_at: new Date(r.published_at as string).toISOString(),
  formato: r.formato as SocialPost['formato'],
  texto: (r.texto as string) ?? null,
  miniatura: (r.miniatura as string) ?? null,
  duracion_s: num(r.duracion_s),
  vistas: Number(r.vistas) || 0,
  alcance: num(r.alcance),
  me_gusta: Number(r.me_gusta) || 0,
  comentarios: Number(r.comentarios) || 0,
  compartidos: Number(r.compartidos) || 0,
  guardados: num(r.guardados),
  tiempo_medio_s: num(r.tiempo_medio_s),
  retencion_pct: num(r.retencion_pct),
  salto_pct: num(r.salto_pct),
  seguidores_nuevos: num(r.seguidores_nuevos),
  visitas_perfil: num(r.visitas_perfil),
  clics: num(r.clics),
  plan_item_id: num(r.plan_item_id),
})

/** Compatibilidad: el mes entero. */
export async function getSocial(period: string, red: Network | null): Promise<SocialData> {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return getSocialRange({ since: `${period}-01`, until: `${period}-${String(last).padStart(2, '0')}` }, red)
}

const ORGANIC_CHANNELS = new Set<string>(['web', 'ai_search', 'instagram', 'youtube', 'tiktok', 'linkedin'])

/** Leads orgánicos creados en las fechas, con su canal (el confirmado por el equipo manda) y si están en reunión. */
async function organicLeads(start: Date, end: Date): Promise<SocialLeadItem[]> {
  const [leads, attributed, scheduled] = await Promise.all([
    prisma.lead.findMany({
      where: { created_at: { gte: start, lt: end } },
      select: { id: true, origen_principal: true, estado: true, created_at: true, contact: { select: { nombre: true, email: true, empresa: true } } },
      orderBy: { created_at: 'desc' },
    }),
    loadAttributionChannels().catch(() => new Map<number, ChannelKey>()),
    loadScheduledLeadIds().catch(() => new Set<number>()),
  ])
  const out: SocialLeadItem[] = []
  for (const l of leads) {
    const ch = attributed.get(l.id) ?? normalizeChannel(l.origen_principal)
    if (!ORGANIC_CHANNELS.has(ch)) continue
    out.push({
      id: l.id,
      name: l.contact?.nombre || l.contact?.email || `Lead #${l.id}`,
      empresa: l.contact?.empresa || null,
      channel: ch,
      channel_label: CHANNEL_LABELS[ch],
      created_at: (l.created_at ?? new Date()).toISOString(),
      reunion: scheduled.has(l.id),
      estado: l.estado ?? null,
    })
  }
  return out
}

/** Meses (YYYY-MM) que toca un rango. */
function monthsOf(since: string, until: string): string[] {
  const out: string[] = []
  let [y, m] = since.split('-').map(Number)
  const [yu, mu] = until.split('-').map(Number)
  while ((y < yu || (y === yu && m <= mu)) && out.length < 36) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

/** Redes sociales entre dos fechas (YYYY-MM-DD, ambas incluidas). Compara con el mismo número de días anteriores. */
export async function getSocialRange(range: { since: string; until: string }, red: Network | null): Promise<SocialData> {
  const [ys, ms, ds] = range.since.split('-').map(Number)
  const [yu, mu, du] = range.until.split('-').map(Number)
  const start = new Date(ys, ms - 1, ds)
  const end = new Date(yu, mu - 1, du + 1) // exclusivo: hasta el final de «until»
  const prevStart = new Date(start.getTime() - (end.getTime() - start.getTime()))
  const pool = getPool()
  const has = (await pool.query<{ ok: boolean }>(`SELECT to_regclass('public.social_posts') IS NOT NULL AS ok`)).rows[0]?.ok
  const q = (sql: string, args: unknown[]) => (has ? pool.query(sql, args).then((r) => r.rows as Row[]) : Promise.resolve([] as Row[]))
  const endDay = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`
  const [posts, prev, accounts, sync, plans, leadItems] = await Promise.all([
    q(`SELECT * FROM social_posts WHERE published_at >= $1 AND published_at < $2`, [start, end]),
    q(`SELECT network, SUM(vistas)::int AS v FROM social_posts WHERE published_at >= $1 AND published_at < $2 AND formato <> 'historia' GROUP BY network`, [prevStart, start]),
    q(
      `SELECT to_char(fecha,'YYYY-MM-DD') AS fecha, network, account, seguidores, seguidores_nuevos, alcance, visitas_perfil FROM social_accounts_daily WHERE fecha >= $1::date AND fecha < $2::date`,
      [range.since, endDay]
    ),
    q(`SELECT MAX(last_sync) AS last_sync FROM social_sync`, []),
    Promise.all(monthsOf(range.since, range.until).map((p) => getPlanMonth(p).catch(() => null))),
    organicLeads(start, end).catch(() => [] as SocialLeadItem[]),
  ])
  const planItems = plans.flatMap((p) => p?.items ?? []).filter((i) => i.fecha >= range.since && i.fecha <= range.until)
  return buildSocialData({
    period: range.until.slice(0, 7),
    since: range.since,
    until: range.until,
    red,
    last_sync: sync[0]?.last_sync ? new Date(sync[0].last_sync as string).toISOString() : null,
    posts: posts.map(toPost),
    prevVistas: Object.fromEntries(prev.map((r) => [r.network as string, Number(r.v) || 0])),
    accounts: accounts.map((a) => ({
      fecha: String(a.fecha),
      network: a.network as Network,
      account: String(a.account),
      seguidores: num(a.seguidores),
      seguidores_nuevos: num(a.seguidores_nuevos),
      alcance: num(a.alcance),
      visitas_perfil: num(a.visitas_perfil),
    })),
    planItems,
    leads: {},
    leadItems,
  })
}
