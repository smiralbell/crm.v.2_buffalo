import { describe, expect, it } from 'vitest'
import { buildBrain, emptyFacts, normalizeFacts, ordenarPorModulo, moduloDe, verifyFacts, contarVerificacion, synthInput } from './brain-format'
import { etiquetasDe, extraerTrozo, partirTrozo, type ChatFn } from './extract'
import { PERSONAL, PERSONAL_EXTRA, elegirHerramientasMcp, filtrarElegidas } from './mcp-pick'
import { candidatosSinLeer, filtrarRutas } from './huecos'
import { cerebroParaExamen, examinarCerebro, notaDe, parsePreguntas } from './prueba'
import { madridParts, tocaRastrear } from './auto'
import { SpiderLog } from './log'
import { candidatosExtra } from './repo-reader'
import type { BrainPregunta } from './types'

const uso = { tokens_in: 10, tokens_out: 5, cost_usd: 0.001 }

describe('lectura de trozos con partido automático', () => {
  const grande = `--- org/repo/a.ts ---\n${'linea a\n'.repeat(1500)}\n\n--- org/repo/b.ts ---\n${'linea b\n'.repeat(1500)}`

  it('saca las fuentes de un trozo', () => {
    expect(etiquetasDe('--- org/repo/a.ts ---\nx\n\n--- org/repo/b.ts (parte 2) ---\ny')).toEqual(['org/repo/a.ts', 'org/repo/b.ts'])
  })

  it('parte un trozo grande por el límite entre fuentes y uno pequeño no', () => {
    const [x, y] = partirTrozo(grande)!
    expect(x).toContain('org/repo/a.ts')
    expect(y).toContain('org/repo/b.ts')
    expect(partirTrozo('--- a ---\ncorto')).toBeNull()
  })

  it('si la respuesta se corta, parte el trozo y no pierde nada', async () => {
    const chat: ChatFn = async (m) => {
      const texto = String((m[1] as { content: string }).content)
      if (texto.length > 13_000) return { text: '{"entradas":[', usage: uso, finish: 'length' }
      return { text: JSON.stringify({ entradas: [{ nombre: texto.includes("linea a") ? "Entrada A" : "Entrada B", disparador: 'cliente', canal: 'WhatsApp', detalle: 'x', fuentes: ['org/repo/a.ts'] }] }), usage: uso, finish: 'stop' }
    }
    const r = await extraerTrozo({ chunk: grande, projectName: 'P', indice: 1, total: 1, chat })
    expect(r.partidos).toBe(1)
    expect(r.perdidas).toEqual([])
    expect(r.facts?.entradas).toHaveLength(2)
  })

  it('cuenta en el registro cuándo responde la IA y cuándo llega cortada, sin esperar al final del trozo', async () => {
    const chat: ChatFn = async (m) => {
      const texto = String((m[1] as { content: string }).content)
      if (texto.length > 13_000) return { text: '{"entradas":[', usage: uso, finish: 'length' }
      return { text: JSON.stringify({ entradas: [] }), usage: uso, finish: 'stop' }
    }
    const eventos: string[] = []
    await extraerTrozo({ chunk: grande, projectName: 'P', indice: 3, total: 9, chat, onEvento: (t) => eventos.push(t) })
    expect(eventos.some((e) => /Trozo 3: la IA respondió/.test(e) && /CORTADA/.test(e))).toBe(true)
    expect(eventos.some((e) => /llegó cortada. Se parte en dos/.test(e))).toBe(true)
  })

  it('si no hay manera de leerlo, dice qué fuentes quedaron sin leer', async () => {
    const chat: ChatFn = async () => {
      throw new Error('fallo de red')
    }
    const r = await extraerTrozo({ chunk: '--- org/repo/a.ts ---\ncorto', projectName: 'P', indice: 1, total: 1, chat })
    expect(r.facts).toBeNull()
    expect(r.perdidas).toEqual(['org/repo/a.ts'])
    expect(r.motivo).toContain('fallo de red')
  })
})

