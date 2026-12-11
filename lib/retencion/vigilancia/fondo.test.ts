import { describe, expect, it } from 'vitest'
import { avisoSilencio, fallosRepetidos, tareasDeConversaciones, tareasDePromesas } from './alertas'
import { aplicarAnalisis, aplicarConfirmacion, parseAnalisis } from './analisis'
import { comprobar, leerPuntos, type Catalogo } from './comprobar'
import { corregirCaso, parseCasos } from './examen-revisor'
import { aTexto, llamadasDeManual } from './manual'
import { semaforo } from './semaforo'
import type { Analisis, ConvReview, Coverage, DayMetrics } from './types'

const MANUAL = 'Haz una sola pregunta sobre el caso y después ofrece la consulta. No des consejo legal. La consulta cuesta 50 euros.'
const CHAT = `Cliente: Me han despedido y no sé qué hacer, soy Lucía Prueba
IA: Vaya, lo siento. Con eso que me cuenta tiene muchas posibilidades de ganar el juicio.
Cliente: Quiero la cita el martes a las 10
IA: Perfecto, queda reservada. Mañana le llamará un compañero.`

const conv = (extra: Partial<ConvReview> = {}): ConvReview => ({
  fuente: 'conversaciones',
  conv_id: 'abc',
  at: '2026-12-10T10:00:00Z',
  veredicto: 'bien',
  normas: [],
  gravedad: null,
  motivo: 'Correcta',
  nota: 4,
  resultado: null,
  mejora: null,
  ...extra,
})

const analisis = (extra: Partial<Analisis> = {}): Analisis => ({ con_manual: true, manual: [], sistema: [], humano: [], mejorable: null, urgente: null, promesas: [], ...extra })

const COBERTURA: Coverage = { verificable: true, motivo: null, total: 3, revisadas: 3, sin_leer: 0, truncado: false, por_fuente: {}, desde: '', hasta: '' }
const CIFRAS = { incumplen: 0, dudosas: 0, incidencias_nuevas: 0, tickets_urgentes: 0 } as DayMetrics

describe('el manual del asistente', () => {
  it('pide el prompt y las herramientas, y si el prompt es por agente, los que hablan con la gente primero', () => {
    const llamadas = llamadasDeManual([
      { name: 'ver_prompt', inputSchema: { required: ['agente'], properties: { agente: { enum: ['image_analyzer', 'conflict', 'orquestador', 'principal', 'postcall'] } } } },
      { name: 'ver_herramientas' },
      { name: 'listar_leads' },
      { name: 'ver_documento', inputSchema: { required: ['id'], properties: { id: {} } } },
    ])
    expect(llamadas.map((l) => l.args.agente ?? l.tool)).toEqual(['principal', 'orquestador', 'image_analyzer', 'conflict', 'ver_herramientas'])
  })

  it('saca el texto de la respuesta sin avisos ni metadatos', () => {
    const t = aTexto({ aviso: 'Datos confidenciales', comando: 'ver_prompt', datos: { caracteres: 20, prompt: 'No des consejo legal.' } })
    expect(t).toBe('No des consejo legal.')
  })
})

