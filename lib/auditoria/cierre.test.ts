import { describe, expect, it } from 'vitest'
import { aplicarAccionCierre, cierreEnTexto, CierreSchema, clasificar, montarCierre, SECCIONES, seccionesVisibles, seguimientoEnTexto } from './cierre'
import type { EvaluacionGuardada } from './evaluaciones'
import { aplicarAccion, fichaVacia, type Ficha, type Viabilidad } from './ficha'

const respuesta = (o = {}) =>
  CierreSchema.parse({
    resumen: 'Una distribuidora que pasa pedidos a mano y quiere automatizarlo.',
    secciones: { problemas: [{ texto: 'Copian 40 pedidos al día', segs: [1, 999] }], cliente: ['Distribuciones Vidal'] },
    pedir: [{ texto: 'Veinte correos reales de pedidos', para_que: 'Para medir los formatos', imprescindible: true }],
    dudas: [],
    reformular: null,
    ...o,
  })
/** Ficha con todo confirmado y una conexión en el estado que se diga. */
const ficha = (v?: Viabilidad | null): Ficha => {
  let f = fichaVacia()
  if (v !== undefined) f = aplicarAccion(f, { que: 'integracion_crear', programa: 'Sage 50', operacion: 'Crear pedidos en borrador', segs: [] })
  return { ...f, requisitos: f.requisitos.map((r) => ({ ...r, estado: 'confirmado' as const })), integraciones: f.integraciones.map((i) => ({ ...i, viabilidad: v ?? null })) }
}
const fuentes = (f: Ficha, evaluaciones: EvaluacionGuardada[] = []) => ({ reunion: { modalidad: 'presencial' as const, nombre: 'Laura Vidal', empresa: 'Vidal' }, ficha: f, apis: [], evaluaciones })
const montar = (f: Ficha, o = {}, ev: EvaluacionGuardada[] = [], previo = null as Parameters<typeof montarCierre>[3]) => montarCierre(respuesta(o), fuentes(f, ev), new Set([1]), previo)

const alternativa = (nombre: string, depende_de: { programa: string; operacion: string; viabilidad: null }[] = [], pedir_al_cliente: string[] = []) => ({
  nombre, como_funciona: 'x', tecnologia: [], complejidad: 'baja' as const, fiabilidad: 'alta' as const, fiabilidad_motivo: '', mantenimiento: 'baja' as const, ventajas: [], limitaciones: [], pedir_al_cliente, pruebas: [], depende_de,
})
const evaluacion = (elegida: string | null): EvaluacionGuardada => ({
  id: 'e', pregunta: '', segs: [], estado: 'lista', error: null, creada_por: null, created_at: '', elegida,
  datos: {
    problema: 'Pasar pedidos', recomendada: 'Fichero', por_que: 'Más sencillo', descartadas: [], similares: [], supuestos: [], fuentes: [],
    alternativas: [alternativa('API', [{ programa: 'Sage 50', operacion: 'Crear pedidos en borrador', viabilidad: null }]), alternativa('Fichero', [], ['Un fichero de ejemplo de importación'])],
  },
})
const estado = (f: Ficha, o = {}, ev: EvaluacionGuardada[] = []) => clasificar(montar(f, o, ev), fuentes(f, ev)).estado

