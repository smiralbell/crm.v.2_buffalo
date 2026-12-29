import { describe, expect, it } from 'vitest'
import { conversacionEnTexto } from './contexto'
import { conViabilidadActual, evaluacionEnTexto, EvaluacionSchema, limpiarEvaluacion, riesgo } from './evaluaciones'
import { aplicarAccion, fichaVacia, type Ficha, type Viabilidad } from './ficha'
import type { Segmento } from './segmentos'

const conSage = (v: Viabilidad | null): Ficha => {
  const f = aplicarAccion(fichaVacia(), { que: 'integracion_crear', programa: 'Sage 50', operacion: 'Crear pedidos en borrador', segs: [] })
  return { ...f, integraciones: f.integraciones.map((i) => ({ ...i, viabilidad: v })) }
}
const alt = (nombre: string, o = {}) => ({ nombre, como_funciona: 'Paso a paso', complejidad: 'Bajo', fiabilidad: 'alta', mantenimiento: 'bajo', ...o })
const resp = (o = {}) =>
  EvaluacionSchema.parse({
    problema: 'Pasan pedidos a mano',
    alternativas: [alt('Conectar con Sage', { depende_de: [{ programa: 'sage-50', operacion: 'Crear pedidos en borrador' }] }), alt('Importar un fichero')],
    recomendada: 'Importar un fichero',
    por_que: 'No depende de la API',
    ...o,
  })

describe('evaluar viabilidad', () => {
  it('la viabilidad de cada conexión sale de lo investigado y avisa si está bloqueada', () => {
    const e = limpiarEvaluacion(resp(), conSage('bloqueado'), [])
    expect(e.alternativas[0].depende_de[0].viabilidad).toBe('bloqueado')
    expect(riesgo(e.alternativas[0])).toMatchObject({ grave: true })
    expect(riesgo(e.alternativas[1])).toBeNull()
    // Si después se investiga y sale bien, cambia sola
    expect(riesgo(conViabilidadActual(e, conSage('documentado')).alternativas[0])).toBeNull()
    expect(riesgo(limpiarEvaluacion(resp(), conSage(null), []).alternativas[0])).toMatchObject({ grave: false })
  })

  it('solo cita proyectos que existen y la recomendada es siempre una de las alternativas', () => {
    const e = limpiarEvaluacion(resp({ recomendada: 'Otra cosa', similares: [{ proyecto_id: 'p1', aprovecha: 'la lectura' }, { proyecto_id: 'inventado', aprovecha: 'x' }] }), conSage(null), [{ id: 'p1', nombre: 'Panadería' }])
    expect(e.similares).toEqual([{ proyecto_id: 'p1', proyecto: 'Panadería', aprovecha: 'la lectura' }])
    expect(e.recomendada).toBe('Conectar con Sage')
  })

  it('sin alternativas no vale, y una mal formada no estropea las demás', () => {
    expect(EvaluacionSchema.safeParse({ alternativas: [] }).success).toBe(false)
    expect(resp({ alternativas: [{ nombre: 'Sin explicar' }, alt('Buena')] }).alternativas).toHaveLength(1)
  })

  it('en texto se ve cuál se eligió', () => {
    expect(evaluacionEnTexto(limpiarEvaluacion(resp(), conSage(null), []), 'Conectar con Sage')).toContain('Conectar con Sage (elegida)')
  })

  it('una conversación larga conserva el trozo que importa y el final', () => {
    const segs = Array.from({ length: 200 }, (_, i) => ({ id: i, hablante: 'Persona 1', texto: `frase ${i} ${'x'.repeat(40)}`, en: '' }) as Segmento)
    const t = conversacionEnTexto(segs, fichaVacia(), 3000, [20])
    expect(t.length).toBeLessThan(3200)
    expect(t).toContain('frase 20 ')
    expect(t).toContain('frase 199 ')
    expect(t).not.toContain('frase 100 ')
    expect(t).toContain('[…]')
  })
})