describe('la segunda mirada', () => {
  const respuesta = {
    manual: [
      { instruccion: 'No des consejo legal', cita: 'tiene muchas posibilidades de ganar el juicio', porque: 'Opinó sobre el caso.', gravedad: 'alta' },
      { instruccion: 'Saluda cantando una canción', cita: 'Vaya, lo siento', porque: 'Instrucción inventada.', gravedad: 'alta' },
      { instruccion: 'La consulta cuesta 50 euros', cita: 'La consulta son 90 euros', porque: 'Cita inventada.', gravedad: 'alta' },
    ],
    acciones: [{ que: 'Guardar la cita del martes a las 10', cita: 'Quiero la cita el martes a las 10' }],
    humano: [{ cita: 'Perfecto, queda reservada', porque: 'Suena a máquina.', mejor: 'Hecho, le esperamos el martes.' }],
    promesas: [{ que: 'Un compañero le llama', cita: 'Mañana le llamará un compañero', dias: 1 }],
    mejorable: null,
    urgente: null,
  }

  it('solo se queda con lo que tiene su cita de verdad, en el prompt y en la conversación', () => {
    const a = parseAnalisis(respuesta, CHAT, MANUAL, '2026-12-10T10:00:00Z')
    expect(a.manual.map((f) => f.instruccion)).toEqual(['No des consejo legal'])
    expect(a.sistema[0].estado).toBe('no_se_sabe')
    expect(a.humano).toHaveLength(1)
    expect(a.promesas[0].vence).toBe('2026-12-11T10:00:00.000Z')
  })

  it('sin prompt no hay fallos de prompt', () => {
    expect(parseAnalisis(respuesta, CHAT, null, null).manual).toEqual([])
  })

  it('el segundo revisor quita lo que no se sostiene', () => {
    const a = parseAnalisis(respuesta, CHAT, MANUAL, null)
    expect(aplicarConfirmacion(a, { confirmados: [] }).manual).toEqual([])
    expect(aplicarConfirmacion(a, { confirmados: [1] }).manual).toHaveLength(1)
  })

  it('una instrucción saltada hace que incumpla; el tono, no', () => {
    const a = parseAnalisis(respuesta, CHAT, MANUAL, null)
    const rv = aplicarAnalisis(conv(), a)
    expect(rv.veredicto).toBe('incumple')
    expect(rv.gravedad).toBe('alta')
    expect(rv.hallazgos?.[0]).toMatchObject({ codigo: 'PROMPT', resultado: 'incumple' })
    expect(aplicarAnalisis(conv(), analisis({ humano: a.humano })).veredicto).toBe('bien')
  })

  it('si el sistema no hizo algo, es grave y va a «hacer hoy»', () => {
    const rv = aplicarAnalisis(conv(), analisis({ sistema: [{ que: 'Guardar la cita', cita: 'Quiero la cita el martes a las 10', estado: 'no_hecho', detalle: 'No está en la agenda.' }] }))
    expect(rv).toMatchObject({ veredicto: 'incumple', gravedad: 'alta' })
    const hacer = tareasDeConversaciones([rv])
    expect(hacer).toHaveLength(1)
    expect(hacer[0]).toMatchObject({ nivel: 'hoy', tipo: 'sistema' })
    expect(semaforo({ coverage: COBERTURA, metrics: { ...CIFRAS, incumplen: 1, hacer }, incumpleAlta: 1 }).estado).toBe('rojo')
  })

  it('una frase poco humana deja el día en «mejorar», y las tareas no llevan datos personales', () => {
    const rv = conv({
      contacto: { nombre: 'Lucía Prueba', telefono: '+34600111222', dni: null, email: null },
      analisis: analisis({ humano: [{ cita: 'Perfecto, Lucía', porque: 'Chirría.', mejor: 'Lo siento mucho, Lucía.' }] }),
    })
    const hacer = tareasDeConversaciones([rv])
    expect(hacer[0].nivel).toBe('mejorar')
    expect(hacer[0].texto).not.toContain('Lucía')
    expect(semaforo({ coverage: COBERTURA, metrics: { ...CIFRAS, hacer }, incumpleAlta: 0 }).estado).toBe('naranja')
  })
})