describe('cierre: en qué punto queda', () => {
  it('sin nada pendiente, lista para presupuestar', () => expect(estado(ficha('probado'), { pedir: [] })).toBe('presupuestar'))
  it('falta algo imprescindible del cliente, y al recibirlo cambia sola', () => {
    const x = fuentes(ficha('documentado'))
    const c = montar(x.ficha)
    expect(clasificar(c, x).estado).toBe('cliente')
    const hecho = aplicarAccionCierre(c, { que: 'pedido', id: c.pedir[0].id, hecho: true }, seccionesVisibles(c, x), 'Buffalo AI')
    expect(clasificar(hecho, x).estado).toBe('presupuestar')
  })
  it('una conexión sin confirmar o sin investigar pesa más que lo del cliente', () => {
    expect(estado(ficha('incierto'))).toBe('tecnica')
    expect(estado(ficha(null))).toBe('tecnica')
  })
  it('una duda técnica abierta cuenta aunque nombre un programa que ya está probado', () => {
    const x = fuentes(ficha('probado'))
    const c = montar(x.ficha, { pedir: [], dudas: [{ texto: '¿Se pueden importar albaranes en Sage 50 desde un fichero?', responsable: 'Sergi', accion: 'Probarlo' }] })
    expect(clasificar(c, x).estado).toBe('tecnica')
    const resuelta = aplicarAccionCierre(c, { que: 'duda', id: c.dudas[0].id, resuelta: true }, seccionesVisibles(c, x), '')
    expect(clasificar(resuelta, x).estado).toBe('presupuestar')
  })
  it('dar por resuelta la duda de una conexión la quita de en medio y no se repite el motivo', () => {
    const x = fuentes(ficha('incierto'))
    const c = montar(x.ficha, { pedir: [] })
    expect(clasificar(c, x).motivos).toHaveLength(1)
    const resuelta = aplicarAccionCierre(c, { que: 'duda', id: c.dudas[0].id, resuelta: true }, seccionesVisibles(c, x), '')
    expect(clasificar(resuelta, x).estado).toBe('presupuestar')
  })
  it('bloqueada obliga a reformular, salvo que se haya elegido otro camino', () => {
    expect(estado(ficha('bloqueado'))).toBe('reformular')
    expect(estado(ficha('bloqueado'), {}, [evaluacion(null)])).toBe('reformular')
    expect(estado(ficha('bloqueado'), {}, [evaluacion('Fichero')])).toBe('cliente')
    expect(estado(ficha('bloqueado'), {}, [evaluacion('API')])).toBe('reformular')
  })
  it('sin información suficiente no está para presupuestar aunque nadie apunte qué falta', () => expect(estado(fichaVacia(), { pedir: [] })).toBe('cliente'))
  it('si la cambia una persona, manda la persona', () => {
    const x = fuentes(ficha('bloqueado'))
    const c = aplicarAccionCierre(montar(x.ficha), { que: 'clasificacion', estado: 'cliente' }, seccionesVisibles(montar(x.ficha), x), '')
    expect(clasificar(c, x)).toMatchObject({ estado: 'cliente', manual: true })
  })
})

describe('cierre: qué se guarda', () => {
  it('toda duda tiene responsable y acción, y ninguna conexión sin confirmar se queda fuera', () => {
    const f = { ...ficha('incierto'), personas: [{ hablante: 'Persona 2', nombre: 'Sergi', papel: 'buffalo' as const, cargo: null, manual: true }] }
    const c = montar(f, { dudas: [{ texto: '¿Quién guarda las copias?', responsable: '', accion: '' }] })
    expect(c.dudas).toHaveLength(2)
    expect(c.dudas.every((d) => d.responsable === 'Sergi' && d.accion)).toBe(true)
    expect(c.dudas[1].texto).toContain('Sage 50')
  })
  it('lo que falta en la ficha y lo que pide la solución elegida acaban en el seguimiento', () => {
    const f = aplicarAccion(ficha('probado'), { que: 'dato_crear', tipo: 'falta', texto: 'Qué versión de Sage tienen', segs: [] })
    const textos = montar(f, {}, [evaluacion('Fichero')]).pedir.map((p) => p.texto)
    expect(textos).toEqual(expect.arrayContaining(['Qué versión de Sage tienen', 'Un fichero de ejemplo de importación']))
  })
  it('no se cita un fragmento que no existe', () => expect(montar(ficha()).secciones.problemas?.puntos[0].segs).toEqual([1]))
  it('al reescribirla se conserva lo editado y no vuelve lo quitado', () => {
    const x = fuentes(ficha())
    let c = montar(x.ficha)
    const v = seccionesVisibles(c, x)
    c = aplicarAccionCierre(c, { que: 'seccion', clave: 'problemas', texto: '- Copian 40 pedidos al día\nSe equivocan' }, v, '')
    c = aplicarAccionCierre(c, { que: 'pedido', id: c.pedir[0].id, quitado: true }, v, '')
    c = aplicarAccionCierre(c, { que: 'resumen', texto: 'Mi resumen' }, v, '')
    expect(c.secciones.problemas?.puntos).toEqual([{ texto: 'Copian 40 pedidos al día', segs: [1] }, { texto: 'Se equivocan', segs: [] }])
    const otra = montar(x.ficha, { resumen: 'Otro resumen distinto del anterior' }, [], c)
    expect(otra.resumen).toBe('Mi resumen')
    expect(otra.secciones.problemas?.puntos).toHaveLength(2)
    expect(otra.pedir.filter((p) => !p.quitado)).toHaveLength(0)
  })
  it('el texto lleva los 17 apartados y el del cliente no enseña nada interno', () => {
    const x = fuentes(ficha('incierto'))
    const c = montar(x.ficha)
    const t = cierreEnTexto(c, x, clasificar(c, x))
    SECCIONES.forEach((s, i) => expect(t).toContain(`${i + 1}. ${s.nombre.toUpperCase()}`))
    expect(SECCIONES).toHaveLength(17)
    const cuerpo = seguimientoEnTexto(c, { nombre: 'Laura Vidal' }).cuerpo
    expect(cuerpo).toContain('Hola, Laura:')
    expect(cuerpo).toContain('1. Veinte correos reales de pedidos')
    expect(cuerpo).not.toContain('Sage 50')
  })
})
