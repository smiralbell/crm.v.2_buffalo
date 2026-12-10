import { describe, expect, it } from 'vitest'
import { buscarCarpetasCambios, elegirCarpetas, fechaDe, leerCambio, partirChangelog } from './cambios-repo'

const f = (...paths: string[]) => paths.map((path) => ({ path }))

describe('buscar la carpeta de cambios', () => {
  it('encuentra «cambios/» y no cuenta su índice', () => {
    const r = elegirCarpetas(f('src/index.ts', 'cambios/README.md', 'cambios/2026-12-10-aviso-legal.md', 'cambios/2026-12-01-usted.md', 'docs/guia.md'), null)
    expect(r.map((c) => c.ruta)).toEqual(['cambios'])
    expect(r[0].cambios).toEqual(['cambios/2026-12-01-usted.md', 'cambios/2026-12-10-aviso-legal.md'])
  })

  it.each([
    ['Cambios/2026-01-01-a.md', 'Cambios'],
    ['docs/cambios/uno.md', 'docs/cambios'],
    ['registro-de-cambios/uno.md', 'registro-de-cambios'],
    ['Registro_de_Cambios/uno.md', 'Registro_de_Cambios'],
    ['historial de cambios/uno.md', 'historial de cambios'],
    ['agente/CAMBIOS/2026/uno.md', 'agente/CAMBIOS'],
    ['changes/uno.md', 'changes'],
    ['docs/changelog/uno.md', 'docs/changelog'],
    ['cambios-del-agente/uno.md', 'cambios-del-agente'],
  ])('reconoce %s', (archivo, carpeta) => {
    expect(elegirCarpetas(f('package.json', archivo), null)[0]?.ruta).toBe(carpeta)
  })

  it('prefiere «cambios/» a un CHANGELOG y a una carpeta de dependencias', () => {
    const r = buscarCarpetasCambios(f('CHANGELOG.md', 'node_modules/x/cambios/a.md', 'cambios/a.md'))
    expect(r.map((c) => c.ruta)).toEqual(['cambios', 'CHANGELOG.md'])
  })

  it('sin carpeta con ese nombre, vale una de notas con fecha (pero no los planes ni el blog)', () => {
    const r = elegirCarpetas(
      f('notas/2026-01-01-a.md', 'notas/2026-01-02-b.md', 'notas/2026-01-03-c.md', 'blog/2026-01-01-a.md', 'blog/2026-01-02-b.md', 'blog/2026-01-03-c.md'),
      null
    )
    expect(r.map((c) => c.ruta)).toEqual(['notas'])
  })

  it('lee a la vez las carpetas que se llaman igual en un proyecto con varias partes', () => {
    expect(elegirCarpetas(f('web/cambios/a.md', 'voz/cambios/b.md'), null).map((c) => c.ruta).sort()).toEqual(['voz/cambios', 'web/cambios'])
  })

  it('una carpeta puesta a mano manda, sin mirar mayúsculas', () => {
    expect(elegirCarpetas(f('cambios/a.md', 'Docs/Novedades/b.md'), 'docs/novedades/')[0]).toMatchObject({ ruta: 'Docs/Novedades', cambios: ['Docs/Novedades/b.md'] })
    expect(elegirCarpetas(f('cambios/a.md'), 'no-existe')).toEqual([])
  })

  it('no inventa nada si no hay', () => {
    expect(elegirCarpetas(f('README.md', 'src/cambios.ts'), null)).toEqual([])
  })
})

describe('fechas y contenido de cada cambio', () => {
  it('entiende las fechas habituales', () => {
    expect(fechaDe('2026-12-10-aviso')).toBe('2026-12-10')
    expect(fechaDe('20261210_aviso')).toBe('2026-12-10')
    expect(fechaDe('10/12/2026')).toBe('2026-12-10')
    expect(fechaDe('Fecha: 10 de diciembre de 2026')).toBe('2026-12-10')
    expect(fechaDe('10 dic 2026')).toBe('2026-12-10')
    expect(fechaDe('2026-13-40')).toBeNull()
    expect(fechaDe('sin fecha')).toBeNull()
  })

  it('saca el título del encabezado y la fecha del nombre', () => {
    const c = leerCambio('cambios/2026-12-10-aviso-legal.md', '# Aviso legal en el primer mensaje\n\n## Qué se cambió\nAhora avisa.')
    expect(c).toMatchObject({ ref: 'cambios/2026-12-10-aviso-legal.md', titulo: 'Aviso legal en el primer mensaje', fecha: '2026-12-10' })
  })

  it('si el primer encabezado es un apartado, el título sale del nombre', () => {
    expect(leerCambio('cambios/2026-12-10-hablar-de-usted.md', '## Qué se cambió\nEl trato.').titulo).toBe('Hablar de usted')
  })

  it('parte un CHANGELOG en un cambio por apartado', () => {
    const r = partirChangelog('CHANGELOG.md', '# Cambios\n\n## 2026-12-10 Trato de usted\n- Ya no tutea.\n\n## 2026-11-01 Horario\n- Atiende hasta las 20 h.\n\n## Vacío\n')
    expect(r.map((c) => [c.titulo, c.fecha])).toEqual([
      ['2026-12-10 Trato de usted', '2026-12-10'],
      ['2026-11-01 Horario', '2026-11-01'],
    ])
    expect(new Set(r.map((c) => c.ref)).size).toBe(2)
  })
})
