import { prisma } from '@/lib/prisma'
import {
  INTERNAL_PROJECT_ID,
  INTERNAL_PROJECT_NAME,
  INTERNAL_PROJECT_REF,
  type InternalProjectSummary,
} from '@/lib/gestion-proyecto/internal-project'

let ready: Promise<void> | null = null

/** Crea el proyecto interno si aún no existe (idempotente, una vez por proceso). */
export function ensureInternalProject(): Promise<void> {
  if (!ready) {
    ready = prisma.$executeRaw`
      INSERT INTO proyectos (
        id, client_id, config_ref, name, service_type, status,
        addon_outbound, addon_crm_integration, addon_human_transfer, addon_email_summary,
        addon_transcription, addon_cloned_voice, addon_whatsapp, addon_web_widget,
        addon_form_trigger, addon_multimodal, addon_voice_in_chat, languages_count,
        has_mensualidad, has_voz, has_chat, has_dash, has_pack,
        es_buffalo, webhook_secret, created_at, updated_at
      ) VALUES (
        ${INTERNAL_PROJECT_ID}::uuid, gen_random_uuid(), ${INTERNAL_PROJECT_REF}, ${INTERNAL_PROJECT_NAME},
        'automation', 'development',
        FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 1,
        FALSE, FALSE, FALSE, FALSE, FALSE,
        FALSE, gen_random_uuid()::TEXT, NOW(), NOW()
      )
      ON CONFLICT (id) DO NOTHING
    `
      .then(() => undefined)
      .catch((e) => {
        ready = null
        throw e
      })
  }
  return ready
}

/** null si no se puede preparar: la lista de proyectos se enseña igual. */
export async function getInternalProjectSummary(): Promise<InternalProjectSummary | null> {
  try {
    await ensureInternalProject()
    const rows = await prisma.$queryRaw<InternalProjectSummary[]>`
      SELECT p.id::text AS id, p.name,
             (SELECT COUNT(*)::int FROM project_dev_tasks t
              WHERE t.project_id = p.id AND t.status <> 'done') AS open_tasks
      FROM proyectos p
      WHERE p.id = ${INTERNAL_PROJECT_ID}::uuid
    `
    return rows[0] ?? null
  } catch (e) {
    console.error('[proyecto interno]', e)
    return null
  }
}