describe('elección de herramientas del MCP', () => {
  const tools = [
    { name: 'ver_prompt', description: 'Prompt del agente', inputSchema: { required: ['agente'] } },
    { name: 'ver_lead', description: 'Datos de un lead' },
    { name: 'ver_usuarios', description: 'Usuarios' },
    { name: 'ver_doc', description: 'Documento', inputSchema: { required: ['id', 'version'] } },
  ]

  it('nunca deja pasar datos de personas ni herramientas con muchos argumentos', () => {
    expect(PERSONAL.test('ver_lead')).toBe(true)
    expect(PERSONAL_EXTRA.test('ver_usuarios')).toBe(true)
    expect(filtrarElegidas({ herramientas: ['ver_prompt', 'ver_lead', 'ver_usuarios', 'ver_doc', 'inventada', 'ver_prompt'] }, tools)).toEqual(['ver_prompt'])
    expect(filtrarElegidas('basura', tools)).toEqual([])
  })

  it('la IA ni ve las herramientas de datos personales', async () => {
    let visto = ''
    const chat: ChatFn = async (m) => {
      visto = String((m[1] as { content: string }).content)
      return { text: '{"herramientas":["ver_prompt","ver_lead"]}', usage: uso }
    }
    expect(await elegirHerramientasMcp('MCP', tools, { chat })).toEqual(['ver_prompt'])
    expect(visto).toContain('ver_prompt')
    expect(visto).not.toContain('ver_lead')
  })
})

describe('segunda pasada de huecos', () => {
  it('solo acepta rutas de la lista', () => {
    expect(filtrarRutas({ archivos: ['a.ts', 'b.ts', 'a.ts', 'x.ts'] }, ['a.ts', 'b.ts'])).toEqual(['a.ts', 'b.ts'])
    expect(filtrarRutas(null, ['a.ts'])).toEqual([])
  })

  it('propone lo que no se leyó, incluidos los tests', () => {
    const files = [
      { path: 'src/agent.ts', size: 100 },
      { path: 'src/agent.test.ts', size: 100 },
      { path: 'src/otro.ts', size: 100 },
    ]
    const c = candidatosSinLeer(files, new Set(['src/agent.ts']))
    expect(c).not.toContain('src/agent.ts')
    expect(c).toContain('src/agent.test.ts')
    expect(candidatosExtra(files).map((f) => f.path)).toEqual(['src/agent.test.ts'])
  })
})

describe('verificación de lo que dice el cerebro', () => {
  const hecho = (cita: string, fuente = 'org/repo/a.ts') =>
    normalizeFacts({ entradas: [{ nombre: 'E', disparador: 'cliente', canal: 'WhatsApp', detalle: 'd', fuentes: [fuente], cita }] })

  const bloques = [
    { label: 'org/repo/a.ts', text: 'El agente responde en menos de dos minutos, siempre.' },
    { label: 'org/repo/b.ts', text: 'Otro archivo con la frase secreta de la otra fuente.' },
  ]

  it('«sí» si la frase está en la fuente citada', () => {
    const r = verifyFacts(hecho('responde en menos de dos minutos'), bloques)
    expect(r.facts.entradas[0].verificado).toBe('si')
    expect(r.stats).toMatchObject({ datos: 1, verificados: 1 })
  })

  it('«no» si la frase no está en ninguna fuente', () => {
    const r = verifyFacts(hecho('esta frase se la ha inventado la IA'), bloques)
    expect(r.facts.entradas[0].verificado).toBe('no')
    expect(r.stats.sin_comprobar).toBe(1)
  })

  it('«parcial» si la frase está en otra fuente pero no en la citada', () => {
    const r = verifyFacts(hecho('la frase secreta de la otra fuente'), bloques)
    expect(r.facts.entradas[0].verificado).toBe('parcial')
    expect(contarVerificacion(buildBrain(r.facts, {}))).toMatchObject({ datos: 1, parciales: 1 })
  })
})

