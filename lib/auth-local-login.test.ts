import type { NextApiRequest, NextApiResponse } from 'next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const verifyCrmUserPassword = vi.fn()
vi.mock('@/lib/crm-users', () => ({
  verifyCrmUserPassword: (email: string, password: string) => verifyCrmUserPassword(email, password),
}))

import { getSessionUser } from '@/lib/auth'
import handler from '@/pages/api/auth/login'

async function login(email: string, password: string) {
  const out = { status: 0, body: {} as Record<string, unknown>, cookie: '' }
  const res = {
    status(code: number) {
      out.status = code
      return this
    },
    json(body: Record<string, unknown>) {
      out.body = body
      return this
    },
    setHeader(_name: string, value: string) {
      out.cookie = value
    },
  }
  const req = {
    method: 'POST',
    body: { email, password },
    headers: { host: 'localhost:3000' },
    socket: { remoteAddress: '::1' },
  }
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse)
  return out
}

describe('POST /api/auth/login en local', () => {
  beforeEach(() => {
    verifyCrmUserPassword.mockReset().mockRejectedValue(new Error('sin base de datos'))
    vi.stubEnv('CRM_LOCAL_LOGIN', '1')
    vi.stubEnv('CRM_ADMIN_EMAIL', 'jefe@demo.test')
    vi.stubEnv('CRM_ADMIN_PASSWORD', 'clave-de-prueba')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('entra al dashboard con sesión de administrador sin tocar la base de datos', async () => {
    const out = await login('jefe@demo.test', 'clave-de-prueba')
    expect(out).toMatchObject({ status: 200, body: { success: true, redirect: '/dashboard' } })
    const token = out.cookie.match(/^session_id=([^;]+)/)?.[1]
    expect(getSessionUser(token)).toMatchObject({ role: 'admin', email: 'jefe@demo.test' })
    expect(verifyCrmUserPassword).not.toHaveBeenCalled()
  })

  it('con la contraseña mal lo dice al momento, también sin base de datos', async () => {
    expect(await login('jefe@demo.test', 'otra')).toMatchObject({ status: 401, cookie: '' })
    expect(verifyCrmUserPassword).not.toHaveBeenCalled()
  })

  it('en el servidor real esas variables no dan acceso', async () => {
    vi.stubEnv('CRM_LOCAL_LOGIN', '0')
    verifyCrmUserPassword.mockResolvedValue(null)
    expect(await login('jefe@demo.test', 'clave-de-prueba')).toMatchObject({ status: 401, cookie: '' })
    expect(verifyCrmUserPassword).toHaveBeenCalled()
  })
})
