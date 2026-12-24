import { beforeEach, describe, expect, it, vi } from 'vitest'

const executeTool = vi.hoisted(() => vi.fn())
const audit = vi.hoisted(() => vi.fn())
const pendientes = vi.hoisted(() => new Map<string, Record<string, unknown>>())

vi.mock('@/lib/telegram-agent/tools', async (original) => ({ ...(await original<object>()), executeTool }))
vi.mock('@/lib/telegram-agent/store', async (original) => ({
  ...(await original<object>()),
  audit,
  createPending: vi.fn(async (p: Record<string, unknown>) => {
    const fila = { id: `p${pendientes.size + 1}`, chat_id: p.chatId, status: 'pending', ...p }
    pendientes.set(fila.id, fila)
    return fila
  }),
  getPending: vi.fn(async (id: string) => pendientes.get(id) || null),
}))
vi.mock('./store', async (original) => ({
  ...(await original<object>()),
  tablasConSecretos: async () => new Map([['proyectos', ['id', 'nombre']], ['crm_users', ['id', 'name']]]),
}))

import { confirmarBorradoFilas } from './aprobaciones'
import { guia, instrucciones, TEMAS } from './guia'
import { herramientasCrm } from './herramientas'
import { resolverRuta, rutasApi } from './rutas'
import { consultaSinSecretos, motivoArgsProhibidos, motivoCopiaSecretos, motivoSqlProhibido, sinComentarios, soloOrdenes, taparSecretos } from './seguridad'
import { pareceBorrado, usarHerramienta, type ContextoCrm } from './servidor'
import { chatDeMcp } from './store'

const tablas = new Map([['proyectos', ['id', 'nombre']], ['crm_users', ['id', 'name']]])

const ctx: ContextoCrm = {
  user: { id: 3, name: 'Ana', email: 'ana@ejemplo.test', role: 'admin' },
  puerto: 1,
  clientes: {
    listar: async () => [
      {
        id: 1, proyecto_id: 'x', cliente: 'PREICO', conector: 'preico', estado: 'conectado', detalle: null, disabled_tools: [],
        tools: [{ name: 'listar_leads', description: 'Leads', inputSchema: { type: 'object', properties: { pagina: { type: 'number' } } } }],
      } as never,
    ],
    llamar: vi.fn(async () => ({ ok: true, resultado: { total: 4 }, esError: false }) as never),
  },
}

beforeEach(() => {
  executeTool.mockReset().mockResolvedValue({ ok: true })
  audit.mockReset()
  pendientes.clear()
})

