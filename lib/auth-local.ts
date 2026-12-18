import { createHash, timingSafeEqual } from 'crypto'
import type { AuthUser } from '@/lib/auth'

/**
 * Entrada de administrador SOLO para trabajar en local, con CRM_ADMIN_EMAIL y CRM_ADMIN_PASSWORD
 * del .env y sin tocar la base de datos. En el servidor real no existe: CRM_LOCAL_LOGIN lo fija
 * next.config.js y solo vale '1' con `npm run dev`. Además, la petición tiene que salir de este
 * mismo equipo (ni red local ni túneles tipo ngrok).
 */
export interface LoginOrigin {
  host?: string
  remoteAddress?: string
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function sameText(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(a), digest(b))
}

/**
 * `null`: no es el administrador local, sigue el acceso normal.
 * `{ user: null }`: es su correo, pero la contraseña no coincide.
 */
export function checkLocalAdmin(
  email: string,
  password: string,
  origin: LoginOrigin
): { user: AuthUser | null } | null {
  if (process.env.CRM_LOCAL_LOGIN !== '1') return null
  if (!LOCAL_HOST.test(origin.host ?? '') || !LOCAL_ADDRESSES.has(origin.remoteAddress ?? '')) return null

  const adminEmail = process.env.CRM_ADMIN_EMAIL?.trim().toLowerCase()
  const adminPassword = process.env.CRM_ADMIN_PASSWORD
  if (!adminEmail || !adminPassword) return null
  if (email.trim().toLowerCase() !== adminEmail) return null

  if (!sameText(password, adminPassword)) return { user: null }
  return { user: { id: 0, email: adminEmail, name: 'Administrador', role: 'admin' } }
}
