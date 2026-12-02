import { z } from 'zod'
import { getPool } from '@/lib/db'
import {
  PLAN_CHANNELS,
  PLAN_FORMATS,
  PLAN_PILLARS,
  PLAN_SECTORS,
  PLAN_STATUSES,
  type PlanBlogItem,
  type PlanGoals,
  type PlanItem,
  type PlanMonth,
} from '@/lib/marketing/plan.types'
import { publicBaseUrl } from '@/lib/marketing/plan-media'
import * as blogStore from '@/lib/blog/store'
import { zernioInRange } from '@/lib/marketing/zernio-schedule'
import type { Post as BlogPost } from '@/lib/blog/types'

/*
 * Planificación de marketing. Dos tablas NUEVAS (no tocan nada existente):
 *   marketing_plan_items  → cada pieza del calendario
 *   marketing_plan_goals  → objetivos de cada mes
 * Mismo SQL en prisma/CREATE_MARKETING_PLAN.sql. Idempotente: el CRM también las crea
 * la primera vez que alguien abre Planificación (CREATE TABLE IF NOT EXISTS).
 */

const SQL_CREATE = `
CREATE TABLE IF NOT EXISTS marketing_plan_items (
  id           SERIAL PRIMARY KEY,
  fecha        DATE NOT NULL,
  titulo       TEXT NOT NULL,
  formato      TEXT NOT NULL DEFAULT 'post',
  canal        TEXT NOT NULL DEFAULT 'instagram',
  pilar        TEXT,
  sector       TEXT,
  estado       TEXT NOT NULL DEFAULT 'idea',
  responsable  TEXT,
  enlace       TEXT,
  notas        TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_marketing_plan_items_fecha ON marketing_plan_items (fecha);
-- Publicación automática (Instagram, YouTube, TikTok) y más canales
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS hora TEXT;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS texto TEXT;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS media JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS auto_publicar BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS yt_titulo TEXT;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS tiktok_ok BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS pub_estado TEXT;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS pub_error TEXT;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS pub_intentos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS pub_at TIMESTAMPTZ;
ALTER TABLE marketing_plan_items ADD COLUMN IF NOT EXISTS pub_externo TEXT;
CREATE TABLE IF NOT EXISTS marketing_plan_goals (
  period              TEXT PRIMARY KEY,
  piezas_objetivo     INTEGER,
  reuniones_objetivo  INTEGER,
  clientes_objetivo   INTEGER,
  notas               TEXT,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`

let ensured: Promise<void> | null = null

export function ensureMarketingPlanTables(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(SQL_CREATE)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

/** Solo lectura: ¿existen ya las tablas? (el Panel general no las crea) */
export async function marketingPlanTablesExist(): Promise<boolean> {
  const { rows } = await getPool().query<{ ok: boolean }>(
    `SELECT to_regclass('public.marketing_plan_items') IS NOT NULL AS ok`
  )
  return !!rows[0]?.ok
}

// ——— Validación ———

const ids = <T extends readonly { id: string }[]>(list: T) =>
  list.map((x) => x.id) as unknown as [T[number]['id'], ...T[number]['id'][]]

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null))

export const planItemInput = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
  titulo: z.string().trim().min(1, 'El título es obligatorio').max(300),
  formato: z.enum(ids(PLAN_FORMATS)),
  canal: z.enum(ids(PLAN_CHANNELS)),
  pilar: z.enum(ids(PLAN_PILLARS)).nullable().optional(),
  sector: z.enum(ids(PLAN_SECTORS)).nullable().optional(),
  estado: z.enum(ids(PLAN_STATUSES)).default('idea'),
  responsable: optText(120),
  enlace: optText(1000),
  notas: optText(5000),
  hora: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida (HH:MM)')
    .nullable()
    .optional()
    .transform((v) => v || null),
  texto: optText(5000),
  media: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        url: z.string().url().max(2000),
        mime: z.string().max(120),
        kind: z.enum(['image', 'video']),
        name: z.string().max(300),
        size: z.number().int().min(0),
      })
    )
    .max(10)
    .optional(),
  auto_publicar: z.boolean().optional(),
  yt_titulo: optText(100),
  tiktok_ok: z.boolean().optional(),
})
export type PlanItemInput = z.infer<typeof planItemInput>

