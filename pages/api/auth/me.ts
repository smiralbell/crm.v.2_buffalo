import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { findCrmUserById } from '@/lib/crm-users'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // La condición va aquí y con este texto exacto: así Next ni siquiera compila estos módulos
  // en local (ver next.config.js). En el servidor real siempre arrancan.
  if (process.env.CRM_BACKGROUND_JOBS !== '0') {
    // Arranca el sync bancario diario una vez (idempotente), sin instrumentation.
    void import('@/lib/enable-banking/daily-sync-scheduler')
      .then((m) => m.startBankSyncScheduler())
      .catch(() => {})
    // Correos Gmail → historial CRM (idempotente).
    void import('@/lib/integrations/google/gmail-sync-scheduler')
      .then((m) => m.startGmailSyncScheduler())
      .catch(() => {})
    // Motor del blog: revisa cada 10 min si toca escribir o publicar (idempotente).
    void import('@/lib/blog/engine')
      .then((m) => m.ensureRunner())
      .catch(() => {})
    void import('@/lib/retencion/watch-scheduler')
      .then((m) => m.startRetencionWatchScheduler())
      .catch(() => {})
    void import('@/lib/ops-reminder-scheduler')
      .then((m) => m.startOpsReminderScheduler())
      .catch(() => {})
    void import('@/lib/invoices/recurring-scheduler')
      .then((m) => m.startRecurringInvoiceScheduler())
      .catch(() => {})
    void import('@/lib/integrations/meta/scheduler')
      .then((m) => m.startMetaLeadRetryScheduler())
      .catch(() => {})
    void import('@/lib/integrations/meta/ads-scheduler')
      .then((m) => m.startMetaAdsSyncScheduler())
      .catch(() => {})
    // Instagram ← API oficial de Meta cada 3 h (si hay token de Meta)
    void import('@/lib/marketing/instagram')
      .then((m) => m.startInstagramSyncScheduler())
      .catch(() => {})
    // YouTube Shorts y TikTok ← Zernio cada 3 h (solo si ZERNIO_API_KEY)
    void import('@/lib/marketing/zernio')
      .then((m) => m.startZernioSyncScheduler())
      .catch(() => {})
    // Email outreach ← Warmbly cada 2 h (solo si WARMBLY_API_KEY)
    void import('@/lib/marketing/warmbly')
      .then((m) => m.startWarmblySyncScheduler())
      .catch(() => {})
    // Planificación: publica sola cada pieza a su hora (Instagram por Meta; YouTube y TikTok por Zernio)
    void import('@/lib/marketing/plan-publisher')
      .then((m) => m.startPlanPublisher())
      .catch(() => {})
    // Agente de Telegram: webhook + avisos programados (solo si TELEGRAM_AGENT=1).
    void import('@/lib/telegram-agent/scheduler')
      .then((m) => m.startTelegramAgent())
      .catch(() => {})
    // Agente por WhatsApp: webhook en Evolution + avisos (solo si WHATSAPP_AGENT=1).
    void import('@/lib/whatsapp-agent/setup')
      .then((m) => m.startWhatsAppAgent())
      .catch(() => {})
    // Demos por WhatsApp: webhook en Evolution (solo si EVOLUTION_DEMOS_INSTANCE).
    void import('@/lib/demos/whatsapp')
      .then((m) => m.startDemosWhatsApp())
      .catch(() => {})
    // Marketing: apunta cada hora en qué columna está cada tarjeta (solo lee el pipeline).
    void import('@/lib/marketing/sales')
      .then((m) => m.startMarketingSnapshotScheduler())
      .catch(() => {})
    // Ventas 2027: leads nuevos al pipeline, reuniones del calendario de Buffalo, grabaciones y cobros (cada 15 min).
    void import('@/lib/ventas/automatico')
      .then((m) => m.startVentasScheduler())
      .catch(() => {})
    // Una sola vez: el antiguo Checklist pasa a las Tareas de Santi y Sergi.
    void import('@/lib/checklist/migrate-to-tareas')
      .then((m) => m.startChecklistMigration())
      .catch(() => {})
  }

  try {
    let user = await requireAuthAPI(req, res)
    if (user.id > 0) {
      try {
        const dev = await findCrmUserById(user.id)
        if (dev?.name) user = { ...user, name: dev.name }
      } catch {
        // mantener nombre de sesión
      }
    }
    return res.status(200).json({ user })
  } catch {
    return
  }
}
