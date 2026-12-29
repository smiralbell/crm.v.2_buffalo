import { describe, expect, it } from 'vitest'
import { aplicarInvestigacion, clavePrograma, InvestigacionSchema, limpiarInvestigacion, vigente, type EstadoEnlace, type InvestigacionApi } from './apis'
import { aplicarAccion, fichaVacia } from './ficha'

const DOC = 'https://developer.ejemplo.com/orders'
const FORO = 'https://foro.ejemplo.com/hilo'
const mapa = (x: Record<string, EstadoEnlace>) => new Map(Object.entries(x))
const respuesta = (o: Record<string, unknown>) => InvestigacionSchema.parse({ api: 'publica', resumen: 'Tiene API.', documentacion: [{ titulo: 'Pedidos', url: DOC }], ...o })
const op = (viabilidad: string, url: string | null, operacion = 'Crear pedidos en borrador') => ({ operacion, viabilidad, explicacion: 'x', url })

describe('investigar API: reglas de evidencia', () => {
  it('un mismo programa escrito de otra forma es el mismo, y otro parecido no', () => {
    expect(clavePrograma('Sage-50 Cloud')).toBe(clavePrograma('sage 50 cloud'))
    expect(clavePrograma('El programa Factusol')).toBe(clavePrograma('FactuSOL'))
    expect(clavePrograma('Sage 50')).not.toBe(clavePrograma('Sage 200'))
  })

  it('la IA no puede decir «probado» y sin enlace nada está documentado ni bloqueado', () => {
    const d = limpiarInvestigacion(respuesta({ operaciones: [op('probado', DOC, 'Leer clientes'), op('documentado', null, 'Enviar facturas'), op('bloqueado', null, 'Borrar almacenes')] }), mapa({ [DOC]: 'ok' }))
    expect(d.operaciones.map((o) => o.viabilidad)).toEqual(['documentado', 'incierto', 'incierto'])
  })

  it('un enlace que no abre se quita y lo que se apoyaba en él baja a incierto', () => {
    const d = limpiarInvestigacion(respuesta({ operaciones: [op('bloqueado', FORO), op('documentado', DOC, 'Leer clientes')] }), mapa({ [DOC]: 'sin_comprobar', [FORO]: 'caido' }))
    expect(d.operaciones[0]).toMatchObject({ viabilidad: 'incierto', url: null })
    expect(d.operaciones[1].viabilidad).toBe('documentado')
    expect(d.documentacion[0].estado).toBe('sin_comprobar')
    expect(JSON.stringify(d)).not.toContain(FORO)
  })

  it('sin nada que enseñar, la API queda como no localizada', () => {
    expect(limpiarInvestigacion(respuesta({}), mapa({ [DOC]: 'caido' })).api).toBe('no_localizada')
  })

  it('lo que probó una persona se conserva al volver a investigar', () => {
    const previa = limpiarInvestigacion(respuesta({ operaciones: [op('documentado', DOC)] }), mapa({ [DOC]: 'ok' }))
    previa.operaciones[0] = { ...previa.operaciones[0], viabilidad: 'probado', probada: { por: 'Sergi', en: '2026-01-01T00:00:00Z', nota: '' } }
    const igual = limpiarInvestigacion(respuesta({ operaciones: [op('incierto', null)] }), mapa({ [DOC]: 'ok' }), previa)
    expect(igual.operaciones[0]).toMatchObject({ viabilidad: 'probado', probada: { por: 'Sergi' } })
    expect(limpiarInvestigacion(respuesta({ operaciones: [] }), mapa({ [DOC]: 'ok' }), previa).operaciones).toHaveLength(1)
  })

  it('caduca a los 90 días', () => {
    const hoy = new Date('2026-06-01')
    expect(vigente({ investigada_at: '2026-04-01T00:00:00Z' }, hoy)).toBe(true)
    expect(vigente({ investigada_at: '2026-02-01T00:00:00Z' }, hoy)).toBe(false)
    expect(vigente({ investigada_at: null }, hoy)).toBe(false)
  })

  it('pasa la viabilidad a las conexiones de ese programa, y a ninguna otra', () => {
    const datos = limpiarInvestigacion(respuesta({ operaciones: [op('documentado', DOC)] }), mapa({ [DOC]: 'ok' })) as InvestigacionApi
    const f = [
      ['Sage 50', 'Crear pedidos en borrador'],
      ['Sage 50', 'Leer el almacén de cada tienda'],
      ['Holded', 'Crear pedidos en borrador'],
    ].reduce((x, [programa, operacion]) => aplicarAccion(x, { que: 'integracion_crear', programa, operacion, segs: [] }), fichaVacia())
    const r = aplicarInvestigacion(f, { id: 'a', programa: 'Sage-50', datos })
    expect(r.integraciones.map((i) => i.viabilidad)).toEqual(['documentado', 'incierto', null])
    // Apuntar dos veces la misma conexión no la duplica
    expect(aplicarAccion(r, { que: 'integracion_crear', programa: 'sage 50', operacion: 'Crear pedidos en borrador', segs: [] }).integraciones).toHaveLength(3)
  })
})
