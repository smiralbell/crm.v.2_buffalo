import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { AuthUser } from '@/lib/auth'
import { publishAssistantFile } from '@/lib/demos/assistant-attachments'
import type { DepsUnificado } from '@/lib/retencion/mcp/unificado'
import { audit } from '@/lib/telegram-agent/store'
import { executeTool, type AgentContext } from '@/lib/telegram-agent/tools'
import { comprobarLlamada, llamarApi, type LlamadaApi } from './api-interna'
import { confirmarBorradoFilas, pedirBorradoApi } from './aprobaciones'
import { consultarCliente, listarClientes } from './clientes'
import { guia, instrucciones } from './guia'
import { CON_VISTA_PREVIA, herramientasCrm, NOMBRES_PROPIOS } from './herramientas'
import { codigoDeRuta, resolverRuta, rutasApi } from './rutas'
import { consultaSinSecretos, motivoArgsProhibidos, motivoCopiaSecretos, sinComentarios, taparSecretos } from './seguridad'
import { chatDeMcp, tablasConSecretos } from './store'

/** El servidor MCP del CRM completo para un administrador (sin transporte). Uno por petición. */

export type ContextoCrm = {
  user: AuthUser
  /** Puerto de este mismo servidor, para llamar a su API */
  puerto: number
  clientes: DepsUnificado
  anotarUso?: (herramienta: string) => void
}

const MAX_RESULTADO = 60_000
const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const POR_APROBAR = 'No se ha hecho todavía. Lo tiene que aprobar la persona en el CRM → Conectar IA → Por aprobar (15 minutos). Díselo.'

/** Un POST también puede borrar: «accion: borrar», /api/…/delete… */
export function pareceBorrado({ ruta, cuerpo }: LlamadaApi): boolean {
  const c = objeto(cuerpo)
  const accion = [c.accion, c.action, c.op, c.operation, c.tipo_accion].filter((x) => typeof x === 'string').join(' ')
  return /delete|borrar|eliminar|vaciar|remove|purge|reset/i.test(accion) || /[/_-](delete|borrar|eliminar|vaciar|purge)([/?_-]|$)/i.test(ruta)
}

async function propia(nombre: string, args: Record<string, unknown>, ctx: ContextoCrm): Promise<unknown> {
  const { user } = ctx
  switch (nombre) {
    case 'guia_crm':
      return guia(String(args.tema || ''))
    case 'confirmar_borrado':
      return confirmarBorradoFilas(user, String(args.id || ''))
    case 'api_rutas': {
      const f = String(args.filtro || '').trim().toLowerCase()
      const rutas = rutasApi().filter((r) => !f || `${r.ruta} ${r.para_que}`.toLowerCase().includes(f))
      return { ok: true, total: rutas.length, rutas: rutas.map(({ ruta, metodos, para_que }) => ({ ruta, metodos: metodos.length ? metodos : ['GET'], ...(para_que ? { para_que } : {}) })) }
    }
    case 'api_ver_ruta': {
      const { ruta } = resolverRuta(String(args.ruta || ''))
      return `${ruta.ruta} · ${ruta.metodos.join(', ') || 'GET'}\n\n${codigoDeRuta(ruta)}`
    }
    case 'api_leer':
      return llamarApi(user, ctx.puerto, { metodo: 'GET', ruta: String(args.ruta || '') })
    case 'api_escribir':
    case 'api_borrar': {
      const metodo = nombre === 'api_borrar' ? 'DELETE' : String(args.metodo || '').toUpperCase()
      if (nombre === 'api_escribir' && !['POST', 'PUT', 'PATCH'].includes(metodo)) return { ok: false, error: 'metodo tiene que ser POST, PUT o PATCH.' }
      const llamada: LlamadaApi = { metodo, ruta: String(args.ruta || ''), ...(args.cuerpo !== undefined ? { cuerpo: args.cuerpo } : {}) }
      comprobarLlamada(llamada)
      if (metodo === 'DELETE' || pareceBorrado(llamada)) {
        const p = await pedirBorradoApi(user, llamada, String(args.motivo || `${metodo} ${llamada.ruta}`))
        return { ok: true, estado: 'POR_APROBAR', id: p.id, mensaje: POR_APROBAR }
      }
      return llamarApi(user, ctx.puerto, llamada)
    }
    case 'clientes_listar':
      return listarClientes(ctx.clientes, String(args.cliente || ''))
    case 'clientes_consultar':
      return consultarCliente(ctx.clientes, String(args.herramienta || ''), objeto(args.argumentos))
  }
  return { ok: false, error: `Herramienta desconocida: ${nombre}` }
}

