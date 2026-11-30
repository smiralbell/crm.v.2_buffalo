import { createHmac, timingSafeEqual, randomBytes } from 'crypto'
import { google } from 'googleapis'
import type { AuthUser } from '@/lib/auth'
import { googleOwnerKey } from '@/lib/integrations/google/owner'

export const GOOGLE_CALENDAR_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.readonly'

/** Lectura de Gmail: los correos con contactos del CRM se vuelcan al historial. */
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'

/** Lectura de Search Console (clics, impresiones y posiciones de la web en Google). */
export const SEARCH_CONSOLE_READONLY_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly'

export function hasSearchConsoleScope(scopes: string | null | undefined): boolean {
  return Boolean(scopes && scopes.split(/\s+/).includes(SEARCH_CONSOLE_READONLY_SCOPE))
}

export function hasGmailScope(scopes: string | null | undefined): boolean {
  return Boolean(scopes && scopes.split(/\s+/).includes(GMAIL_READONLY_SCOPE))
}

export function getGoogleRedirectUri(): string {
  return (
    process.env.GOOGLE_REDIRECT_URI ||
    'https://n8n-crmv2-buffalo.zedf6b.easypanel.host/api/integrations/google/callback'
  )
}

export function getGoogleOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET deben estar configurados')
  }
  return new google.auth.OAuth2(clientId, clientSecret, getGoogleRedirectUri())
}

function stateSecret(): string {
  return process.env.SESSION_SECRET || 'default-secret-change-in-production'
}

/** state firmado: ownerKey|nonce|exp|sig. Con `purpose` el nonce lo lleva delante (p. ej. «sc-…») para volver a la pantalla que pidió la conexión. */
export function createOAuthState(user: AuthUser, purpose?: 'sc'): string {
  const ownerKey = googleOwnerKey(user)
  const nonce = `${purpose ? `${purpose}-` : ''}${randomBytes(8).toString('hex')}`
  const exp = String(Date.now() + 15 * 60 * 1000)
  const payload = `${ownerKey}|${nonce}|${exp}`
  const sig = createHmac('sha256', stateSecret()).update(payload).digest('hex')
  return Buffer.from(`${payload}|${sig}`).toString('base64url')
}

export function parseOAuthState(state: string): { ownerKey: string; purpose: 'sc' | null } | null {
  try {
    const decoded = Buffer.from(state, 'base64url').toString('utf8')
    const parts = decoded.split('|')
    if (parts.length !== 4) return null
    const [ownerKey, nonce, exp, sig] = parts
    if (!ownerKey || !nonce || !exp || !sig) return null
    const payload = `${ownerKey}|${nonce}|${exp}`
    const expected = createHmac('sha256', stateSecret()).update(payload).digest('hex')
    const a = Buffer.from(expected, 'hex')
    const b = Buffer.from(sig, 'hex')
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    if (Date.now() > Number(exp)) return null
    return { ownerKey, purpose: nonce.startsWith('sc-') ? 'sc' : null }
  } catch {
    return null
  }
}

export function buildGoogleConnectUrl(user: AuthUser, opts: { searchConsole?: boolean } = {}): string {
  const client = getGoogleOAuth2Client()
  // Search Console se pide además de lo de siempre (calendario y Gmail), para que la conexión de esa persona siga completa
  const scope = [GOOGLE_CALENDAR_READONLY_SCOPE, GMAIL_READONLY_SCOPE, 'openid', 'email', 'profile']
  if (opts.searchConsole) scope.push(SEARCH_CONSOLE_READONLY_SCOPE)
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope,
    state: createOAuthState(user, opts.searchConsole ? 'sc' : undefined),
  })
}