describe('orden de lectura por módulos', () => {
  it('saca el módulo de un archivo', () => {
    expect(moduloDe('org/repo/src/agents/whatsapp.ts')).toBe('src/agents')
    expect(moduloDe('org/repo/README.md')).toBe('.')
    expect(moduloDe('CRM · cliente')).toBe('CRM · cliente')
  })

  it('junta los archivos de la misma carpeta', () => {
    const b = ['org/repo/src/a/x.ts', 'org/repo/src/b/y.ts', 'org/repo/src/a/z.ts'].map((label) => ({ label, text: '' }))
    expect(ordenarPorModulo(b).map((x) => x.label)).toEqual(['org/repo/src/a/x.ts', 'org/repo/src/a/z.ts', 'org/repo/src/b/y.ts'])
  })

  it('la síntesis recibe lo que ya constaba antes', () => {
    const t = synthInput('P', emptyFacts(), [], { identidad: ['Negocio: Clínica Sol'], objetivos: ['Reservar citas'] })
    expect(t).toContain('Clínica Sol')
    expect(t).toContain('Reservar citas')
  })
})

describe('examen del cerebro', () => {
  const docs = ['El agente deriva a una persona cuando el cliente pide hablar con un humano o si pasan más de tres turnos sin resolver.']

  it('solo vale una pregunta si su cita está de verdad en un documento', () => {
    const buena = { pregunta: '¿Cuándo deriva a una persona?', esperada: 'Si pide un humano o pasan tres turnos', cita: 'deriva a una persona cuando el cliente pide hablar con un humano' }
    const inventada = { pregunta: '¿Cuál es el horario?', esperada: 'De 9 a 18', cita: 'abrimos de nueve a seis todos los días' }
    const corta = { pregunta: '¿Algo?', esperada: 'nada', cita: 'x' }
    expect(parsePreguntas({ preguntas: [buena, inventada, corta] }, docs)).toHaveLength(1)
    expect(parsePreguntas(null, docs)).toEqual([])
  })

  it('la nota cuenta las respuestas a medias como medio acierto', () => {
    expect(notaDe([{ resultado: 'si' }, { resultado: 'parcial' }, { resultado: 'no' }, { resultado: 'si' }])).toEqual({ nota: 63, aciertos: 2, parciales: 1, fallos: 1 })
    expect(notaDe([])).toMatchObject({ nota: 0 })
  })

  it('los datos del negocio llegan enteros al examen, aunque estén al final de un detalle largo', () => {
    const detalle = `${'Condiciones generales. '.repeat(150)}El importe mínimo para particulares es 3.000 €.`
    const brain = buildBrain(normalizeFacts({ conocimiento: [{ nombre: 'Préstamo para particulares', detalle }] }), {})
    expect(detalle.length).toBeGreaterThan(3_000)
    expect(cerebroParaExamen(brain)).toContain('3.000 €')
  })

  it('si no cabe todo, recorta antes cómo funciona por dentro que los datos', () => {
    const brain = buildBrain(
      normalizeFacts({
        flujos: Array.from({ length: 20 }, (_, i) => ({ nombre: `Flujo ${i}`, detalle: 'x'.repeat(4_000) })),
        conocimiento: [{ nombre: 'Taxi', detalle: `${'y'.repeat(5_000)} Se estudia hasta el 80 %.` }],
      }),
      {}
    )
    const texto = cerebroParaExamen(brain, 40_000)
    expect(texto.length).toBeLessThanOrEqual(40_000)
    expect(texto).toContain('hasta el 80 %')
    expect(texto).toContain('Flujo 19')
  })

  it('el cerebro se examina solo con lo que tiene guardado', async () => {
    const brain = buildBrain(emptyFacts(), { resumen: 'Atiende por WhatsApp de 9 a 18.', identidad: { negocio: 'Clínica Sol' } })
    expect(cerebroParaExamen(brain)).toContain('Atiende por WhatsApp')
    const preguntas: BrainPregunta[] = [
      { id: '1', pregunta: '¿Cuál es el horario del agente?', esperada: 'De 9 a 18', origen: 'manual', cita: null },
      { id: '2', pregunta: '¿Qué CRM usa el cliente?', esperada: 'Holded', origen: 'auto', cita: null },
    ]
    const chat: ChatFn = async (m, o) => {
      const texto = JSON.stringify(m.filter((x) => x.role === 'user'))
      if (o?.para === 'corregir esa respuesta') return { text: JSON.stringify({ resultado: texto.includes('Holded') && !texto.includes('Usan Holded') ? 'no' : 'si', motivo: 'ok' }), usage: uso }
      return { text: texto.includes('horario') ? 'De 9 a 18' : texto.includes('Usan Holded') ? 'Usan Holded' : 'No consta', usage: uso }
    }
    const r = await examinarCerebro({ brain, preguntas, anterior: 100, chat })
    expect(r).toMatchObject({ nota: 50, aciertos: 1, fallos: 1, total: 2, anterior: 100, rag: null })
    expect(r.items.find((i) => i.id === '2')?.respuesta).toBe('No consta')

    // Con la base de conocimiento del cliente, lo que no está en el cerebro se le pregunta a ella
    const rag = {
      herramienta: 'consultar_rag',
      preguntar: async (p: string) => (p.includes('CRM') ? 'Usan Holded.' : null),
      uso: () => ({ herramienta: 'consultar_rag', consultas: 2, contestadas: 1 }),
    }
    const conRag = await examinarCerebro({ brain, preguntas, anterior: 50, chat, rag })
    expect(conRag).toMatchObject({ nota: 100, rag: { consultas: 2, contestadas: 1 } })
  })
})