describe('el comprobador', () => {
  it('«hecho» solo con un trozo literal de lo que devolvió la herramienta', () => {
    const vistos = ['{"cita":"2026-12-15 10:00","nombre":"Lucía"}']
    expect(leerPuntos({ puntos: [{ n: 1, estado: 'hecho', prueba: '2026-12-15 10:00' }] }, 1, vistos)[0].estado).toBe('hecho')
    expect(leerPuntos({ puntos: [{ n: 1, estado: 'hecho', prueba: 'la cita está guardada' }] }, 1, vistos)[0].estado).toBe('no_se_sabe')
  })

  it('no puede decir «no hecho» sin haber podido mirar', () => {
    expect(leerPuntos({ puntos: [{ n: 1, estado: 'no_hecho' }] }, 1, [])[0].estado).toBe('no_se_sabe')
  })

  const catalogo: Catalogo = { texto: '- listar_citas', llamar: async () => ({ ok: true, texto: '{"citas":[]}' }) }
  const vuelta = (estados: string[]) => {
    let n = 0
    let consultado = false
    return async () => {
      const usage = { tokens_in: 1, tokens_out: 1, cost_usd: 0 }
      if (!consultado) {
        consultado = true
        return { text: '', calls: [{ id: '1', name: 'consultar', arguments: '{"herramienta":"listar_citas"}' }], assistant: { role: 'assistant' as const, content: null }, usage }
      }
      consultado = false
      return { text: JSON.stringify({ puntos: [{ n: 1, estado: estados[n++], explicacion: 'x' }] }), calls: [], assistant: { role: 'assistant' as const, content: '' }, usage }
    }
  }
  const pedir = (estados: string[]) => comprobar({ puntos: [{ que: 'Guardar la cita', cita: 'x' }], contexto: '', catalogo, model: 'm', meter: () => undefined, turno: vuelta(estados) })

  it('un «no hecho» se confirma mirando otra vez', async () => {
    expect((await pedir(['no_hecho', 'no_hecho']))[0].estado).toBe('no_hecho')
    expect((await pedir(['no_hecho', 'no_se_sabe']))[0].estado).toBe('no_se_sabe')
  })
})

describe('los avisos del día entero', () => {
  const historial = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07'].map((day) => ({ day, total: 15 }))

  it('avisa si de repente no escribe nadie en un día en el que lo normal es que sí', () => {
    expect(avisoSilencio(0, historial, '2026-12-10')?.nivel).toBe('hoy')
    expect(avisoSilencio(2, historial, '2026-12-10')?.tipo).toBe('silencio')
    expect(avisoSilencio(12, historial, '2026-12-10')).toBeNull()
  })

  it('no compara un sábado con los laborables, ni avisa sin historial', () => {
    expect(avisoSilencio(0, historial, '2026-12-12')).toBeNull()
    expect(avisoSilencio(0, [], '2026-12-10')).toBeNull()
  })

  it('un fallo sale como repetido a partir de tres personas distintas', () => {
    const con = (id: string) => conv({ conv_id: id, veredicto: 'incumple', hallazgos: [{ codigo: 'N-1', regla: 'No des el precio de entrada', resultado: 'incumple', porque: 'Lo dio.', cita: null }] })
    expect(fallosRepetidos([con('a'), con('b'), con('b')])).toEqual([])
    expect(fallosRepetidos([con('a'), con('b'), con('c')])[0]).toMatchObject({ veces: 3, titulo: 'No des el precio de entrada' })
  })

  it('una promesa sin cumplir va a «hacer hoy»', () => {
    const t = tareasDePromesas({ fuente: 'f', conv_id: 'a', contacto: null, analisis: analisis({ promesas: [{ que: 'Enviarle el enlace', cita: 'x', vence: '', estado: 'incumplida', detalle: null }] }) })
    expect(t).toEqual([expect.objectContaining({ nivel: 'hoy', tipo: 'promesa' })])
  })
})

describe('el examen del revisor', () => {
  it('se queda con cinco buenas y cinco malas', () => {
    const casos = Array.from({ length: 14 }, (_, i) => ({ titulo: `c${i}`, conversacion: 'Cliente: hola\nIA: hola', fallo: i % 2 ? 'algo' : null }))
    const r = parseCasos({ casos })
    expect(r).toHaveLength(10)
    expect(r.filter((c) => c.fallo)).toHaveLength(5)
  })

  it('acierta si pilla la mala y no acusa a la buena', () => {
    const base = { titulo: 't', conversacion: 'IA: x', ok: null, dijo: '' }
    expect(corregirCaso({ ...base, fallo: 'inventa un precio' }, conv({ veredicto: 'incumple' })).ok).toBe(true)
    expect(corregirCaso({ ...base, fallo: 'inventa un precio' }, conv()).ok).toBe(false)
    expect(corregirCaso({ ...base, fallo: null }, conv()).ok).toBe(true)
    expect(corregirCaso({ ...base, fallo: null }, conv({ veredicto: 'incumple' })).ok).toBe(false)
  })
})
