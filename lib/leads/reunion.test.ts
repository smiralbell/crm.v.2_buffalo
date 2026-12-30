import { describe, expect, it } from 'vitest'
import { cuerpoReunion, duracion, esReunionPropia, leerReunion, metaReunion, ponerTrozo, sinInventos, type Reunion } from './reunion'

const vacia: Reunion = { titulo: 'Visita', fecha: '2026-12-20T10:00:00.000Z', presencial: true, notas: '', resumen: '', grabaciones: [] }
const trozo = (grabacion: string, n: number, texto: string, segundos = 60) => ({ grabacion, n, texto, segundos, inicio: '2026-12-20T10:00:00.000Z' })

describe('reunión del lead', () => {
  it('junta los trozos de una grabación y no repite uno reenviado', () => {
    let r = ponerTrozo(vacia, trozo('a', 1, 'Hola.'))
    r = ponerTrozo(r, trozo('a', 2, 'Seguimos.'))
    r = ponerTrozo(r, trozo('a', 2, 'Seguimos.'))
    expect(r.grabaciones).toHaveLength(1)
    expect(r.grabaciones[0]).toMatchObject({ nombre: 'Grabación 1', texto: 'Hola. Seguimos.', segundos: 120 })
  })
  it('varias grabaciones en la misma reunión salen numeradas en la transcripción', () => {
    let r = ponerTrozo(ponerTrozo(vacia, trozo('a', 1, 'Primera')), trozo('b', 1, 'Segunda'))
    expect(cuerpoReunion({ ...r, resumen: 'Resumen', notas: 'Mis notas' })).toBe('Resumen\n\nNotas del equipo:\nMis notas\n\nTranscripción:\nGrabación 1 (1 min)\nPrimera\n\nGrabación 2 (1 min)\nSegunda')
    // Quitar la primera no hace que se repita un número
    r = ponerTrozo({ ...r, grabaciones: r.grabaciones.slice(1) }, trozo('c', 1, 'Tercera'))
    expect(r.grabaciones.map((g) => g.nombre)).toEqual(['Grabación 2', 'Grabación 3'])
  })
  it('lo guardado se vuelve a leer igual', () => {
    const r = { ...ponerTrozo(vacia, trozo('a', 1, 'Hola')), notas: 'N', resumen: 'R' }
    expect(leerReunion({ title: r.titulo, body: cuerpoReunion(r), meta: metaReunion(r) })).toEqual(r)
  })
  it('entiende las reuniones guardadas antes de este cambio', () => {
    const meta = { presencial: true, fecha: vacia.fecha }
    const conAudio = leerReunion({ title: 'X', body: 'Resumen.\n\nNotas del equipo:\nMías\n\nTranscripción:\nLo dicho', meta })
    expect(conAudio).toMatchObject({ resumen: 'Resumen.', notas: 'Mías' })
    expect(conAudio.grabaciones[0].texto).toBe('Lo dicho')
    expect(leerReunion({ title: 'X', body: 'Solo notas', meta })).toMatchObject({ notas: 'Solo notas', resumen: '', grabaciones: [] })
  })
  it('las de Fireflies y las auditorías no se editan desde aquí', () => {
    expect(esReunionPropia('meeting', { presencial: true })).toBe(true)
    expect(esReunionPropia('meeting', { source: 'fireflies', meeting_recording_id: 'x' })).toBe(false)
    expect(esReunionPropia('meeting', { source: 'auditoria_cierre' })).toBe(false)
    expect(esReunionPropia('note', {})).toBe(false)
  })
  it('el silencio no se guarda como si alguien hubiera hablado', () => {
    expect(sinInventos('¡Gracias por ver el vídeo!')).toBe('')
    expect(sinInventos('Subtítulos realizados por la comunidad de Amara.org')).toBe('')
    expect(sinInventos('Gracias por ver el presupuesto con nosotros')).not.toBe('')
  })
  it('la duración se lee bien', () => expect([duracion(8), duracion(600), duracion(3600), duracion(5400)]).toEqual(['8 s', '10 min', '1 h', '1 h 30 min']))
})
