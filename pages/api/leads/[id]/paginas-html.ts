import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { logCrmActivity } from '@/lib/crm/activities'
import { isSessionError, requireLeadPage } from '@/lib/leads/lead-api-guard'
import {
  createForm,
  deleteForm,
  ensurePublicFormsTables,
  getFormById,
  listFormsByLead,
  listSubmissions,
  updateForm,
} from '@/lib/onboarding/public-forms'
import { getPublicFormsBaseUrl, publicFormUrl } from '@/lib/onboarding/public-forms-url'

/** Un HTML completo (CSS, scripts y logos en base64) puede pasar de 1 MB. */
export const config = { api: { bodyParser: { sizeLimit: '12mb' } } }

const MAX_HTML = 12_000_000

const tipoSchema = z.enum(['formulario', 'pagina'])

const createSchema = z.object({
  tipo: tipoSchema.default('formulario'),
  title: z.string().trim().max(200).optional(),
  slug: z.string().min(2, 'El nombre del enlace necesita al menos 2 letras').max(64),
  html: z.string().min(1, 'Falta el HTML: pégalo en el cuadro de texto.').max(MAX_HTML, 'El HTML es demasiado grande (máx. 12 MB).'),
})

const updateSchema = z.object({
  id: z.string().uuid(),
  tipo: tipoSchema.optional(),
  title: z.string().trim().max(200).optional(),
  slug: z.string().min(2).max(64).optional(),
  html: z.string().min(1).max(MAX_HTML, 'El HTML es demasiado grande (máx. 12 MB).').optional(),
  is_active: z.boolean().optional(),
})

const USER_ERRORS = ['Nombre de enlace', 'Falta el HTML', 'Ese enlace ya', 'no encontrada']

/**
 * Páginas HTML con enlace público de un lead (/f/[slug] en el dominio de formularios).
 * GET    → lista (y respuestas de una página con ?pagina=<id>)
 * POST   → crea una página
 * PATCH  → edita título, enlace, HTML o la pausa
 * DELETE → borra la página y sus respuestas (?pagina=<id>)
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const ctx = await requireLeadPage(req, res)
    if (!ctx) return
    const { leadId, user } = ctx

    const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true } })
    if (!lead) return res.status(404).json({ error: 'Lead no encontrado' })

    await ensurePublicFormsTables()
    // En runtime: cambiar FORMS_PUBLIC_HOST solo pide reiniciar, no reconstruir.
    const formsBaseUrl = getPublicFormsBaseUrl()
    const autor = user.email || user.name || null

    if (req.method === 'GET') {
      const paginas = await listFormsByLead(leadId)
      const paginaId = typeof req.query.pagina === 'string' ? req.query.pagina : null
      if (paginaId) {
        const respuestas = await listSubmissions(paginaId, leadId)
        return res.json({ paginas, respuestas, formsBaseUrl })
      }
      return res.json({ paginas, formsBaseUrl })
    }

    if (req.method === 'POST') {
      const data = createSchema.parse(req.body)
      const pagina = await createForm({
        leadId,
        title: data.title || (data.tipo === 'pagina' ? 'Página' : 'Formulario'),
        tipo: data.tipo,
        slug: data.slug,
        html: data.html,
      })
      const url = publicFormUrl(pagina.slug, formsBaseUrl)
      await logCrmActivity({
        leadId,
        kind: 'document',
        title: `${pagina.tipo === 'pagina' ? 'Página HTML creada' : 'Formulario HTML creado'}: ${pagina.title}`,
        body: url,
        meta: { public_form_id: pagina.id, slug: pagina.slug, url },
        createdBy: autor,
      })
      return res.status(201).json({ pagina, url })
    }

    if (req.method === 'PATCH') {
      const data = updateSchema.parse(req.body)
      const antes = await getFormById(data.id, leadId)
      const pagina = await updateForm(data.id, leadId, {
        title: data.title,
        slug: data.slug,
        html: data.html,
        is_active: data.is_active,
        tipo: data.tipo,
      })
      if (antes && antes.is_active !== pagina.is_active) {
        await logCrmActivity({
          leadId,
          kind: 'document',
          title: `${pagina.is_active ? 'Página HTML activada' : 'Página HTML pausada'}: ${pagina.title}`,
          meta: { public_form_id: pagina.id, slug: pagina.slug },
          createdBy: autor,
        })
      }
      return res.json({ pagina, url: publicFormUrl(pagina.slug, formsBaseUrl) })
    }

    if (req.method === 'DELETE') {
      const id = typeof req.query.pagina === 'string' ? req.query.pagina : ''
      if (!z.string().uuid().safeParse(id).success) {
        return res.status(400).json({ error: 'Falta la página que quieres borrar' })
      }
      const antes = await getFormById(id, leadId)
      const ok = await deleteForm(id, leadId)
      if (!ok || !antes) return res.status(404).json({ error: 'Página no encontrada' })
      await logCrmActivity({
        leadId,
        kind: 'document',
        title: `Página HTML borrada: ${antes.title}`,
        body: `El enlace /f/${antes.slug} ya no abre.`,
        meta: { public_form_id: antes.id, slug: antes.slug },
        createdBy: autor,
      })
      return res.json({ success: true })
    }

    return res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    if (isSessionError(error)) return
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0]?.message || 'Datos no válidos' })
    }
    const msg = error instanceof Error ? error.message : ''
    if (USER_ERRORS.some((m) => msg.includes(m))) return res.status(400).json({ error: msg })
    console.error('[leads/paginas-html]', error)
    return res.status(500).json({ error: 'No se pudieron guardar las páginas HTML. Inténtalo de nuevo.' })
  }
}