export const planItemPatch = planItemInput.partial()

export const planGoalsInput = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/),
  piezas_objetivo: z.number().int().min(0).max(1000).nullable().optional(),
  reuniones_objetivo: z.number().int().min(0).max(1000).nullable().optional(),
  clientes_objetivo: z.number().int().min(0).max(1000).nullable().optional(),
  notas: optText(2000),
})

// ——— Lectura ———

const ITEM_COLS = `id, to_char(fecha, 'YYYY-MM-DD') AS fecha, titulo, formato, canal, pilar, sector, estado,
  responsable, enlace, notas, hora, texto, media, auto_publicar, yt_titulo, tiktok_ok, pub_estado, pub_error, pub_at::text AS pub_at,
  created_by, created_at::text AS created_at, updated_at::text AS updated_at`

function monthBounds(period: string): { from: string; to: string } {
  const [y, m] = period.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` }
}

function emptyGoals(period: string): PlanGoals {
  return { period, piezas_objetivo: null, reuniones_objetivo: null, clientes_objetivo: null, notas: null }
}

/** Lectura del mes. Si las tablas no existen devuelve ready=false sin crearlas. */
export async function getPlanMonth(period: string, opts: { create?: boolean } = {}): Promise<PlanMonth> {
  if (opts.create) await ensureMarketingPlanTables()
  else if (!(await marketingPlanTablesExist())) {
    return { period, items: [], goals: emptyGoals(period), ready: false }
  }
  const { from, to } = monthBounds(period)
  const pool = getPool()
  const [items, goals] = await Promise.all([
    pool.query<PlanItem>(
      `SELECT ${ITEM_COLS} FROM marketing_plan_items WHERE fecha BETWEEN $1 AND $2 ORDER BY fecha, id`,
      [from, to]
    ),
    pool.query<PlanGoals>(
      `SELECT period, piezas_objetivo, reuniones_objetivo, clientes_objetivo, notas
       FROM marketing_plan_goals WHERE period = $1`,
      [period]
    ),
  ])
  const [blog, external] = await Promise.all([
    blogInMonth(from, to).catch(() => []),
    zernioInRange(from, to).catch(() => []),
  ])
  return {
    period,
    items: items.rows,
    blog,
    external,
    publishing: {
      instagram: Boolean(process.env.META_INSTAGRAM_TOKEN || process.env.META_PAGE_ACCESS_TOKEN || process.env.META_PAGE_TOKENS || process.env.META_ADS_ACCESS_TOKEN),
      zernio: Boolean((process.env.ZERNIO_API_KEY || '').trim()),
      media: Boolean(publicBaseUrl()),
    },
    goals: goals.rows[0] ?? emptyGoals(period),
    ready: true,
  }
}

/** Artículos del blog programados o publicados entre dos fechas (los pone el módulo Blog; aquí solo se enseñan). */
async function blogInMonth(from: string, to: string): Promise<PlanBlogItem[]> {
  const posts = await blogStore.list<BlogPost>('posts')
  const out: PlanBlogItem[] = []
  for (const p of posts) {
    if (p.status === 'rechazado') continue
    const when = p.publishedAt || p.scheduledAt
    if (!when) continue
    const day = new Date(when).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
    if (day < from || day > to) continue
    const hora = new Date(when).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })
    out.push({
      id: p.id,
      fecha: day,
      hora,
      titulo: p.title,
      estado: p.status,
      url: p.status === 'publicado' && p.slug ? `https://buffaloia.com/blog/${p.slug}/` : null,
    })
  }
  return out.sort((a, b) => `${a.fecha}${a.hora}`.localeCompare(`${b.fecha}${b.hora}`))
}

// ——— Escritura (solo sobre las tablas de planificación) ———

export async function createPlanItem(input: PlanItemInput, by: string | null): Promise<PlanItem> {
  await ensureMarketingPlanTables()
  const { rows } = await getPool().query<PlanItem>(
    `INSERT INTO marketing_plan_items
       (fecha, titulo, formato, canal, pilar, sector, estado, responsable, enlace, notas, created_by,
        hora, texto, media, auto_publicar, yt_titulo, tiktok_ok, pub_estado)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18)
     RETURNING ${ITEM_COLS}`,
    [
      input.fecha,
      input.titulo,
      input.formato,
      input.canal,
      input.pilar ?? null,
      input.sector ?? null,
      input.estado,
      input.responsable ?? null,
      input.enlace ?? null,
      input.notas ?? null,
      by,
      input.hora ?? null,
      input.texto ?? null,
      JSON.stringify(input.media ?? []),
      !!input.auto_publicar,
      input.yt_titulo ?? null,
      !!input.tiktok_ok,
      input.auto_publicar ? 'pendiente' : null,
    ]
  )
  return rows[0]
}

