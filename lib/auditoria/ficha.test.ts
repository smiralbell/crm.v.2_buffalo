import { describe, expect, it } from 'vitest'
import { AccionSchema, aplicarAccion, aplicarParche, fichaVacia, leerFicha, ParcheSchema, parecidos, preguntasVisibles, prioridad, recolocar, viabilidad, type Accion, type Ficha } from './ficha'
import { tocaAnalizar } from './analizar'
import { cobertura, requisitosPara } from './requisitos'

const validos = new Set([1, 2, 3, 4, 5])
const parche = (f: Ficha, x: object) => aplicarParche(f, ParcheSchema.parse(x), validos)
const hacer = (f: Ficha, a: Accion, ahora?: Date) => aplicarAccion(f, AccionSchema.parse(a), ahora)

describe('datos de la ficha', () => {
  it('un dato sin fragmento real no entra; «falta» sí', () => {
    const f = parche(fichaVacia(), {
      datos_nuevos: [
        { tipo: 'volumen', texto: '40 pedidos al día', quien: 'Persona 1', segs: [2, 99] },
        { tipo: 'problema', texto: 'Inventado', segs: [99] },
        { tipo: 'falta', texto: 'Versión del programa', segs: [] },
      ],
    })
    expect(f.datos.map((d) => [d.id, d.texto, d.segs])).toEqual([
      ['d1', '40 pedidos al día', [2]],
      ['d2', 'Versión del programa', []],
    ])
  })
  it('lo repetido se refuerza; una cifra distinta es otro dato', () => {
    let f = parche(fichaVacia(), { datos_nuevos: [{ tipo: 'volumen', texto: 'Reciben 40 pedidos al día', segs: [1] }] })
    f = parche(f, { datos_nuevos: [{ tipo: 'volumen', texto: 'Al día reciben 40 pedidos', segs: [2] }, { tipo: 'volumen', texto: 'Reciben 60 pedidos al día', segs: [3] }] })
    expect(f.datos.map((d) => d.segs)).toEqual([[1, 2], [3]])
  })
  it('lo corregido a mano no se pisa y lo quitado no vuelve', () => {
    let f = parche(fichaVacia(), { datos_nuevos: [{ tipo: 'herramienta', texto: 'Holded para facturar', segs: [1] }, { tipo: 'problema', texto: 'Se pierden pedidos por correo', segs: [2] }] })
    f = hacer(f, { que: 'dato_editar', id: 'd1', texto: 'Holded solo para facturar' })
    f = hacer(f, { que: 'dato_quitar', id: 'd2' })
    f = parche(f, { datos_cambiados: [{ id: 'd1', texto: 'Sage', segs: [3] }], datos_quitados: ['d1'], datos_nuevos: [{ tipo: 'problema', texto: 'Se pierden pedidos del correo', segs: [3] }] })
    expect(f.datos.map((d) => [d.texto, d.quitado])).toEqual([['Holded solo para facturar', false], ['Se pierden pedidos por correo', true]])
    expect(hacer(f, { que: 'dato_recuperar', id: 'd2' }).datos[1].quitado).toBe(false)
  })
  it('compara frases por lo que dicen', () => {
    expect(parecidos('¿Con qué programa facturáis?', '¿Qué programa facturáis con?')).toBe(true)
    expect(parecidos('¿Con qué programa facturáis?', '¿Cuántos pedidos entran al día?')).toBe(false)
  })
})

