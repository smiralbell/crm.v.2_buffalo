import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI, type AuthUser } from '@/lib/auth'
import { getPool } from '@/lib/db'
import { getAccessibleProjectIds } from '@/lib/project-access'
import { leerEnlace } from '@/lib/crm-mcp/store'
import { leerMcpUnificado } from '@/lib/retencion/mcp/unificado-store'
import { envStatus, mcpStatus, syncStatus, webhookStatus, type HelpMcp, type HelpStatus, type HelpStatusResponse } from '@/lib/help/status'
import { getMetaAdsConfig, getMetaPageConfig } from '@/lib/integrations/meta/config'
import { hasGmailScope, hasSearchConsoleScope } from '@/lib/integrations/google/oauth'
import { getBankConnectionStatus } from '@/lib/enable-banking/connection-status'
import { getInstagramStatus } from '@/lib/marketing/instagram'
import { getZernioStatus } from '@/lib/marketing/zernio'
import { getWarmblyStatus } from '@/lib/marketing/warmbly'
import { warmblySigningSecret } from '@/lib/marketing/warmbly-webhook'
import { listWarmblyWebhookCalls } from '@/lib/marketing/warmbly-webhook.store'
import { isWhatsAppAgentEnabled, evolutionApiKey, evolutionBaseUrl } from '@/lib/whatsapp-agent/config'
import { botToken, isAgentEnabled } from '@/lib/telegram-agent/config'

/**
 * Estado ligero de las conexiones para la página de Ayuda: variables de entorno,
 * última sincronización guardada y filas de conexión en la base de datos.
 * No llama a ninguna API externa.
 */

const env = (...names: string[]) => names.every((n) => Boolean(process.env[n]?.trim()))

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

type GoogleRow = { scopes: string | null; needs_reauth: boolean }

async function googleStatus(): Promise<Record<string, HelpStatus>> {
  const rows = await safe(
    async () => (await getPool().query<GoogleRow>(`SELECT scopes, needs_reauth FROM google_calendar_connections`)).rows,
    [] as GoogleRow[]
  )
  const active = rows.filter((r) => !r.needs_reauth)
  const reauth = rows.length - active.length
  const calendar: HelpStatus = active.length
    ? { estado: reauth ? 'aviso' : 'ok', detalle: `${active.length} cuenta(s) de Google conectada(s)${reauth ? `, ${reauth} por volver a conectar` : ''}` }
    : rows.length
      ? { estado: 'aviso', detalle: 'Hay que volver a conectar Google' }
      : { estado: 'off', detalle: 'Ninguna cuenta de Google conectada' }
  const sc = active.some((r) => hasSearchConsoleScope(r.scopes))
  const gmail = active.filter((r) => hasGmailScope(r.scopes)).length
  return {
    google_calendar: calendar,
    search_console: sc
      ? { estado: 'ok', detalle: 'Google conectado con permiso de Search Console' }
      : { estado: 'off', detalle: 'Falta conectar Google con Search Console (Marketing → Web)' },
    gmail: gmail ? { estado: 'ok', detalle: `${gmail} buzón(es) con lectura de Gmail` } : { estado: 'off', detalle: 'Ningún buzón de Gmail conectado' },
  }
}

async function bankStatus(): Promise<HelpStatus> {
  const s = await safe(getBankConnectionStatus, null)
  if (!s) return envStatus(env('ENABLEBANKING_APP_ID', 'ENABLEBANKING_PRIVATE_KEY'), 'Configurado, sin sesión con el banco')
  if (!s.connected) return { estado: 'off', detalle: 'Sin sesión con el banco' }
  if (s.expires_soon) return { estado: 'aviso', detalle: `El permiso del banco caduca en ${s.days_remaining} día(s)` }
  return { estado: 'ok', detalle: `Banco conectado · quedan ${s.days_remaining} días de permiso` }
}