async function delAgente(nombre: string, recibidos: Record<string, unknown>, ctx: ContextoCrm): Promise<unknown> {
  const args = { ...recibidos }
  for (const k of ['sql', 'where_sql']) if (typeof args[k] === 'string') args[k] = sinComentarios(args[k] as string)
  const motivo = motivoArgsProhibidos(nombre, args)
  if (motivo) return { ok: false, error: motivo }
  const agente: AgentContext = { chatId: chatDeMcp(ctx.user.id), userId: ctx.user.id, userName: ctx.user.name, pending: [], documents: [], actions: [] }
  if (nombre === 'db_ejecutar_sql') {
    const copia = motivoCopiaSecretos(String(args.sql || ''), await tablasConSecretos())
    if (copia) return { ok: false, error: copia }
  }
  if (nombre === CON_VISTA_PREVIA && args.confirm !== true) {
    return { ok: true, estado: 'SIN_ENVIAR', ...args, mensaje: 'No se ha creado. Enseña a la persona estos datos y, con su sí, repite con confirm=true.' }
  }
  let finales = args
  if (nombre === 'db_consultar') finales = { ...args, sql: consultaSinSecretos(String(args.sql || ''), await tablasConSecretos()) }
  if (nombre === 'avisos_programar') finales = { ...args, destino: 'socios' }
  // El MCP no tiene un WhatsApp propio: por defecto, los avisos del canal común
  if (nombre.startsWith('avisos_auto_') && !args.destino) finales = { ...args, destino: 'comun' }

  const r = await executeTool(nombre, finales, agente, 'mcp')

  const p = agente.pending[0]
  if (p) {
    return p.kind === 'delete_rows'
      ? { ok: true, estado: 'SIN_CONFIRMAR', id: p.id, ...p.preview, mensaje: 'Todavía no se ha borrado nada. Enseña a la persona qué se va a borrar y, solo si dice que sí, llama a confirmar_borrado con este id (15 minutos).' }
      : { ok: true, estado: 'POR_APROBAR', id: p.id, mensaje: POR_APROBAR }
  }
  if (!agente.documents.length) return r
  const archivos = await Promise.all(agente.documents.map(async (d) => ({ archivo: d.filename, descarga: (await publishAssistantFile(d)).publicUrl })))
  return { ...objeto(r), archivos, nota: 'Dale el enlace a la persona: caduca en 30 minutos.' }
}

/** Ejecuta una herramienta y devuelve el texto que lee la IA. */
export async function usarHerramienta(nombre: string, args: Record<string, unknown>, ctx: ContextoCrm): Promise<{ texto: string; error: boolean }> {
  const def = herramientasCrm().find((t) => t.name === nombre)
  if (!def) return { texto: `No existe la herramienta ${nombre}.`, error: true }
  ctx.anotarUso?.(nombre)
  let r: unknown
  try {
    r = NOMBRES_PROPIOS.has(nombre) ? await propia(nombre, args, ctx) : await delAgente(nombre, args, ctx)
  } catch (e) {
    r = { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  const visible = taparSecretos(r)
  const error = objeto(r).ok === false
  // Las del agente ya se apuntan solas en executeTool, y los borrados al confirmarse
  if (nombre === 'api_escribir') {
    await audit({ chatId: chatDeMcp(ctx.user.id), userId: ctx.user.id, agent: 'mcp', tool: `${nombre} ${String(args.metodo || '')} ${String(args.ruta || '')}`.slice(0, 200), args: taparSecretos(args), ok: !error, result: visible })
  }
  const texto = typeof visible === 'string' ? visible : JSON.stringify(visible, null, 1)
  return { texto: texto.length > MAX_RESULTADO ? `${texto.slice(0, MAX_RESULTADO)}\n… (cortado: ${texto.length} caracteres. Pide menos filas o filtra.)` : texto, error }
}

export function crearServidorCrm(ctx: ContextoCrm): Server {
  const server = new Server({ name: 'buffalo-crm', version: '2.0.0' }, { capabilities: { tools: {} }, instructions: instrucciones(ctx.user.name) })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: herramientasCrm().map(({ name, description, inputSchema, lectura, delicada }) => ({
      name,
      description,
      inputSchema,
      annotations: { readOnlyHint: lectura, destructiveHint: Boolean(delicada), openWorldHint: Boolean(delicada) },
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const r = await usarHerramienta(req.params.name, objeto(req.params.arguments), ctx)
    return { content: [{ type: 'text' as const, text: r.texto }], ...(r.error ? { isError: true } : {}) }
  })
  return server
}
