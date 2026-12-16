import { query } from '@/lib/db'
import { isValidFormSlug, normalizeFormSlug, normalizePageTipo, type PublicPageTipo } from './public-forms-slug'

export type OnboardingPublicForm = {
  id: string
  lead_id: number
  title: string
  slug: string
  /** formulario (guarda respuestas) o pagina (solo para ver) */
  tipo: PublicPageTipo
  html: string
  is_active: boolean
  created_at: string
  updated_at: string
  submission_count?: number
}

export type OnboardingFormSubmission = {
  id: string
  form_id: string
  lead_id: number
  payload: Record<string, unknown>
  ip: string | null
  user_agent: string | null
  created_at: string
}

export { normalizeFormSlug, isValidFormSlug }

let tablesReady: Promise<void> | null = null

/**
 * Crea las tablas si faltan (idempotente, una vez por proceso).
 * Mismo SQL que prisma/CREATE_ONBOARDING_PUBLIC_FORMS.sql.
 */
export function ensurePublicFormsTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      await query(`CREATE TABLE IF NOT EXISTS onboarding_public_forms (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        lead_id       INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        title         TEXT NOT NULL DEFAULT 'Formulario',
        slug          TEXT NOT NULL,
        html          TEXT NOT NULL,
        is_active     BOOLEAN NOT NULL DEFAULT TRUE,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT onboarding_public_forms_slug_format
          CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' OR slug ~ '^[a-z0-9]{2,64}$'),
        CONSTRAINT onboarding_public_forms_slug_unique UNIQUE (slug)
      )`)
      await query(`CREATE INDEX IF NOT EXISTS idx_onboarding_public_forms_lead
        ON onboarding_public_forms (lead_id, created_at DESC)`)
      // Las filas que ya existían eran formularios: el valor por defecto las deja igual.
      await query(`ALTER TABLE onboarding_public_forms
        ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'formulario'`)
      await query(`CREATE TABLE IF NOT EXISTS onboarding_form_submissions (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        form_id       UUID NOT NULL REFERENCES onboarding_public_forms(id) ON DELETE CASCADE,
        lead_id       INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
        ip            TEXT,
        user_agent    TEXT,
        created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`)
      await query(`CREATE INDEX IF NOT EXISTS idx_onboarding_form_submissions_form
        ON onboarding_form_submissions (form_id, created_at DESC)`)
    })().catch((e) => {
      tablesReady = null
      throw e
    })
  }
  return tablesReady
}

function mapForm(row: Record<string, unknown>): OnboardingPublicForm {
  return {
    id: String(row.id),
    lead_id: Number(row.lead_id),
    title: String(row.title || 'Formulario'),
    slug: String(row.slug),
    tipo: normalizePageTipo(row.tipo),
    html: String(row.html || ''),
    is_active: Boolean(row.is_active),
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
    updated_at:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at),
    submission_count:
      row.submission_count != null ? Number(row.submission_count) : undefined,
  }
}

export async function listFormsByLead(leadId: number): Promise<OnboardingPublicForm[]> {
  const { rows } = await query<Record<string, unknown>>(
    `SELECT f.*,
            (SELECT COUNT(*)::int FROM onboarding_form_submissions s WHERE s.form_id = f.id) AS submission_count
       FROM onboarding_public_forms f
      WHERE f.lead_id = $1
      ORDER BY f.created_at DESC`,
    [leadId]
  )
  return rows.map(mapForm)
}

export async function getFormById(formId: string, leadId?: number): Promise<OnboardingPublicForm | null> {
  const { rows } = await query<Record<string, unknown>>(
    leadId != null
      ? `SELECT * FROM onboarding_public_forms WHERE id = $1::uuid AND lead_id = $2 LIMIT 1`
      : `SELECT * FROM onboarding_public_forms WHERE id = $1::uuid LIMIT 1`,
    leadId != null ? [formId, leadId] : [formId]
  )
  return rows[0] ? mapForm(rows[0]) : null
}

export async function getActiveFormBySlug(slug: string): Promise<OnboardingPublicForm | null> {
  const { rows } = await query<Record<string, unknown>>(
    `SELECT * FROM onboarding_public_forms
      WHERE slug = $1 AND is_active = TRUE
      LIMIT 1`,
    [slug]
  )
  return rows[0] ? mapForm(rows[0]) : null
}

