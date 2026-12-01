import { describe, expect, it } from 'vitest'
import { envStatus, mcpStatus, syncStatus } from './status'

describe('estado de la Ayuda', () => {
  it('variables de entorno', () => {
    expect(envStatus(true).estado).toBe('ok')
    expect(envStatus(false).estado).toBe('off')
  })

  it('última sincronización', () => {
    expect(syncStatus({ configured: false, last_run: null, ok: null, message: null }).estado).toBe('off')
    expect(syncStatus({ configured: true, last_run: null, ok: null, message: null }).estado).toBe('aviso')
    expect(syncStatus({ configured: true, last_run: '2026-11-30T10:00:00Z', ok: false, message: 'x' }).estado).toBe('aviso')
    const ok = syncStatus({ configured: true, last_run: '2026-11-30T10:00:00Z', ok: true, message: null })
    expect(ok.estado).toBe('ok')
    expect(ok.detalle).toContain('Última sincronización')
  })

  it('MCP de cliente', () => {
    expect(mcpStatus('conectado').estado).toBe('ok')
    expect(mcpStatus('bloqueado').estado).toBe('aviso')
    expect(mcpStatus('error').estado).toBe('aviso')
    expect(mcpStatus('pendiente').estado).toBe('off')
  })
})
