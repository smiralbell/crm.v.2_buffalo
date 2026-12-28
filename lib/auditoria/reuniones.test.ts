import { describe, expect, it } from 'vitest'
import { cuandoEs, enlaceDeVideo, juntarCandidatas, modalidadDe, tocaAvisar, type Candidata } from './reuniones'
import { limpiarPreauditoria, mensajeAviso, preauditoriaEnTexto } from './preauditoria-texto'
import { htmlATexto, paginasUtiles, tecnologiasDeHtml, websEnTexto } from './web'
import type { Preauditoria, Reunion } from './types'

const cand = (x: Partial<Candidata>): Candidata => ({
  fuente: 'google',
  ref: 'g:1',
  lead_id: 7,
  titulo: 'Reunión',
  inicio: new Date('2026-03-10T09:00:00Z'),
  fin: null,
  enlace: null,
  lugar: null,
  ...x,
})

describe('modalidadDe', () => {
  it('una dirección física manda sobre el enlace de Meet que Google pone solo', () => {
    expect(modalidadDe({ enlace: 'https://meet.google.com/abc', lugar: 'Carrer de Balmes 12, Barcelona' })).toBe('presencial')
  })
  it('videollamada por enlace o por el sitio', () => {
    expect(modalidadDe({ enlace: 'https://meet.google.com/abc' })).toBe('videollamada')
    expect(modalidadDe({ lugar: 'integrations:daily' })).toBe('videollamada')
    expect(modalidadDe({ lugar: 'https://zoom.us/j/1' })).toBe('videollamada')
  })
  it('el título puede decir que es en persona, y sin datos no se inventa', () => {
    expect(modalidadDe({ titulo: 'Visita a la nave', enlace: 'https://meet.google.com/x' })).toBe('presencial')
    expect(modalidadDe({})).toBe('sin_definir')
  })
  it('saca el enlace del texto', () => {
    expect(enlaceDeVideo(null, 'Entra en <a href="https://us02web.zoom.us/j/99?pwd=a">aquí</a>')).toBe('https://us02web.zoom.us/j/99?pwd=a')
  })
})

describe('juntarCandidatas', () => {
  it('Google, Cal.com y cold calling de la misma reunión son una', () => {
    const r = juntarCandidatas([
      cand({ fuente: 'coldcall', ref: 'cc:3', inicio: new Date('2026-03-10T09:15:00Z') }),
      cand({ fuente: 'cal', ref: 'cal:x', enlace: 'https://app.cal.com/video/x' }),
      cand({}),
    ])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ origen: 'google', refs: ['g:1', 'cal:x', 'cc:3'], modalidad: 'videollamada' })
  })
  it('otro lead u otra hora son otra reunión', () => {
    expect(juntarCandidatas([cand({}), cand({ ref: 'g:2', lead_id: 8 }), cand({ ref: 'g:3', inicio: new Date('2026-03-10T12:00:00Z') })])).toHaveLength(3)
  })
})

describe('tocaAvisar', () => {
  const inicio = new Date('2026-03-10T10:00:00Z')
  const a = (min: number) => new Date(inicio.getTime() - min * 60_000)
  it('30 minutos antes, no antes', () => {
    expect(tocaAvisar({ inicio, lista: true, ahora: a(31) })).toBe(false)
    expect(tocaAvisar({ inicio, lista: true, ahora: a(30) })).toBe(true)
  })
  it('espera a que esté lista, pero no más allá de 10 minutos antes', () => {
    expect(tocaAvisar({ inicio, lista: false, ahora: a(20) })).toBe(false)
    expect(tocaAvisar({ inicio, lista: false, ahora: a(10) })).toBe(true)
    expect(tocaAvisar({ inicio, lista: true, ahora: a(0) })).toBe(false)
  })
  it('dice el día en hora de Madrid', () => {
    expect(cuandoEs(new Date('2026-03-10T23:30:00Z'), new Date('2026-03-10T12:00:00Z'))).toBe('mañana a las 00:30')
  })
})

