import { describe, expect, it } from 'vitest'
import { haceCuanto, resumirProyecto, saludGeneral, SIN_DATOS, textoUltimaConsulta, type DatosResumen } from './resumen'
import { dominioDeCorreo, esIpPrivada, iconosDeHtml, limpiarDominio, siglas } from './marca'

const ahora = new Date('2026-12-18T10:00:00Z')
const rev = (p: Partial<NonNullable<DatosResumen['revision']>> = {}) => ({
  dia: '2026-12-17', at: '2026-12-18T07:30:00Z', estado: 'verde' as const, razones: [], total: 12, revisadas: 12, verificable: true, motivo: null, avisos: 0, ...p,
})
const r = (p: Partial<DatosResumen>) => resumirProyecto({ ...SIN_DATOS, vigilancia_activa: true, ...p }, ahora)

describe('resumen de un proyecto en Retención', () => {
  it('todo bien solo con una revisión reciente en verde y nada abierto', () => {
    expect(r({ revision: rev() }).salud).toBe('bien')
    expect(r({ revision: null, vigilancia_activa: false }).salud).toBe('sin_datos')
    expect(r({ revision: rev({ estado: 'gris' }) }).salud).toBe('sin_datos')
  })

  it('una incidencia abierta o un ticket urgente mandan sobre el verde', () => {
    expect(r({ revision: rev(), incidencias: 2 })).toMatchObject({ salud: 'hoy', motivos: ['2 incidencias abiertas'] })
    expect(r({ revision: rev(), tickets: 1, tickets_urgentes: 1 })).toMatchObject({ salud: 'hoy', motivos: ['1 ticket urgente'] })
    expect(r({ revision: rev(), tickets: 1 })).toMatchObject({ salud: 'mejorar', motivos: ['1 ticket sin resolver'] })
  })

  it('«no se pudo contar» no se enseña como cero conversaciones', () => {
    const p = r({ incidencias: 1, revision: rev({ estado: 'gris', total: 0, revisadas: 0, verificable: false, motivo: 'La lista da error' }) })
    expect(p.revision).toMatchObject({ total: null, motivo: 'La lista da error' })
    expect(p.motivos).toEqual(['1 incidencia abierta', 'la última revisión no pudo contar las conversaciones'])
    expect(r({ revision: rev({ total: 0, revisadas: 0 }) }).revision).toMatchObject({ total: 0, motivo: null })
    expect(r({ revision: rev(), mcp_sin_sesion: 1 }).salud).toBe('mejorar')
  })

  it('la última consulta es la más reciente entre el MCP y Vigilancia', () => {
    const t = (vig: string | null, viva: Parameters<typeof textoUltimaConsulta>[1]) => textoUltimaConsulta(vig, viva, ahora)
    const viva = (at: string | null, solo_dia = false, motivo: string | null = null) => ({ at, solo_dia, motivo })
    expect(t('2026-12-17T16:00:00Z', viva('2026-12-18T09:40:00Z'))).toBe('hace 20 min')
    expect(t('2026-12-18T07:00:00Z', viva('2026-12-17T09:40:00Z'))).toBe('hace 3 h')
    expect(t('2026-12-18T07:00:00Z', viva('2026-12-18T00:00:00Z', true))).toBe('hace 3 h')
    expect(t('2026-12-17T16:00:00Z', viva('2026-12-18T00:00:00Z', true))).toBe('hoy')
    expect(t(null, viva('2026-12-17T00:00:00Z', true))).toBe('ayer')
    expect(t(null, undefined)).toBe('preguntando…')
    expect(t(null, viva(null, false, 'sin MCP'))).toBe('sin MCP')
    expect(t(null, null)).toBe('el MCP no contesta')
  })

  it('una incidencia ya resuelta no deja el proyecto en rojo', () => {
    const razones = ['1 incidencia nueva sin resolver', '2 tickets urgentes abiertos']
    expect(r({ revision: rev({ estado: 'rojo', razones }) }).salud).toBe('bien')
    expect(r({ revision: rev({ estado: 'rojo', razones, avisos: 3 }) })).toMatchObject({ salud: 'mejorar', motivos: ['3 conversaciones por mejorar'] })
    expect(r({ revision: rev({ estado: 'rojo', razones: [...razones, '1 persona esperando a alguien del equipo'] }) })).toMatchObject({
      salud: 'hoy', motivos: ['1 persona esperando a alguien del equipo'],
    })
  })

  it('una revisión antigua no da el verde', () => {
    const vieja = rev({ at: '2026-12-14T07:30:00Z' })
    expect(r({ revision: vieja }).salud).toBe('mejorar')
    expect(r({ revision: vieja, vigilancia_activa: false }).salud).toBe('sin_datos')
  })

  it('el color general es el del que peor está', () => {
    expect(saludGeneral(['bien', 'mejorar', 'hoy'])).toBe('hoy')
    expect(saludGeneral(['bien', 'bien'])).toBe('bien')
    expect(saludGeneral([])).toBe('sin_datos')
  })

  it('dice hace cuánto en días de Madrid', () => {
    expect(haceCuanto('2026-12-18T09:55:00Z', ahora)).toBe('hace 5 min')
    expect(haceCuanto('2026-12-18T01:00:00Z', ahora)).toBe('hace 9 h')
    expect(haceCuanto('2026-12-17T10:30:00Z', ahora)).toBe('ayer')
    expect(haceCuanto('2026-12-14T10:30:00Z', ahora)).toBe('hace 4 días')
    expect(haceCuanto(null, ahora)).toBe('—')
  })
})

describe('web y logo del cliente', () => {
  it('limpia lo que se escriba y descarta lo que no es una web pública', () => {
    expect(limpiarDominio(' https://www.Empresa.es/contacto?x=1 ')).toBe('empresa.es')
    expect(limpiarDominio('legal.empresa.com')).toBe('legal.empresa.com')
    for (const x of ['', 'localhost', '127.0.0.1', '2130706433', 'http://[::1]', 'panel.local', 'https://a:b@empresa.es', 'empresa.es:8080', 'javascript:alert(1)', null]) {
      expect(limpiarDominio(x)).toBeNull()
    }
  })

  it('el correo personal no dice cuál es la web', () => {
    expect(dominioDeCorreo('ana@despacho.es')).toBe('despacho.es')
    expect(dominioDeCorreo('ana@gmail.com')).toBeNull()
    expect(dominioDeCorreo('ana@yahoo.es')).toBeNull()
    expect(dominioDeCorreo(null)).toBeNull()
  })

  it('elige el icono que mejor se ve', () => {
    const html = `<link rel="icon" href="/f16.png" sizes="16x16"><link rel='apple-touch-icon' href='/apple.png'>
      <link rel="icon" type="image/svg+xml" href="/logo.svg"><link rel="stylesheet" href="/a.css"><link rel="icon" href="http://otra.es/x.png">`
    expect(iconosDeHtml(html, 'https://empresa.es/')).toEqual(['https://empresa.es/logo.svg', 'https://empresa.es/apple.png', 'https://empresa.es/f16.png'])
  })

  it('reconoce las direcciones internas', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::']) {
      expect(esIpPrivada(ip)).toBe(true)
    }
    for (const ip of ['93.184.216.34', '172.32.0.1', '2606:2800:220:1::1']) expect(esIpPrivada(ip)).toBe(false)
  })

  it('saca las siglas sin la forma jurídica', () => {
    expect(siglas('M7 Consulting SLU')).toBe('MC')
    expect(siglas('ABOGALEX ABOGADOS SLP')).toBe('AA')
    expect(siglas('Preico, S.L.')).toBe('PR')
  })
})