describe('SQL permitido y prohibido', () => {
  it('deja lo normal', () => {
    for (const sql of [
      'SELECT id, nombre FROM leads WHERE estado = $1 ORDER BY id;',
      "SELECT * FROM leads WHERE notas ILIKE '%do; copy password%'",
      'INSERT INTO tasks (title) VALUES ($1) ON CONFLICT DO NOTHING',
      'WITH a AS (SELECT 1) SELECT * FROM a -- fin',
    ]) expect(motivoSqlProhibido(sql, 'escribir'), sql).toBeNull()
    expect(motivoSqlProhibido('SELECT 1 /* nota */ FROM leads -- fin', 'leer')).toBeNull()
  })

  it('no se deja esconder nada en comentarios, textos ni nombres', () => {
    for (const sql of [
      "SELECT '--', password_hash FROM crm_users",
      `SELECT 1 AS "a'b", password_hash FROM crm_users WHERE '' = ''`,
      "SELECT '/*', admin_password, '*/' FROM crm_users",
      "SELECT E'\\'', password_hash, ''",
      'SELECT 1 /* /* */ */ ; DROP TABLE leads',
      "SELECT 1; SELECT 2",
      'SELECT $a1$x$a1$',
      `SELECT U&"p\\0061ssword_hash" FROM crm_users`,
      "SELECT pg_read_file('/etc/passwd')",
      "SELECT query_to_xml('select 1', true, true, '')",
      'SELECT most_common_vals FROM pg_stats',
      "COPY leads TO PROGRAM 'x'",
      'DO LANGUAGE plpgsql',
      'CREATE OR REPLACE FUNCTION f() RETURNS int',
      'SET ROLE postgres',
      "SELECT '/*', '*/ x FROM leads'",
      'SELECT 1 AS "--", 2',
    ]) expect(motivoSqlProhibido(sql, 'leer'), sql).not.toBeNull()
  })

  it('un texto entre comillas no cuenta como orden', () => {
    expect(soloOrdenes("SELECT 'it''s; x' AS a").trim()).toBe("SELECT '' AS a")
  })

  it('ejecuta justo lo que ha comprobado: sin comentarios y con los textos intactos', () => {
    expect(sinComentarios(`SELECT 'it''s', "a'b", E'\\'x' /* c */ FROM leads -- fin`)).toBe(`SELECT 'it''s', "a'b", E'\\'x'   FROM leads`)
    expect(sinComentarios('SELECT id /* /* */ , password_hash -- */ FROM leads')).toBe('SELECT id   FROM leads')
    expect(sinComentarios("SELECT '' || 'a'")).toBe("SELECT '' || 'a'")
  })

  it('no cambia usuarios, accesos ni su propio registro', () => {
    expect(motivoSqlProhibido("UPDATE crm_users SET role = 'admin'", 'escribir')).toContain('Usuarios')
    expect(motivoSqlProhibido('INSERT INTO "telegram_agent_pending" DEFAULT VALUES', 'escribir')).not.toBeNull()
    expect(motivoArgsProhibidos('db_actualizar', { tabla: 'CRM_USERS', datos: { name: 'x' } })).not.toBeNull()
    expect(motivoArgsProhibidos('db_actualizar', { tabla: 'proyectos', datos: { webhook_secret: 'x' } })).not.toBeNull()
    expect(motivoArgsProhibidos('solicitar_borrado', { tabla: 'leads', where_sql: 'id = 1; DROP TABLE leads' })).not.toBeNull()
    expect(motivoArgsProhibidos('db_actualizar', { tabla: 'leads', id: 1, datos: { estado: 'caliente' } })).toBeNull()
  })

  it('lee las tablas con claves sin esas columnas', () => {
    const sql = consultaSinSecretos('SELECT * FROM proyectos;', tablas)
    expect(sql).toContain('"proyectos" AS (SELECT "id", "nombre" FROM public."proyectos")')
    expect(sql).not.toContain('crm_users')
    expect(consultaSinSecretos('SELECT * FROM leads', tablas)).toBe('SELECT * FROM leads')
    expect(() => consultaSinSecretos('SELECT * FROM public.proyectos', tablas)).toThrow()
    expect(() => consultaSinSecretos('SELECT * FROM "public" . proyectos', tablas)).toThrow()
  })

  it('al escribir no se pueden copiar las claves a otra tabla', () => {
    expect(motivoCopiaSecretos("UPDATE proyectos SET nombre = 'x' WHERE id = 1", tablas)).toBeNull()
    expect(motivoCopiaSecretos('ALTER TABLE proyectos ADD COLUMN nota TEXT', tablas)).toBeNull()
    expect(motivoCopiaSecretos('CREATE TABLE copia AS SELECT * FROM proyectos', tablas)).not.toBeNull()
    expect(motivoCopiaSecretos('CREATE TABLE copia AS TABLE proyectos', tablas)).not.toBeNull()
    expect(motivoCopiaSecretos('UPDATE proyectos SET nombre = proyectos::text', tablas)).not.toBeNull()
    expect(motivoCopiaSecretos('UPDATE proyectos p SET nombre = p::text', tablas)).not.toBeNull()
    expect(motivoCopiaSecretos('UPDATE proyectos SET nombre = nombre RETURNING *', tablas)).not.toBeNull()
  })

  it('tapa las claves en cualquier respuesta', () => {
    expect(taparSecretos({ a: [{ password_hash: 'x', nombre: 'n', tokens_input_total: 5, webhookSecret: 's', password: null }] })).toEqual({
      a: [{ password_hash: '[oculto]', nombre: 'n', tokens_input_total: 5, webhookSecret: '[oculto]', password: null }],
    })
  })
})

