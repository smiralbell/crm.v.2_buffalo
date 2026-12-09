import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ query: vi.fn() }))

import { avisosVigentes, brainDiff, cambiosParaIA, parseAvisos, similitud, type NormaAviso } from './norma-avisos'
import type { Brain, Norma } from './types'

const base = (over: Partial<Brain> = {}): Brain =>
  ({
    resumen: '',
    identidad: { negocio: 'Clínica Sol', asistente: 'Sol', tono: 'cercano', horario: 'L-V 9 a 18', contacto: '' },
    objetivos: [],
    entradas: [],
    agentes: [],
    herramientas: [],
    flujos: [],
    modelos: [],
    integraciones: [],
    modos: [],
    conocimiento: [],
    normas_propuestas: [],
    huecos: [],
    ...over,
  }) as Brain

const herr = (nombre: string, que_hace: string) => ({ nombre, detalle: '', fuentes: ['a.ts'], que_hace, efecto_real: true, destino: 'agenda' })
const norma = (code: string, regla: string, estado: Norma['estado'] = 'activa'): Norma => ({ id: code, code, regla, area: null, canal: null, gravedad: 'media', estado, contexto: null, como_comprobar: null }) as Norma

describe('similitud', () => {
  it('textos iguales o casi iguales se parecen', () => {
    expect(similitud('Agenda citas en el calendario', 'agenda citas en el calendario.')).toBe(1)
  })
  it('textos distintos no', () => {
    expect(similitud('envía un correo al cliente', 'transfiere la llamada a recepción')).toBeLessThan(0.3)
  })
})

describe('brainDiff', () => {
  it('sin cerebro anterior no hay cambios que contar', () => {
    expect(brainDiff(null, base())).toEqual([])
  })
  it('detecta lo nuevo, lo quitado y lo cambiado', () => {
    const antes = base({ herramientas: [herr('reservar_cita', 'crea la cita en Google Calendar'), herr('enviar_precio', 'envía la tarifa por correo')] })
    const despues = base({ herramientas: [herr('reservar_cita', 'agenda la visita en Cal.com y avisa por WhatsApp'), herr('derivar_humano', 'pasa la conversación a una persona')] })
    const c = brainDiff(antes, despues)
    expect(c.find((x) => x.nombre === 'reservar_cita')?.tipo).toBe('cambiado')
    expect(c.find((x) => x.nombre === 'derivar_humano')?.tipo).toBe('nuevo')
    expect(c.find((x) => x.nombre === 'enviar_precio')?.tipo).toBe('quitado')
  })
  it('no marca como cambio un simple reescrito (mismas palabras, otras fuentes)', () => {
    const a = base({ herramientas: [{ ...herr('reservar_cita', 'crea la cita en Google Calendar'), fuentes: ['x.ts'], cita: 'uno' }] })
    const b = base({ herramientas: [{ ...herr('reservar_cita', 'Crea la cita en Google Calendar.'), fuentes: ['y.ts'], cita: 'otro' }] })
    expect(brainDiff(a, b)).toEqual([])
  })
  it('detecta cambios en la identidad (el horario)', () => {
    const c = brainDiff(base(), base({ identidad: { negocio: 'Clínica Sol', asistente: 'Sol', tono: 'cercano', horario: 'Todos los días de 8 a 22 con guardia nocturna', contacto: '' } }))
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ seccion: 'Identidad', nombre: 'horario' })
  })
  it('cambiosParaIA pone primero lo quitado y limita la lista', () => {
    const txt = cambiosParaIA([
      { seccion: 'Herramienta', tipo: 'nuevo', nombre: 'a', despues: 'x' },
      { seccion: 'Herramienta', tipo: 'quitado', nombre: 'b', antes: 'y' },
    ])
    expect(txt.indexOf('QUITADO')).toBeLessThan(txt.indexOf('NUEVO'))
  })
})

describe('parseAvisos', () => {
  const activas = [norma('N-1', 'No dar precios por WhatsApp'), norma('N-2', 'Derivar quejas a una persona')]
  it('solo deja normas activas que existen, una vez cada una', () => {
    const out = parseAvisos(
      { avisos: [
        { codigo: 'n-1', cambio: 'Ahora el agente da precios', motivo: 'Choca con la norma', sugerencia: 'retirar' },
        { codigo: 'N-1', cambio: 'otra vez', motivo: 'repetida', sugerencia: 'revisar' },
        { codigo: 'N-99', cambio: 'x', motivo: 'y' },
        { codigo: 'N-2', cambio: '', motivo: 'sin cambio' },
      ] },
      activas
    )
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ code: 'N-1', sugerencia: 'retirar' })
  })
  it('una sugerencia rara pasa a «revisar»', () => {
    expect(parseAvisos({ avisos: [{ codigo: 'N-2', cambio: 'c', motivo: 'm', sugerencia: 'quemar' }] }, activas)[0].sugerencia).toBe('revisar')
  })
  it('una respuesta rota no da avisos', () => {
    expect(parseAvisos(null, activas)).toEqual([])
    expect(parseAvisos({ avisos: 'no' }, activas)).toEqual([])
  })
})

describe('avisosVigentes', () => {
  const av = (code: string, regla: string): NormaAviso => ({ id: code, code, regla, cambio: 'c', motivo: 'm', sugerencia: 'revisar', brain_version: 2, created_at: '2026-12-01T00:00:00.000Z' })
  it('el aviso desaparece si la norma se reescribe, se retira o ya no existe', () => {
    const normas = [norma('N-1', 'Texto nuevo'), norma('N-2', 'Igual'), norma('N-3', 'Igual', 'retirada')]
    const out = avisosVigentes([av('N-1', 'Texto viejo'), av('N-2', 'Igual'), av('N-3', 'Igual'), av('N-4', 'Igual')], normas)
    expect(out.map((a) => a.code)).toEqual(['N-2'])
  })
})
