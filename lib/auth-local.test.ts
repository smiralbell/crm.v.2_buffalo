import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkLocalAdmin } from '@/lib/auth-local'

const here = { host: 'localhost:3000', remoteAddress: '::1' }

describe('administrador local por variables de entorno', () => {
  beforeEach(() => {
    vi.stubEnv('CRM_LOCAL_LOGIN', '1')
    vi.stubEnv('CRM_ADMIN_EMAIL', 'Jefe@Demo.test')
    vi.stubEnv('CRM_ADMIN_PASSWORD', 'clave-de-prueba')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('entra como administrador con el correo y la contraseña del .env', () => {
    expect(checkLocalAdmin('jefe@demo.test', 'clave-de-prueba', here)).toEqual({
      user: { id: 0, email: 'jefe@demo.test', name: 'Administrador', role: 'admin' },
    })
  })

  it('con otra contraseña no entra', () => {
    expect(checkLocalAdmin('jefe@demo.test', 'otra', here)).toEqual({ user: null })
  })

  it('otro correo sigue el acceso normal', () => {
    expect(checkLocalAdmin('laura@demo.test', 'clave-de-prueba', here)).toBeNull()
  })

  it('en el servidor real no existe', () => {
    for (const value of ['0', '']) {
      vi.stubEnv('CRM_LOCAL_LOGIN', value)
      expect(checkLocalAdmin('jefe@demo.test', 'clave-de-prueba', here)).toBeNull()
    }
  })

  it('no vale desde la red ni por un túnel público', () => {
    const outside = [
      { host: '192.168.1.20:3000', remoteAddress: '192.168.1.33' },
      { host: 'localhost:3000', remoteAddress: '192.168.1.33' },
      { host: 'demo.ngrok.app', remoteAddress: '127.0.0.1' },
      { host: 'localhost.malo.com', remoteAddress: '127.0.0.1' },
      {},
    ]
    for (const origin of outside) expect(checkLocalAdmin('jefe@demo.test', 'clave-de-prueba', origin)).toBeNull()
  })

  it('sin las variables rellenas no entra nadie', () => {
    vi.stubEnv('CRM_ADMIN_PASSWORD', '')
    expect(checkLocalAdmin('jefe@demo.test', '', here)).toBeNull()
  })
})