export async function createForm(input: {
  leadId: number
  title: string
  slug: string
  html: string
  tipo?: PublicPageTipo
}): Promise<OnboardingPublicForm> {
  const slug = normalizeFormSlug(input.slug)
  const tipo = normalizePageTipo(input.tipo)
  if (!isValidFormSlug(slug)) {
    throw new Error('Nombre de enlace no válido: usa minúsculas, números y guiones (de 2 a 64 caracteres).')
  }
  if (!input.html.trim()) {
    throw new Error('Falta el HTML: pégalo en el cuadro de texto.')
  }
  try {
    const { rows } = await query<Record<string, unknown>>(
      `INSERT INTO onboarding_public_forms (lead_id, title, slug, html, tipo)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [input.leadId, input.title.trim() || (tipo === 'pagina' ? 'Página' : 'Formulario'), slug, input.html, tipo]
    )
    return mapForm(rows[0])
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (msg.includes('onboarding_public_forms_slug_unique') || msg.includes('duplicate key')) {
      throw new Error('Ese enlace ya lo usa otra página. Elige otro nombre.')
    }
    throw e
  }
}

export async function updateForm(
  formId: string,
  leadId: number,
  patch: Partial<{ title: string; slug: string; html: string; is_active: boolean; tipo: PublicPageTipo }>
): Promise<OnboardingPublicForm> {
  const current = await getFormById(formId, leadId)
  if (!current) throw new Error('Página no encontrada')
  const tipo = patch.tipo !== undefined ? normalizePageTipo(patch.tipo) : current.tipo

  const title = patch.title !== undefined ? patch.title.trim() || 'Formulario' : current.title
  const html = patch.html !== undefined ? patch.html : current.html
  const isActive = patch.is_active !== undefined ? patch.is_active : current.is_active
  let slug = current.slug
  if (patch.slug !== undefined) {
    slug = normalizeFormSlug(patch.slug)
    if (!isValidFormSlug(slug)) {
      throw new Error('Nombre de enlace no válido: usa minúsculas, números y guiones (de 2 a 64 caracteres).')
    }
  }
  if (!html.trim()) throw new Error('Falta el HTML: pégalo en el cuadro de texto.')

  try {
    const { rows } = await query<Record<string, unknown>>(
      `UPDATE onboarding_public_forms SET
         title = $1,
         slug = $2,
         html = $3,
         is_active = $4,
         tipo = $7,
         updated_at = NOW()
       WHERE id = $5::uuid AND lead_id = $6
       RETURNING *`,
      [title, slug, html, isActive, formId, leadId, tipo]
    )
    if (!rows[0]) throw new Error('Página no encontrada')
    return mapForm(rows[0])
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (msg.includes('onboarding_public_forms_slug_unique') || msg.includes('duplicate key')) {
      throw new Error('Ese enlace ya lo usa otra página. Elige otro nombre.')
    }
    throw e
  }
}

export async function deleteForm(formId: string, leadId: number): Promise<boolean> {
  const { rowCount } = await query(
    `DELETE FROM onboarding_public_forms WHERE id = $1::uuid AND lead_id = $2`,
    [formId, leadId]
  )
  return rowCount > 0
}

export async function listSubmissions(
  formId: string,
  leadId: number,
  limit = 50
): Promise<OnboardingFormSubmission[]> {
  const { rows } = await query<Record<string, unknown>>(
    `SELECT s.*
       FROM onboarding_form_submissions s
       JOIN onboarding_public_forms f ON f.id = s.form_id
      WHERE s.form_id = $1::uuid AND f.lead_id = $2
      ORDER BY s.created_at DESC
      LIMIT $3`,
    [formId, leadId, Math.min(Math.max(limit, 1), 200)]
  )
  return rows.map((row) => ({
    id: String(row.id),
    form_id: String(row.form_id),
    lead_id: Number(row.lead_id),
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : {},
    ip: row.ip != null ? String(row.ip) : null,
    user_agent: row.user_agent != null ? String(row.user_agent) : null,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  }))
}

export async function saveSubmission(input: {
  formId: string
  leadId: number
  payload: Record<string, unknown>
  ip?: string | null
  userAgent?: string | null
}): Promise<OnboardingFormSubmission> {
  const { rows } = await query<Record<string, unknown>>(
    `INSERT INTO onboarding_form_submissions (form_id, lead_id, payload, ip, user_agent)
     VALUES ($1::uuid, $2, $3::jsonb, $4, $5)
     RETURNING *`,
    [
      input.formId,
      input.leadId,
      JSON.stringify(input.payload || {}),
      input.ip || null,
      input.userAgent || null,
    ]
  )
  const row = rows[0]
  return {
    id: String(row.id),
    form_id: String(row.form_id),
    lead_id: Number(row.lead_id),
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : {},
    ip: row.ip != null ? String(row.ip) : null,
    user_agent: row.user_agent != null ? String(row.user_agent) : null,
    created_at:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  }
}