describe('rastreo diario', () => {
  it('lee la hora y el día de Madrid', () => {
    expect(madridParts(new Date('2026-12-09T05:30:00Z'))).toEqual({ hora: 6, dia: '2026-12-09' })
    expect(madridParts(new Date('2026-07-09T05:30:00Z'))).toEqual({ hora: 7, dia: '2026-07-09' })
  })

  it('toca rastrear a partir de la hora y solo una vez al día', () => {
    const ahora = new Date('2026-12-09T05:30:00Z') // 06:30 en Madrid
    expect(tocaRastrear(ahora, 4, null)).toBe(true)
    expect(tocaRastrear(ahora, 7, null)).toBe(false)
    expect(tocaRastrear(ahora, 4, new Date('2026-12-09T03:10:00Z'))).toBe(false)
    expect(tocaRastrear(ahora, 4, new Date('2026-12-08T23:30:00Z'))).toBe(false) // 00:30 de hoy en Madrid
    expect(tocaRastrear(ahora, 4, new Date('2026-12-08T10:00:00Z'))).toBe(true)
  })
})

describe('registro del rastreo', () => {
  it('escribe en orden y un fallo al escribir no rompe nada', async () => {
    const escritas: string[] = []
    let n = 0
    const log = new SpiderLog('p', 1, async (_p, _r, fase, nivel, texto) => {
      if (++n === 2) throw new Error('base de datos caída')
      escritas.push(`${fase}:${nivel}:${texto}`)
    })
    log.info('repo', 'uno')
    log.aviso('repo', 'dos')
    log.ok('ia', 'tres')
    await log.flush()
    expect(escritas).toEqual(['repo:info:uno', 'ia:ok:tres'])
  })

  it('el progreso repetido solo se escribe de vez en cuando', async () => {
    const escritas: string[] = []
    const log = new SpiderLog('p', 1, async (_p, _r, _f, _n, texto) => {
      escritas.push(texto)
    })
    for (let i = 0; i < 50; i++) log.progreso('repo', `leídos ${i}`)
    await log.flush()
    expect(escritas).toHaveLength(1)
  })
})
