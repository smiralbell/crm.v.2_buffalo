import { describe, expect, it } from 'vitest'
import { esCerrada, estaParada, sumaConceptos, herramientaEmail, stageOfName, stageRankOfName, tarjetaDelContacto, ventasCanalOf, STAGE_BY_KEY } from '@/lib/ventas/config'
import { canalDeDescripcion, esDeCavviar, invitadoExterno, tipoReunion } from '@/lib/ventas/automatico'
import { etapaPropuesta } from '@/lib/ventas/migracion'

describe('etapas', () => {
  it('reconoce columnas sin importar tildes ni mayúsculas', () => {
    expect(stageOfName('Negociacion')?.key).toBe('negociacion')
    expect(stageOfName('r1 hecha')?.key).toBe('r1_hecha')
    expect(stageRankOfName('PERDIDO')).toBe(0)
    expect(stageRankOfName('BUFFALO OTRA')).toBe(0)
  })
  it('se pudre si nadie la toca más días que el aviso de su etapa', () => {
    const c = STAGE_BY_KEY.get('contactado')!
    expect(estaParada(c, 1)).toBe(false)
    expect(estaParada(c, 9)).toBe(true)
    expect(estaParada(STAGE_BY_KEY.get('r1_agendada')!, 30)).toBe(false)
  })
})

describe('clientes que repiten', () => {
  it('Ganado y Perdido son tarjetas cerradas', () => {
    expect(esCerrada('GANADO')).toBe(true)
    expect(esCerrada('Perdido')).toBe(true)
    expect(esCerrada('NEGOCIACIÓN')).toBe(false)
  })
  it('de varias tarjetas del mismo contacto manda la abierta; si no hay, la más reciente', () => {
    const ganada = { id: 'vieja', stage: 'GANADO' }
    const ampliacion = { id: 'nueva', stage: 'PROPUESTA PRESENTADA' }
    expect(tarjetaDelContacto([ampliacion, ganada])?.id).toBe('nueva')
    expect(tarjetaDelContacto([ganada, ampliacion])?.id).toBe('nueva')
    expect(tarjetaDelContacto([{ id: 'perdida', stage: 'PERDIDO' }, ganada])?.id).toBe('perdida')
    expect(tarjetaDelContacto([])).toBeNull()
  })
})

describe('conceptos', () => {
  it('el importe y la mensualidad de la tarjeta son la suma de sus conceptos', () => {
    expect(sumaConceptos([{ setup: 2400, mensual: 150 }, { setup: 1800.5, mensual: 100 }])).toEqual({ setup: 4200.5, mensual: 250 })
    expect(sumaConceptos([])).toEqual({ setup: 0, mensual: 0 })
  })
})

describe('canales', () => {
  it('agrupa los canales del CRM', () => {
    expect(ventasCanalOf('web')).toBe('google')
    expect(ventasCanalOf('instagram')).toBe('redes')
    expect(ventasCanalOf('whatsapp')).toBe('red')
    expect(ventasCanalOf('ai_search')).toBe('ia')
  })
  it('sabe si es Cavviar o Warmbly', () => {
    expect(herramientaEmail('email Cavviar')).toBe('cavviar')
    expect(herramientaEmail('web', ['herramienta:warmbly'])).toBe('warmbly')
    expect(herramientaEmail('web')).toBeNull()
  })
})

describe('calendario', () => {
  it('tipo de reunión por título o descripción de Cal.com', () => {
    expect(tipoReunion('R1 · José Luis (Pérez Abogados)', null)).toBe('R1')
    expect(tipoReunion('R2 · Marta', null)).toBe('R2')
    expect(tipoReunion('BUFFALO AI X Mai // PROYECTO IA', 'What: R1 DISCOVERY\nInvitee: Mai')).toBe('R1')
    expect(tipoReunion('BUFFALO AI X Ana // PROYECTO IA', 'R2 Presentación de la solución')).toBe('R2')
    expect(tipoReunion('Gestoría Qualitas', null)).toBeNull()
    expect(tipoReunion('Reunión equipo R10', null)).toBeNull()
  })
  it('invitado de fuera (no el propio calendario ni dominios internos)', () => {
    const ev = {
      organizerEmail: 'equipo@buffaloia.com',
      attendees: [
        { email: 'equipo@buffaloia.com', displayName: null, self: true },
        { email: 'santi@buffaloia.com', displayName: null, self: false },
        { email: 'cliente@despacho.es', displayName: 'Cliente', self: false },
      ],
    }
    expect(invitadoExterno(ev, 'equipo@buffaloia.com')?.email).toBe('cliente@despacho.es')
  })
  it('reconoce las reuniones de Cavviar sin mirar la descripción', () => {
    const ev = {
      organizerEmail: 'enric@cavviar.com',
      attendees: [
        { email: 'enric@cavviar.com', displayName: null, self: false },
        { email: 'agenciabuffaloo@gmail.com', displayName: null, self: true },
        { email: 'sergimasoliver@buffaloia.com', displayName: null, self: false },
        { email: 'cliente@inmobiliaria.es', displayName: 'Cliente', self: false },
      ],
    }
    expect(esDeCavviar(ev)).toBe(true)
    expect(invitadoExterno(ev, 'agenciabuffaloo@gmail.com')?.email).toBe('cliente@inmobiliaria.es')
    expect(esDeCavviar({ organizerEmail: 'agenciabuffaloo@gmail.com', attendees: [] })).toBe(false)
  })
  it('reconoce las reservas de Cal.com (R1 y R2) aunque el título no lo diga', () => {
    const titulo = 'BUFFALO AI X Cliente Prueba // PROYECTO IA'
    const r1 = 'What:\nBUFFALO AI X Cliente Prueba // PROYECTO IA\n\nDescription\nElige el día y la hora que mejor te venga para reunirte con el equipo de Buffalo AI.\n\nNeed to reschedule or cancel? https://cal.com/booking/abc?changes=true'
    const r2 = 'What:\nBUFFALO AI X Cliente Prueba // PROYECTO IA\n\nDescription\nTe enseñamos la solución que hemos preparado a partir de lo que hablamos.\n\nNeed to reschedule or cancel? https://cal.com/booking/def?changes=true'
    expect(tipoReunion(titulo, r1)).toBe('R1')
    expect(tipoReunion(titulo, r2)).toBe('R2')
    expect(tipoReunion('Kreedit x Buffalo IA', null)).toBeNull()
  })
  it('lee «Canal:» de la descripción', () => {
    expect(canalDeDescripcion('Llamada\nCanal: email Cavviar\n')).toBe('email Cavviar')
    expect(canalDeDescripcion(null)).toBeNull()
  })
})

describe('traer del pipeline anterior', () => {
  it('propone la etapa nueva', () => {
    expect(etapaPropuesta('REUNIÓN').to).toBe('r1_hecha')
    expect(etapaPropuesta('PROPUESTA ENVIADA').to).toBe('propuesta')
    expect(etapaPropuesta('CONTRATO ENVIADO').to).toBe('negociacion')
    expect(etapaPropuesta('EN DESARROLLO').yaCliente).toBe(true)
    expect(etapaPropuesta('REMARKETING').to).toBe('perdido')
  })
})