describe('preguntas', () => {
  const con = () =>
    parche(fichaVacia(), {
      preguntas_nuevas: [
        { texto: '¿Cuántos pedidos entran al día?', clase: 'contexto', requisito: 'cantidad' },
        { texto: '¿Quién revisa cada pedido antes de grabarlo?', clase: 'contexto', requisito: 'revision' },
        { texto: '¿Qué pasa con un cliente nuevo?', clase: 'contexto' },
        { texto: '¿El programa es de escritorio o en la nube?', motivo: 'Sin API no se puede', clase: 'bloqueo', requisito: 'modalidad' },
        { texto: 'Antes hablabais de 20 pedidos y ahora de 40, ¿cuál es?', clase: 'contradiccion' },
      ],
    })
  it('salen 3 como mucho: bloqueos, contradicciones y luego el resto', () => {
    const v = preguntasVisibles(con())
    expect(v.map((p) => [p.clase, prioridad(p)])).toEqual([['bloqueo', 'alta'], ['contradiccion', 'alta'], ['contexto', 'media']])
  })
  it('desaparecen al responderse, también si se confirma el requisito que preguntaban', () => {
    let f = con()
    f = parche(f, { preguntas_respondidas: [{ id: 'p4', respuesta: 'De escritorio', segs: [1] }], requisitos: [{ id: 'cantidad', estado: 'confirmado', segs: [2] }] })
    expect(f.preguntas.find((p) => p.id === 'p4')).toMatchObject({ estado: 'respondida', respuesta: 'De escritorio', segs: [1] })
    expect(f.preguntas.find((p) => p.id === 'p1')?.estado).toBe('respondida')
    expect(preguntasVisibles(f).map((p) => p.id)).toEqual(['p5', 'p2', 'p3'])
  })
  it('la descartada no vuelve ni con otras palabras; la pospuesta vuelve a su hora', () => {
    const t = new Date('2026-01-01T10:00:00Z')
    let f = hacer(con(), { que: 'pregunta_descartar', id: 'p4' })
    f = parche(f, { preguntas_nuevas: [{ texto: '¿El programa está en la nube o es de escritorio?', clase: 'bloqueo' }] })
    expect(f.preguntas.length).toBe(5)
    f = hacer(f, { que: 'pregunta_posponer', id: 'p5' }, t)
    expect(preguntasVisibles(f, t).map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(preguntasVisibles(f, new Date('2026-01-01T10:11:00Z'))[0].id).toBe('p5')
  })
  it('no se acumulan sin fin', () => {
    const nombres = 'almacén taller ruta horno caja tienda web stock nómina flota taxi hotel bar piso sala'.split(' ')
    const f = parche(fichaVacia(), { preguntas_nuevas: nombres.map((n) => ({ texto: `¿Cómo lleváis ${n}?`, clase: 'contexto' })) })
    expect(f.preguntas.filter((p) => p.estado === 'abierta').length).toBe(12)
  })
})

describe('cobertura y viabilidad', () => {
  it('16 de 20 es el 80 %, y lo que no se aplica no cuenta', () => {
    const base = requisitosPara([], []).slice(0, 21)
    const c = cobertura(base.map((r, i) => ({ ...r, estado: i < 16 ? 'confirmado' : i === 20 ? 'no_aplica' : i === 19 ? 'parcial' : 'falta' })))
    expect([c.confirmados, c.aplicables, c.porcentaje]).toEqual([16, 20, 80])
  })
  it('cambia con el tipo de proyecto sin perder lo ya sabido', () => {
    let f = hacer(fichaVacia(), { que: 'tipos', tipos: ['documentos'] })
    const con = cobertura(f.requisitos).aplicables
    f = hacer(f, { que: 'requisito', id: 'campos', estado: 'confirmado' })
    f = hacer(f, { que: 'tipos', tipos: [] })
    expect(cobertura(f.requisitos)).toMatchObject({ confirmados: 0, aplicables: con - 4 })
    f = hacer(leerFicha(JSON.parse(JSON.stringify(f))), { que: 'tipos', tipos: ['documentos'] })
    expect(cobertura(f.requisitos)).toMatchObject({ confirmados: 1, aplicables: con })
    // Elegido a mano: la IA no lo cambia
    expect(parche(f, { tipos: ['voz', 'inventado'] }).tipos).toEqual(['documentos'])
    expect(parche(fichaVacia(), { tipos: ['voz', 'inventado'] }).tipos).toEqual(['voz'])
  })
  it('confirmar exige decir dónde se ha dicho, y lo puesto a mano manda', () => {
    let f = parche(fichaVacia(), { requisitos: [{ id: 'cantidad', estado: 'confirmado', segs: [] }] })
    expect(cobertura(f.requisitos).confirmados).toBe(0)
    f = hacer(f, { que: 'requisito', id: 'picos', estado: 'no_aplica' })
    f = parche(f, { requisitos: [{ id: 'picos', estado: 'confirmado', segs: [1] }, { id: 'cantidad', estado: 'confirmado', segs: [1] }] })
    expect(f.requisitos.find((r) => r.id === 'picos')?.estado).toBe('no_aplica')
    expect(cobertura(f.requisitos).confirmados).toBe(1)
  })
  it('la viabilidad va aparte', () => {
    const f = parche(fichaVacia(), { integraciones: [{ programa: 'Holded', operacion: 'Crear pedidos en borrador', segs: [1] }, { programa: 'holded', operacion: 'Crear pedidos borrador', segs: [2] }, { programa: 'Sage 50', operacion: 'Leer clientes', segs: [3] }] })
    expect(f.integraciones.map((i) => i.segs)).toEqual([[1, 2], [3]])
    expect(viabilidad(f)).toEqual({ total: 2, resueltas: 0, porcentaje: 0, peor: null, sin_investigar: 2 })
    f.integraciones[0].viabilidad = 'documentado'
    f.integraciones[1].viabilidad = 'bloqueado'
    expect(viabilidad(f)).toMatchObject({ porcentaje: 50, peor: 'bloqueado' })
  })
})

it('una respuesta rara de la IA no rompe nada', () => {
  const p = ParcheSchema.parse({ datos_nuevos: 'nada', tipos: null, preguntas_nuevas: [{ texto: 'Hola', clase: 'urgente' }], requisitos: [{ id: 1 }, { id: 'picos', estado: 'parcial' }] })
  expect(p.datos_nuevos).toEqual([])
  expect(p.requisitos.map((r) => r.id)).toEqual(['picos'])
  expect(p.preguntas_nuevas[0].clase).toBe('contexto')
})

it('el nombre puesto a mano se conserva', () => {
  let f = parche(fichaVacia(), { personas: [{ hablante: 'Persona 1', nombre: 'Marta', papel: 'cliente' }] })
  f = hacer(f, { que: 'persona', hablante: 'Persona 1', nombre: 'Marta Soler', papel: 'cliente' })
  expect(parche(f, { personas: [{ hablante: 'Persona 1', nombre: 'María' }] }).personas).toMatchObject([{ nombre: 'Marta Soler' }])
})

it('con la transcripción definitiva, los datos señalan al fragmento nuevo', () => {
  const f = parche(fichaVacia(), { datos_nuevos: [{ tipo: 'regla', texto: 'Pedido mínimo', segs: [1, 2] }] })
  expect(recolocar(f, new Map([[1, 50], [2, 50]])).datos[0].segs).toEqual([50])
})

it('no analiza con cada frase ni deja nada sin leer', () => {
  const x = { letras: 0, segundos: 100, terminada: false, con_error: false }
  expect(tocaAnalizar(x)).toBe(false)
  expect(tocaAnalizar({ ...x, letras: 300, segundos: 5 })).toBe(false)
  expect(tocaAnalizar({ ...x, letras: 300, segundos: 16 })).toBe(true)
  expect(tocaAnalizar({ ...x, letras: 20 })).toBe(false)
  expect(tocaAnalizar({ ...x, letras: 20, terminada: true })).toBe(true)
  expect(tocaAnalizar({ ...x, letras: 300, segundos: 16, con_error: true })).toBe(false)
})