describe('API del CRM', () => {
  it('encuentra las rutas del código, las fijas antes que las de [id]', () => {
    expect(rutasApi().length).toBeGreaterThan(150)
    expect(resolverRuta('/api/leads/12?x=1')).toMatchObject({ ruta: { ruta: '/api/leads/[id]' }, destino: '/api/leads/12?x=1' })
  })

  it('las cerradas no se pueden usar ni disfrazadas', () => {
    for (const r of ['/api/auth/login', '/api/auth/me', '/api/conectar-ia', '/api/mcp/crm/abc', '/api/retencion/mcp-unificado', '/api/leads/../auth/login', '/api/%61uth/login', '/api/leads/%2e%2e/auth/me', '//otro.test/api/leads', 'https://otro.test/api/leads', '/api/no-existe', '/login'])
      expect(() => resolverRuta(r), r).toThrow()
  })

  it('ninguna ruta de accesos aparece en el catálogo, y usuarios solo se lee', () => {
    const rutas = rutasApi()
    expect(rutas.filter((r) => /auth\/|\/mcp|webhook\/|cron\//.test(r.ruta)).map((r) => r.ruta)).toEqual([])
    for (const r of rutas.filter((x) => x.ruta.startsWith('/api/users'))) expect(r.metodos.filter((m) => m !== 'GET')).toEqual([])
  })

  it('borrar por la API queda esperando la aprobación en el CRM', async () => {
    const r = await usarHerramienta('api_borrar', { ruta: '/api/leads/12', motivo: 'Borrar el lead 12' }, ctx)
    expect(r.texto).toContain('POR_APROBAR')
    expect(pendientes.get('p1')).toMatchObject({ kind: 'api_delete', payload: { metodo: 'DELETE', ruta: '/api/leads/12' } })
    // …y la IA no se lo puede aprobar sola
    expect(await confirmarBorradoFilas(ctx.user, 'p1')).toMatchObject({ ok: false, error: expect.stringContaining('Conectar IA') })
  })

  it('reconoce un POST que borra', () => {
    expect(pareceBorrado({ metodo: 'POST', ruta: '/api/x', cuerpo: { action: 'bulk_delete' } })).toBe(true)
    expect(pareceBorrado({ metodo: 'POST', ruta: '/api/leads/bulk-delete' })).toBe(true)
    expect(pareceBorrado({ metodo: 'POST', ruta: '/api/leads', cuerpo: { nombre: 'x' } })).toBe(false)
  })
})

describe('Herramientas', () => {
  it('no se repiten, tienen descripción y caben en ChatGPT', () => {
    const t = herramientasCrm()
    expect(new Set(t.map((x) => x.name)).size).toBe(t.length)
    expect(t.length).toBeLessThan(100)
    for (const x of t) {
      expect(x.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
      expect(x.description.length, x.name).toBeGreaterThan(20)
      expect(x.inputSchema.type).toBe('object')
    }
    const nombres = t.map((x) => x.name)
    expect(nombres).toEqual(expect.arrayContaining(['guia_crm', 'db_consultar', 'contexto_persona', 'tareas_crear', 'send_email', 'api_escribir', 'clientes_consultar', 'deshacer']))
    expect(nombres).not.toContain('run_domain_agent')
    expect(nombres).not.toContain('mcp_usar')
  })

  it('las que cambian algo no se marcan como solo lectura', () => {
    const lectura = herramientasCrm().filter((t) => t.lectura).map((t) => t.name)
    expect(lectura.filter((n) => /insertar|actualizar|ejecutar|borrar$|(^|_)crear|editar|mover|enviar|send|create|update|append|_escribir|programar|guardar|confirmar|deshacer$/.test(n))).toEqual([])
  })

  it('las instrucciones y la guía solo nombran herramientas que existen', () => {
    const nombres = new Set(herramientasCrm().map((t) => t.name))
    const texto = [instrucciones('Ana'), ...['', 'borrar', 'api', 'clientes'].map(guia)].join('\n')
    const citadas = texto.match(/\b(?:db|api|clientes|solicitar|confirmar|guia|contexto|send|create|append|update)_[a-z_]+\b(?!\*)/g) || []
    expect(citadas.filter((c) => !nombres.has(c) && !c.endsWith('_'))).toEqual([])
    for (const t of TEMAS) expect(guia(t).length, t).toBeGreaterThan(100)
  })

  it('usa la conversación de la persona y no la de Telegram ni WhatsApp', async () => {
    await usarHerramienta('db_consultar', { sql: 'SELECT * FROM proyectos' }, ctx)
    const [nombre, args, agente, quien] = executeTool.mock.calls[0]
    expect(nombre).toBe('db_consultar')
    expect(args.sql).toContain('WITH "proyectos"')
    expect(agente).toMatchObject({ chatId: chatDeMcp(3), userId: 3 })
    expect(chatDeMcp(3)).toBeGreaterThan(8e15 - 1)
    expect(Number.isSafeInteger(chatDeMcp(2_000_000_000))).toBe(true)
    expect(quien).toBe('mcp')
  })

  it('un SQL prohibido no llega a ejecutarse', async () => {
    const r = await usarHerramienta('db_consultar', { sql: 'SELECT password_hash FROM crm_users' }, ctx)
    expect(r.error).toBe(true)
    expect(executeTool).not.toHaveBeenCalled()
  })

  it('borrar filas devuelve el id para confirmarlo', async () => {
    executeTool.mockImplementation(async (_n, _a, agente) => {
      agente.pending.push({ id: 'abc', kind: 'delete_rows', preview: { tabla: 'leads', filas: 1 } })
      return { ok: true }
    })
    const r = JSON.parse((await usarHerramienta('solicitar_borrado', { tabla: 'leads', id: 1, motivo: 'x' }, ctx)).texto)
    expect(r).toMatchObject({ estado: 'SIN_CONFIRMAR', id: 'abc', filas: 1 })
  })

  it('lo que sale fuera pide confirmación; lo que se puede deshacer, no', async () => {
    await usarHerramienta('create_calendar_meeting', { titulo: 'x' }, ctx)
    expect(executeTool).not.toHaveBeenCalled()
    const props = (n: string) => Object.keys(herramientasCrm().find((t) => t.name === n)!.inputSchema.properties)
    expect(props('update_lead_estado')).not.toContain('confirm')
    expect(props('send_email')).toContain('confirm')
    expect(props('create_calendar_meeting')).toContain('confirm')
  })

  it('no confirma el borrado de otra persona', async () => {
    pendientes.set('ajeno', { id: 'ajeno', chat_id: chatDeMcp(9), status: 'pending', kind: 'delete_rows' })
    expect(await confirmarBorradoFilas(ctx.user, 'ajeno')).toMatchObject({ ok: false })
  })
})

describe('Clientes dentro del MCP del CRM', () => {
  it('lista y consulta con el nombre del cliente delante', async () => {
    const lista = JSON.parse((await usarHerramienta('clientes_listar', { cliente: 'preico' }, ctx)).texto)
    const nombre = lista.clientes[0].herramientas[0].nombre
    expect(nombre).toMatch(/__listar_leads$/)
    const r = JSON.parse((await usarHerramienta('clientes_consultar', { herramienta: nombre, argumentos: { pagina: 2 } }, ctx)).texto)
    expect(r).toMatchObject({ ok: true, cliente: 'PREICO', resultado: { total: 4 } })
    expect(ctx.clientes.llamar).toHaveBeenCalledWith(expect.anything(), 'listar_leads', { pagina: 2 })
  })

  it('explica cuando no existe', async () => {
    expect((await usarHerramienta('clientes_consultar', { herramienta: 'x__y' }, ctx)).error).toBe(true)
    expect((await usarHerramienta('clientes_listar', { cliente: 'nadie' }, ctx)).texto).toContain('PREICO')
  })
})
