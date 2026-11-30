import { isSmtpConfigured, sendMail } from '@/lib/mail/smtp'
import { isWhatsAppAgentEnabled } from '@/lib/whatsapp-agent/config'

/**
 * Canal de respaldo para no perder leads cuando WhatsApp (Evolution) o la IA fallan.
 *
 *   - Un lead de formulario web se avisa SIEMPRE por correo, marcado como URGENTE,
 *     independientemente de si WhatsApp funciona.
 *   - Si Evolution se desconecta o falla un envío, o si la IA se queda sin saldo o
 *     sin token, se manda un correo con una plantilla que explica qué pasa y qué hacer.
 *
 * Destino: LEAD_FALLBACK_EMAIL (por defecto agenciabuffaloo@gmail.com).
 * Nunca lanza: si el correo también falla, solo se deja constancia en el log.
 */

export const DEFAULT_FALLBACK_EMAIL = 'agenciabuffaloo@gmail.com'

/** No repetir la misma alerta más de una vez en este intervalo (por proceso). */
const COOLDOWN_MS = 30 * 60_000
const HEALTH_EVERY_MS = 5 * 60_000

const lastSent = new Map<string, number>()
let lastHealthAt = 0
let channelWasDown = false

/** Solo para tests: olvida los límites de repetición y el estado del canal. */
export function __resetLeadFallbackForTests(): void {
  lastSent.clear()
  lastHealthAt = 0
  channelWasDown = false
}

export function leadFallbackEmail(): string {
  return (process.env.LEAD_FALLBACK_EMAIL || '').trim() || DEFAULT_FALLBACK_EMAIL
}

export interface FallbackMail {
  subject: string
  text: string
  html?: string
  urgent?: boolean
  /** Clave para el límite de repetición. Sin clave, siempre se envía. */
  throttleKey?: string
  throttleMs?: number
}

/** Envía un correo al canal de respaldo. true si salió. Nunca lanza. */
export async function sendFallbackMail(mail: FallbackMail): Promise<boolean> {
  if (mail.throttleKey) {
    const now = Date.now()
    const last = lastSent.get(mail.throttleKey) ?? 0
    if (now - last < (mail.throttleMs ?? COOLDOWN_MS)) return false
    lastSent.set(mail.throttleKey, now)
  }
  try {
    if (!isSmtpConfigured()) {
      console.warn('[lead-fallback] SMTP sin configurar: no se envía el aviso', mail.subject)
      return false
    }
    await sendMail({
      to: leadFallbackEmail(),
      subject: `${mail.urgent ? '[URGENTE] ' : ''}${mail.subject}`,
      text: mail.text,
      html: mail.html,
    })
    return true
  } catch (e) {
    console.error('[lead-fallback] no se pudo enviar el correo', e instanceof Error ? e.message : e)
    return false
  }
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Lead que entra por cualquier canal (web, Cal.com, Meta Ads, Retell…): siempre urgente
 * y por correo, sea cual sea el estado de WhatsApp. Nunca escribe al cliente.
 */
export function sendUrgentLeadAlert(input: { origen: string; quien: string; lines: string[] }): Promise<boolean> {
  const text = [`Origen: ${input.origen}`, ...input.lines].join('\n')
  return sendFallbackMail({
    subject: `NUEVO LEAD · ${input.origen.toUpperCase()}: ${input.quien}`,
    text,
    html: `<p><strong>Lead nuevo (${escHtml(input.origen)}): revisar hoy.</strong></p>${[`Origen: ${input.origen}`, ...input.lines]
      .map((l) => `<p>${escHtml(l)}</p>`)
      .join('')}`,
    urgent: true,
  })
}

/** Plantilla: el canal de WhatsApp no envía o está desconectado. */
export function sendChannelDownAlert(motivo: string): Promise<boolean> {
  const text = [
    'AVISO DEL CRM: el canal de WhatsApp no está funcionando.',
    '',
    `Motivo: ${motivo}`,
    '',
    'Los avisos de leads y las respuestas del agente no están saliendo por WhatsApp.',
    'Mientras tanto, los leads de formulario llegan a este correo.',
    '',
    'Qué hacer: reconectar la instancia «asistente-crm» en Evolution (pedir el QR y escanearlo desde el móvil del número).',
  ].join('\n')
  return sendFallbackMail({
    subject: 'Aviso: WhatsApp del CRM no funciona',
    text,
    html: text.split('\n').map((l) => `<p>${escHtml(l) || '&nbsp;'}</p>`).join(''),
    urgent: true,
    throttleKey: 'channel-down',
  })
}

/** Plantilla: la IA del agente falla (sin saldo, token inválido o error del proveedor). */
export function sendAiDownAlert(motivo: string): Promise<boolean> {
  const text = [
    'AVISO DEL CRM: la IA del agente de WhatsApp ha fallado.',
    '',
    `Motivo: ${motivo}`,
    '',
    'El agente no puede responder hasta que se resuelva. Los mensajes siguen guardados.',
    'Qué hacer: revisar el saldo y la clave de OpenRouter (OPENROUTER_API_KEY).',
  ].join('\n')
  return sendFallbackMail({
    subject: 'Aviso: la IA del CRM no responde',
    text,
    html: text.split('\n').map((l) => `<p>${escHtml(l) || '&nbsp;'}</p>`).join(''),
    urgent: true,
    throttleKey: 'ai-down',
  })
}

/** Llamado cuando un envío por Evolution falla. */
export function reportWhatsAppSendFailure(detail: string): void {
  void sendChannelDownAlert(`Un envío por Evolution ha fallado: ${detail.slice(0, 300)}`)
}

/**
 * Comprueba cada 5 minutos que la instancia de WhatsApp está conectada.
 * Avisa si se desconecta (o si Evolution no responde, p. ej. por una clave mal puesta)
 * y avisa de nuevo cuando vuelve.
 */
export async function tickWhatsAppHealth(
  getState: () => Promise<string>,
  now = Date.now()
): Promise<void> {
  if (!isWhatsAppAgentEnabled()) return
  if (now - lastHealthAt < HEALTH_EVERY_MS) return
  lastHealthAt = now
  let state: string
  try {
    state = await getState()
  } catch (e) {
    channelWasDown = true
    await sendChannelDownAlert(`Evolution no responde: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
    return
  }
  if (state === 'open') {
    if (channelWasDown) {
      channelWasDown = false
      await sendFallbackMail({
        subject: 'WhatsApp del CRM recuperado',
        text: 'La instancia de WhatsApp vuelve a estar conectada. Los avisos vuelven a salir por WhatsApp.',
        throttleKey: 'channel-recovered',
        throttleMs: 60_000,
      })
    }
    return
  }
  channelWasDown = true
  await sendChannelDownAlert(`La instancia está en estado «${state}», no conectada.`)
}