async function clientMcps(user: AuthUser): Promise<HelpMcp[]> {
  const allowed = await getAccessibleProjectIds(user)
  if (allowed && allowed.length === 0) return []
  type Row = { id: number; nombre: string; proyecto_id: string; proyecto: string | null; estado: string; herramientas: number }
  const rows = await safe(
    async () =>
      (
        await getPool().query<Row>(
          `SELECT m.id, m.nombre, m.proyecto_id::text AS proyecto_id, p.name AS proyecto, m.estado,
                  COALESCE(jsonb_array_length(m.tools), 0)::int AS herramientas
             FROM retencion_mcp_servers m
             LEFT JOIN proyectos p ON p.id = m.proyecto_id
            WHERE ($1::text[] IS NULL OR m.proyecto_id::text = ANY($1::text[]))
            ORDER BY p.name NULLS LAST, m.nombre`,
          [allowed]
        )
      ).rows,
    [] as Row[]
  )
  return rows.map((r) => ({ ...r, ...mcpStatus(r.estado) }))
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<HelpStatusResponse | { error: string }>) {
  let user: AuthUser
  try {
    user = await requireAuthAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })

  const meta = getMetaAdsConfig()
  const page = getMetaPageConfig()
  const [google, bank, instagram, zernio, warmbly, warmblyLast, mcps, unico, enlaceCrm] = await Promise.all([
    googleStatus(),
    bankStatus(),
    safe(async () => syncStatus(await getInstagramStatus()), envStatus(false)),
    safe(async () => syncStatus(await getZernioStatus()), envStatus(false)),
    safe(async () => syncStatus(await getWarmblyStatus()), envStatus(false)),
    safe(async () => (await listWarmblyWebhookCalls(1))[0] ?? null, null),
    clientMcps(user),
    safe(leerMcpUnificado, null),
    safe(() => leerEnlace(user.id), null),
  ])

  const status: Record<string, HelpStatus> = {
    ...google,
    meta_ads: envStatus(Boolean(meta.adsToken && meta.adAccountIds.length), `${meta.adAccountIds.length} cuenta(s) publicitaria(s)`),
    meta_leads: envStatus(Boolean(page.defaultPageToken || Object.keys(page.pageTokens).length), 'Webhook de formularios de Meta activo'),
    instagram,
    zernio,
    warmbly,
    warmbly_replies: webhookStatus(Boolean(warmblySigningSecret()), warmblyLast, 'Falta WARMBLY_SIGNING_SECRET'),
    enable_banking: bank,
    google_login: envStatus(env('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET')),
    google_drive: envStatus(env('GOOGLE_DRIVE_REFRESH_TOKEN'), 'Facturas y adjuntos en Drive'),
    google_places: envStatus(env('GOOGLE_PLACES_API_KEY')),
    whatsapp: isWhatsAppAgentEnabled()
      ? { estado: 'ok', detalle: 'Evolution API configurada y agente activo' }
      : evolutionBaseUrl() && evolutionApiKey()
        ? { estado: 'aviso', detalle: 'Evolution API configurada, agente apagado (WHATSAPP_AGENT)' }
        : envStatus(false),
    telegram: isAgentEnabled()
      ? { estado: 'ok', detalle: 'Bot configurado y agente activo' }
      : botToken()
        ? { estado: 'aviso', detalle: 'Bot configurado (avisos), agente apagado (TELEGRAM_AGENT)' }
        : envStatus(false),
    openrouter: envStatus(env('OPENROUTER_API_KEY')),
    openai: envStatus(env('OPENAI_API_KEY')),
    retell: envStatus(env('RETELL_API_KEY')),
    fireflies: envStatus(env('FIREFLIES_API_KEY')),
    soniox: envStatus(env('SONIOX_API_KEY')),
    calcom: envStatus(env('CALCOM_WEBHOOK_SECRET'), 'Webhook de reservas activo'),
    smtp: envStatus(env('SMTP_HOST') || env('INVOICES_SMTP_USER') || env('GMAIL_USER')),
    push: envStatus(env('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY')),
    github: envStatus(env('GITHUB_TOKEN')),
    cdmon: envStatus(env('CDMON_FTP_HOST', 'CDMON_FTP_USER')),
    webforms: envStatus(env('WEBFORM_ALLOWED_ORIGINS'), 'Formularios web aceptados'),
    mcp_unico: unico
      ? { estado: 'ok', detalle: unico.ultimo_uso ? `Enlace activo · último uso ${new Date(unico.ultimo_uso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}` : 'Enlace activo, todavía sin usar' }
      : { estado: 'off', detalle: 'Sin enlace: créalo en Retención → MCP único' },
    mcp_crm: user.role !== 'admin'
      ? { estado: 'ok', detalle: 'Solo para administradores' }
      : enlaceCrm
        ? { estado: 'ok', detalle: enlaceCrm.ultimo_uso ? `Tu enlace está activo · último uso ${new Date(enlaceCrm.ultimo_uso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}` : 'Tu enlace está activo, todavía sin usar' }
        : { estado: 'off', detalle: 'Sin enlace: créalo en Conectar IA' },
    // Funciona sin variable (usa el dominio del CRM), pero así el cliente vería la entrada al CRM.
    paginas_html:
      env('FORMS_PUBLIC_HOST') || env('NEXT_PUBLIC_FORMS_BASE_URL') || env('FORMS_BASE_URL')
        ? { estado: 'ok', detalle: 'Enlaces en el dominio de formularios' }
        : { estado: 'aviso', detalle: 'Sin FORMS_PUBLIC_HOST: los enlaces usan el dominio del CRM' },
  }

  // Solo los socios ven el detalle (errores de sincronización, cuentas…).
  if (user.role !== 'admin') {
    for (const k of Object.keys(status)) {
      const e = status[k].estado
      status[k] = { estado: e, detalle: e === 'ok' ? 'Conectado' : e === 'aviso' ? 'Revisar' : 'Sin configurar' }
    }
  }

  res.setHeader('Cache-Control', 'private, max-age=30')
  return res.status(200).json({ status, mcps })
}