const PATCHABLE = [
  'fecha',
  'titulo',
  'formato',
  'canal',
  'pilar',
  'sector',
  'estado',
  'responsable',
  'enlace',
  'notas',
  'hora',
  'texto',
  'media',
  'auto_publicar',
  'yt_titulo',
  'tiktok_ok',
] as const

const PUBLISH_FIELDS = ['fecha', 'hora', 'canal', 'formato', 'texto', 'media', 'auto_publicar', 'yt_titulo', 'tiktok_ok']

export async function updatePlanItem(id: number, patch: z.infer<typeof planItemPatch>): Promise<PlanItem | null> {
  await ensureMarketingPlanTables()
  const sets: string[] = []
  const vals: unknown[] = []
  for (const k of PATCHABLE) {
    if (k in patch) {
      const v = (patch as Record<string, unknown>)[k]
      vals.push(k === 'media' ? JSON.stringify(v ?? []) : k === 'auto_publicar' || k === 'tiktok_ok' ? !!v : (v ?? null))
      sets.push(k === 'media' ? `media = $${vals.length}::jsonb` : `${k} = $${vals.length}`)
    }
  }
  if (!sets.length) return null
  // Si cambia algo de lo que se publica y aún no se ha publicado: vuelve a «pendiente» (o deja de ser automática)
  if (PUBLISH_FIELDS.some((k) => k in patch)) {
    const auto = 'auto_publicar' in patch ? `$${vals.length + 1}` : 'auto_publicar'
    if ('auto_publicar' in patch) vals.push(!!patch.auto_publicar)
    sets.push(
      `pub_estado = CASE WHEN pub_estado = 'publicado' THEN pub_estado WHEN ${auto} THEN 'pendiente' ELSE NULL END`,
      `pub_error = CASE WHEN pub_estado = 'publicado' THEN pub_error ELSE NULL END`,
      `pub_intentos = CASE WHEN pub_estado = 'publicado' THEN pub_intentos ELSE 0 END`
    )
  }
  vals.push(id)
  const { rows } = await getPool().query<PlanItem>(
    `UPDATE marketing_plan_items SET ${sets.join(', ')}, updated_at = NOW()
     WHERE id = $${vals.length} RETURNING ${ITEM_COLS}`,
    vals
  )
  return rows[0] ?? null
}

/** Borra UNA pieza del calendario (solo de marketing_plan_items, por id). */
export async function deletePlanItem(id: number): Promise<boolean> {
  await ensureMarketingPlanTables()
  const { rowCount } = await getPool().query(`DELETE FROM marketing_plan_items WHERE id = $1`, [id])
  return (rowCount ?? 0) > 0
}

export async function savePlanGoals(input: z.infer<typeof planGoalsInput>): Promise<PlanGoals> {
  await ensureMarketingPlanTables()
  const { rows } = await getPool().query<PlanGoals>(
    `INSERT INTO marketing_plan_goals (period, piezas_objetivo, reuniones_objetivo, clientes_objetivo, notas, updated_at)
     VALUES ($1,$2,$3,$4,$5,NOW())
     ON CONFLICT (period) DO UPDATE SET
       piezas_objetivo = EXCLUDED.piezas_objetivo,
       reuniones_objetivo = EXCLUDED.reuniones_objetivo,
       clientes_objetivo = EXCLUDED.clientes_objetivo,
       notas = EXCLUDED.notas,
       updated_at = NOW()
     RETURNING period, piezas_objetivo, reuniones_objetivo, clientes_objetivo, notas`,
    [
      input.period,
      input.piezas_objetivo ?? null,
      input.reuniones_objetivo ?? null,
      input.clientes_objetivo ?? null,
      input.notas ?? null,
    ]
  )
  return rows[0]
}
