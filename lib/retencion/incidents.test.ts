import { describe, expect, it } from 'vitest'
import { incidentErrorHash } from '@/lib/retencion/incidents'
import {
  afectacionEmpeora,
  incidentAlertText,
  incidentExample,
  normalizeAfectacion,
  parseIncidentPayload,
} from '@/lib/retencion/incident-fields'
import { buildIncidentsMarkdown } from '@/lib/retencion/incident-guide'

const ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

describe('incidencias de retención', () => {
  it('el mismo error (espacios/mayúsculas) comparte hash', () => {
    expect(incidentErrorHash('Timeout en /pagos')).toBe(incidentErrorHash('  timeout en /pagos  '))
    expect(incidentErrorHash('Timeout\n  at x')).toBe(incidentErrorHash('Timeout at x'))
  })

  it('errores distintos no comparten hash', () => {
    expect(incidentErrorHash('Timeout en /pagos')).not.toBe(incidentErrorHash('Timeout en /login'))
  })

  it('el formato antiguo sigue valiendo y dice qué falta', () => {
    const p = parseIncidentPayload({ error: '  boom  ', client_id: ID })
    expect(p).toMatchObject({ error: 'boom', clientId: ID, explicacion: null, posibleSolucion: null, afectacion: null })
    expect(p.avisos).toHaveLength(3)
  })

  it('lee todos los campos y deja el error tal cual, con sus líneas', () => {
    const ej = incidentExample(ID)
    const p = parseIncidentPayload(ej)
    expect(p).toMatchObject({
      error: ej.error,
      explicacion: ej.explicacion,
      posibleSolucion: ej.posible_solucion,
      afectacion: 'parcial',
      afectacionDetalle: ej.afectacion_detalle,
      avisos: [],
    })
    expect(p.error).toContain('\n    at ')
  })

  it('un error que llega como objeto se guarda entero', () => {
    expect(parseIncidentPayload({ error: { code: 500, message: 'x' }, client_id: ID }).error).toContain('"code": 500')
    expect(parseIncidentPayload({ error: {}, client_id: ID }).error).toBe('')
    expect(parseIncidentPayload(null)).toMatchObject({ error: '', clientId: null })
  })

  it('entiende la afectación escrita de otras formas y no pierde la que no reconoce', () => {
    expect(normalizeAfectacion('Todo el proyecto')).toBe('total')
    expect(normalizeAfectacion('Conversación')).toBe('conversacion')
    expect(normalizeAfectacion('constructor')).toBeNull()
    expect(parseIncidentPayload({ error: 'x', afectacion: { nivel: 'parcial', detalle: 'citas' } })).toMatchObject({
      afectacion: 'parcial',
      afectacionDetalle: 'citas',
    })
    const raro = parseIncidentPayload({ error: 'x', afectacion: 'va a ratos', afectacion_detalle: 'desde las 9' })
    expect(raro.afectacion).toBeNull()
    expect(raro.afectacionDetalle).toBe('va a ratos\ndesde las 9')
    expect(raro.avisos.some((a) => a.includes('no reconocida'))).toBe(true)
  })

  it('solo se vuelve a avisar si pasa a afectar a una parte o a todo', () => {
    expect(afectacionEmpeora('conversacion', 'total')).toBe(true)
    expect(afectacionEmpeora(null, 'parcial')).toBe(true)
    expect(afectacionEmpeora('ninguna', 'conversacion')).toBe(false)
    expect(afectacionEmpeora('total', 'total')).toBe(false)
    expect(afectacionEmpeora('total', 'parcial')).toBe(false)
  })

  it('el aviso empieza por la afectación y acaba en el error; sin campos nuevos, solo el error', () => {
    const t = incidentAlertText(parseIncidentPayload(incidentExample(ID)))
    expect(t).toMatch(/^Afectación: Grave · Una parte del proyecto — No se guarda/)
    expect(t.indexOf('Qué ha pasado:')).toBeLessThan(t.indexOf('Posible solución:'))
    expect(t).toMatch(/Error: TimeoutError.*$/)
    expect(incidentAlertText(parseIncidentPayload({ error: 'boom' }))).toBe('boom')
  })

  it('la guía lleva los datos del proyecto, todos los campos y un ejemplo que el webhook entiende', () => {
    const md = buildIncidentsMarkdown({ proyectoId: ID, proyectoName: 'PREICO', url: 'https://crm.test/api/webhooks/incidents', token: 'tok' })
    for (const x of [ID, 'tok', 'explicacion', 'posible_solucion', 'afectacion_detalle', '`total`', '`parcial`', '`conversacion`', '`ninguna`']) {
      expect(md).toContain(x)
    }
    const json = /```json\n([\s\S]*?)\n```/.exec(md)![1]
    expect(parseIncidentPayload(JSON.parse(json)).avisos).toEqual([])
    expect(md).not.toContain('undefined')
  })
})
