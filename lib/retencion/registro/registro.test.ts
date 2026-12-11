import { beforeEach, describe, expect, it, vi } from 'vitest'
import { anotar, anotarContenido, conRegistro, ocultarPersonales, resumirArgumentos } from './contexto'
import { registroComoTexto } from './texto'

const consultas: { sql: string; valores: unknown[] }[] = []
let fallaLaBase = false
vi.mock('@/lib/db', () => ({
  query: vi.fn(async (sql: string, valores: unknown[] = []) => {
    if (fallaLaBase) throw new Error('sin base de datos')
    consultas.push({ sql, valores })
    return { rows: [], rowCount: 0 }
  }),
}))

const guardado = () => consultas.filter((c) => c.sql.startsWith('INSERT INTO retencion_registro')).map((c) => ({ nivel: c.valores[3], texto: String(c.valores[4]) }))

beforeEach(() => {
  consultas.length = 0
  fallaLaBase = false
})

describe('datos personales fuera del registro', () => {
  it('tacha teléfonos, correos y DNI', () => {
    const t = ocultarPersonales('Llama a +34 612 34 56 78 o al 612345678, escribe a ana.perez@gmail.com, DNI 12345678Z, id 34612345678')
    expect(t).not.toMatch(/612|ana\.perez|12345678Z/)
    expect(t).toContain('[teléfono]')
    expect(t).toContain('[correo]')
    expect(t).toContain('[DNI]')
  })

  it('no toca fechas, importes, costes, commits ni identificadores', () => {
    const t = '2026-12-11 · 1.250,50 € · 0,0123 $ · commit a1b2c3d · 150000 caracteres · 3f2b8c1e-9d4a-4b6f-8a2e-123456789012'
    expect(ocultarPersonales(t)).toBe(t)
  })
})

describe('recoger líneas', () => {
  it('fuera de un trabajo no hace nada', () => {
    expect(() => anotar('suelta')).not.toThrow()
  })

  it('recoge lo que pasa por debajo, también después de esperar', async () => {
    const lineas: string[] = []
    await conRegistro({ contenido: true, escribir: (_, t) => lineas.push(t) }, async () => {
      await new Promise((r) => setTimeout(r, 1))
      anotar('dentro, con 612345678')
      anotarContenido('Respuesta', 'x'.repeat(2000), 10)
    })
    expect(lineas).toEqual(['dentro, con [teléfono]', 'Respuesta: xxxxxxxxxx … (1990 caracteres más)'])
  })

  it('donde no se puede copiar contenido, ni respuestas ni argumentos con texto', async () => {
    const lineas: string[] = []
    await conRegistro({ contenido: false, escribir: (_, t) => lineas.push(t) }, async () => {
      anotarContenido('Respuesta', 'María pide un préstamo')
      anotar(resumirArgumentos({ id: 'conv_123', nombre: 'María López García' }))
    })
    expect(lineas).toEqual(['id: conv_123, nombre: (texto de 18 caracteres)'])
  })
})

describe('guardar un trabajo', () => {
  it('apunta que empieza, lo que hace y que termina, en orden', async () => {
    const { registrarTrabajo } = await import('./store')
    const r = await registrarTrabajo({ proyectoId: 'p', ambito: 'normas', ejecucion: '1', titulo: 'Filtro', contenido: true }, async () => {
      anotar('paso uno')
      anotar('ojo', 'aviso')
      return 7
    })
    expect(r).toBe(7)
    expect(guardado().map((l) => l.texto.replace(/tardado .*/, 'tardado'))).toEqual(['EMPIEZA: Filtro', 'paso uno', 'ojo', 'TERMINA · ha tardado'])
    expect(guardado()[2].nivel).toBe('aviso')
  })

  it('si el trabajo falla queda escrito y el fallo sigue su camino', async () => {
    const { registrarTrabajo } = await import('./store')
    await expect(
      registrarTrabajo({ proyectoId: 'p', ambito: 'cambios', ejecucion: '2', titulo: 'Buscar', contenido: true }, async () => {
        throw new Error('GitHub 404')
      })
    ).rejects.toThrow('GitHub 404')
    expect(guardado().at(-1)).toMatchObject({ nivel: 'error' })
    expect(guardado().at(-1)!.texto).toContain('GitHub 404')
  })

  it('si la base de datos falla, el trabajo se hace igual', async () => {
    fallaLaBase = true
    const { registrarTrabajo } = await import('./store')
    await expect(registrarTrabajo({ proyectoId: 'p', ambito: 'normas', ejecucion: '3', titulo: 'x', contenido: true }, async () => 'hecho')).resolves.toBe('hecho')
  })
})

describe('texto para copiar', () => {
  it('lleva la cabecera, el recuento de avisos y cada línea con su hora', () => {
    const t = registroComoTexto(
      ['REGISTRO', null, 'Proyecto: X'],
      [
        { at: '2026-12-11T09:00:00Z', nivel: 'info', texto: 'leo', zona: 'Repositorio' },
        { at: '2026-12-11T09:00:01Z', nivel: 'error', texto: 'falla' },
      ]
    )
    expect(t).toContain('REGISTRO\nProyecto: X\n2 líneas · 0 avisos · 1 errores')
    expect(t).toContain('10:00:00 [Repositorio] leo')
    expect(t).toContain('10:00:01 ERROR · falla')
  })
})