const pre = (x: Partial<Preauditoria> = {}): Preauditoria => ({
  parrafos: ['Uno.', 'Dos.', 'Tres.', 'Cuatro.', 'Cinco.', 'Seis.'],
  areas: [],
  web: null,
  linkedin: null,
  fuentes: [],
  por_preguntar: [],
  con_internet: true,
  ...x,
})

describe('preauditoría', () => {
  it('nunca pasa de 4 párrafos, sin perder texto', () => {
    const p = limpiarPreauditoria(pre())
    expect(p.parrafos).toEqual(['Uno.', 'Dos.', 'Tres.', 'Cuatro. Cinco. Seis.'])
    expect(limpiarPreauditoria(pre({ parrafos: ['A\n\nB\n\nC\n\nD\n\nE'] })).parrafos).toHaveLength(4)
  })
  it('quita enlaces falsos y fuentes repetidas', () => {
    const p = limpiarPreauditoria(
      pre({ web: 'javascript:alert(1)', fuentes: [{ titulo: '', url: 'https://acme.es/' }, { titulo: 'x', url: 'nada' }] }),
      [{ titulo: 'Acme', url: 'https://acme.es/' }]
    )
    expect(p.web).toBeNull()
    expect(p.fuentes).toEqual([{ titulo: 'acme.es', url: 'https://acme.es/' }])
  })
  it('el WhatsApp lleva con quién, cuándo, dónde, el contexto y el enlace', () => {
    const r = {
      nombre: 'Marta Soler',
      empresa: 'Forn Soler',
      inicio: '2026-03-10T10:00:00.000Z',
      modalidad: 'presencial',
      lugar: 'Vic',
      enlace: null,
      preauditoria: limpiarPreauditoria(pre()),
      preauditoria_estado: 'lista',
    } as Reunion
    const m = mensajeAviso(r, 'https://crm/x', new Date('2026-03-10T09:30:00Z'))
    expect(m.texto).toContain('Marta Soler (Forn Soler), hoy a las 11:00')
    expect(m.texto).toContain('Presencial: Vic')
    expect(m.texto).toContain('Cuatro. Cinco. Seis.')
    expect(m.texto.endsWith('https://crm/x')).toBe(true)
    expect(mensajeAviso({ ...r, preauditoria: null, preauditoria_estado: 'investigando' }, 'u').texto).toContain('se está preparando')
  })
  it('en el historial van también las dudas', () => {
    expect(preauditoriaEnTexto(limpiarPreauditoria(pre({ por_preguntar: ['¿Qué ERP usan?'] })))).toContain('- ¿Qué ERP usan?')
  })
})

describe('web del cliente', () => {
  it('reconoce su web y descarta las redes y las nuestras', () => {
    expect(websEnTexto('Mira https://www.fornsoler.cat/botiga, www.instagram.com/forn y https://meet.google.com/a')).toEqual(['fornsoler.cat'])
  })
  it('pasa el html a texto sin scripts', () => {
    expect(htmlATexto('<script>x()</script><h1>Pa &amp; pastes</h1><p>Vic&nbsp;centre</p>')).toBe('Pa & pastes\nVic centre')
  })
  it('elige las páginas útiles del mismo dominio', () => {
    const html = '<a href="/contacte">c</a><a href="/serveis/">s</a><a href="https://otra.com/servicios">o</a><a href="/foto.jpg">f</a><a href="/privado">p</a>'
    expect(paginasUtiles(html, 'https://www.fornsoler.cat/').sort()).toEqual(['https://www.fornsoler.cat/contacte', 'https://www.fornsoler.cat/serveis/'])
  })
  it('detecta los programas de la web', () => {
    expect(tecnologiasDeHtml('<link href="/wp-content/plugins/woocommerce/a.css">')).toEqual(['WordPress', 'WooCommerce'])
  })
})
