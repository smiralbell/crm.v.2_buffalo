import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { checkReadOnly, describeBlocked, type McpToolInfo, type ReadOnlyCheck } from './readonly'
import { anotar, resumirArgumentos, tardo } from '../registro/contexto'

/** Cliente MCP remoto (HTTP). Cada operación abre y cierra su propia conexión. */

export type McpTransport = 'auto' | 'http' | 'sse'

export type McpConnection = {
  url: string
  transport: McpTransport
  headers: Record<string, string>
  /** Inicio de sesión OAuth (tokens guardados y refresco). */
  authProvider?: OAuthClientProvider
}

const TIMEOUT_MS = 30_000
const MAX_RESULT_CHARS = 60_000

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: el MCP no respondió en ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

/** El servidor pide iniciar sesión (no hay tokens o ya no valen). */
export class McpSignInRequired extends Error {
  constructor() {
    super('Hay que iniciar sesión en este MCP: pulsa Conectar.')
  }
}

async function open(conn: McpConnection): Promise<{ client: Client; transport: 'http' | 'sse' }> {
  const url = new URL(conn.url)
  const requestInit = { headers: conn.headers }
  const attempts: ('http' | 'sse')[] = conn.transport === 'auto' ? ['http', 'sse'] : [conn.transport]
  let lastError: unknown
  for (const kind of attempts) {
    const client = new Client({ name: 'buffalo-crm', version: '1.0.0' })
    try {
      const transport =
        kind === 'http'
          ? new StreamableHTTPClientTransport(url, { requestInit, authProvider: conn.authProvider })
          : new SSEClientTransport(url, {
              requestInit,
              authProvider: conn.authProvider,
              eventSourceInit: {
                fetch: (input, init) =>
                  fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), ...conn.headers } }),
              },
            })
      await withTimeout(client.connect(transport), 'Conectar')
      return { client, transport: kind }
    } catch (e) {
      lastError = e
      await client.close().catch(() => {})
      if (e instanceof UnauthorizedError) throw new McpSignInRequired()
    }
  }
  throw new Error(`No se pudo conectar al MCP: ${lastError instanceof Error ? lastError.message : String(lastError)}`)
}

async function listAllTools(client: Client): Promise<McpToolInfo[]> {
  const tools: McpToolInfo[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page++) {
    const res = await withTimeout(client.listTools(cursor ? { cursor } : {}), 'Listar herramientas')
    for (const t of res.tools) {
      tools.push({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })
    }
    cursor = res.nextCursor
    if (!cursor) break
  }
  return tools
}

export type InspectResult = {
  transport: 'http' | 'sse'
  serverName: string | null
  tools: McpToolInfo[]
  check: ReadOnlyCheck
}

/** Conecta, lista las herramientas y comprueba que todas son de solo lectura. */
export async function inspectMcp(conn: McpConnection): Promise<InspectResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { client, transport } = await open(conn)
      try {
        const tools = await listAllTools(client)
        const info = client.getServerVersion()
        return { transport, serverName: info?.name || null, tools, check: checkReadOnly(tools) }
      } finally {
        await client.close().catch(() => {})
      }
    } catch (e) {
      // Si el MCP pide calma, se espera y se reintenta
      if (!isRateLimited(e instanceof Error ? e.message : String(e)) || attempt >= MCP_PACE.retryDelays.length) throw e
      await sleep(MCP_PACE.retryDelays[attempt])
    }
  }
}

/**
 * Llama a una herramienta. Antes vuelve a comprobar en vivo que todo el MCP sigue
 * siendo de solo lectura: si el servidor ha añadido herramientas de escritura, no se usa.
 */
export type McpCallResult = { ok: true; resultado: string; esError: boolean } | { ok: false; error: string; check?: ReadOnlyCheck }

/** Esperas (ms) entre reintentos cuando el MCP dice «demasiadas peticiones», y separación mínima entre llamadas. Se tocan en los tests. */
export const MCP_PACE = { retryDelays: [2_000, 5_000, 10_000, 20_000, 30_000], baseGap: 150, maxGap: 5_000, limitedGap: 400 }

/** El MCP está limitando el ritmo (HTTP 429, «Too many requests», «rate limit»…). */
export function isRateLimited(text: string): boolean {
  return /too many requests|\b429\b|rate.?limit|try again later|demasiadas peticiones/i.test(text)
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Separación entre llamadas al mismo MCP: sube sola cuando él pide calma y baja cuando todo va bien. */
const gates = new Map<string, { next: number; gap: number }>()
async function pace(url: string): Promise<void> {
  const g = gates.get(url) || { next: 0, gap: MCP_PACE.baseGap }
  gates.set(url, g)
  const at = Math.max(Date.now(), g.next)
  g.next = at + g.gap
  if (at > Date.now()) await sleep(at - Date.now())
}
function eased(url: string, limited: boolean) {
  const g = gates.get(url)
  if (!g) return
  g.gap = limited ? Math.min(MCP_PACE.maxGap, Math.max(g.gap * 2, MCP_PACE.limitedGap)) : Math.max(MCP_PACE.baseGap, Math.floor(g.gap * 0.9))
}

/** Conexiones que se reutilizan (solo para quien lo pide): una sesión en vez de abrir y cerrar en cada llamada. */
type Pooled = { client: Client; tools: McpToolInfo[]; checkedAt: number; idle?: ReturnType<typeof setTimeout> }
const pool = new Map<string, Promise<Pooled>>()
const POOL_IDLE_MS = 30_000
/** Cada cuánto se vuelve a comprobar en vivo que el MCP sigue siendo de solo lectura cuando la conexión se reutiliza */
const CHECK_TTL_MS = 60_000
const poolKey = (c: McpConnection) => `${c.url}|${JSON.stringify(c.headers)}`

function dropPooled(key: string, client?: Client) {
  const cur = pool.get(key)
  if (!cur) return
  void cur.then(
    (p) => {
      if (client && p.client !== client) return
      if (pool.get(key) === cur) pool.delete(key)
      if (p.idle) clearTimeout(p.idle)
      void p.client.close().catch(() => {})
    },
    () => {
      if (pool.get(key) === cur) pool.delete(key)
    }
  )
}

async function getPooled(conn: McpConnection): Promise<Pooled> {
  const key = poolKey(conn)
  let entry = pool.get(key)
  if (!entry) {
    entry = (async () => {
      const { client } = await open(conn)
      return { client, tools: await listAllTools(client), checkedAt: Date.now() }
    })()
    pool.set(key, entry)
    entry.catch(() => {
      if (pool.get(key) === entry) pool.delete(key)
    })
  }
  const p = await entry
  if (Date.now() - p.checkedAt > CHECK_TTL_MS) {
    p.tools = await listAllTools(p.client)
    p.checkedAt = Date.now()
  }
  if (p.idle) clearTimeout(p.idle)
  p.idle = setTimeout(() => dropPooled(key, p.client), POOL_IDLE_MS)
  p.idle.unref?.()
  return p
}

async function callOnce(conn: McpConnection, toolName: string, args: Record<string, unknown>, reuse: boolean): Promise<McpCallResult> {
  const run = async (client: Client, tools: McpToolInfo[]): Promise<McpCallResult> => {
    const check = checkReadOnly(tools)
    if (!check.ok) return { ok: false, error: describeBlocked(check), check }
    if (!tools.some((t) => t.name === toolName)) {
      return { ok: false, error: `El MCP no tiene la herramienta ${toolName}. Disponibles: ${tools.map((t) => t.name).join(', ')}` }
    }
    const res = await withTimeout(client.callTool({ name: toolName, arguments: args }), toolName)
    return { ok: true, resultado: resultToText(res).slice(0, MAX_RESULT_CHARS), esError: res.isError === true }
  }
  if (reuse) {
    const p = await getPooled(conn)
    try {
      return await run(p.client, p.tools)
    } catch (e) {
      // La conexión pudo cerrarla el servidor: se descarta para que el siguiente intento abra otra
      dropPooled(poolKey(conn), p.client)
      throw e
    }
  }
  const { client } = await open(conn)
  try {
    return await run(client, await listAllTools(client))
  } finally {
    await client.close().catch(() => {})
  }
}

/**
 * Si el MCP pide calma («Too many requests»), se espera y se reintenta (2, 5, 10, 20 y 30 s) y se
 * aflojan las siguientes llamadas. Con `reuse` se aprovecha una sola conexión en vez de abrir una por llamada
 * (la comprobación de solo lectura se renueva cada minuto).
 */
export async function callMcpTool(
  conn: McpConnection,
  toolName: string,
  args: Record<string, unknown>,
  opts: { reuse?: boolean } = {}
): Promise<McpCallResult> {
  const t0 = Date.now()
  const que = `${toolName}(${resumirArgumentos(args)})`
  try {
    const r = await llamarConReintentos(conn, toolName, args, opts)
    if (!r.ok) anotar(`MCP ✗ ${que} · ${tardo(t0)} · ${r.error.slice(0, 300)}`, 'aviso')
    else if (r.esError) anotar(`MCP ✗ ${que} · ${tardo(t0)} · la herramienta ha devuelto un error: ${r.resultado.replace(/\s+/g, ' ').slice(0, 300)}`, 'aviso')
    else anotar(`MCP ✓ ${que} · ${tardo(t0)} · ${r.resultado.length} caracteres`)
    return r
  } catch (e) {
    anotar(`MCP ✗ ${que} · ${tardo(t0)} · ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`, 'aviso')
    throw e
  }
}

async function llamarConReintentos(conn: McpConnection, toolName: string, args: Record<string, unknown>, opts: { reuse?: boolean }): Promise<McpCallResult> {
  let lastLimited = ''
  for (let attempt = 0; attempt <= MCP_PACE.retryDelays.length; attempt++) {
    if (attempt > 0) {
      anotar(`MCP: ${toolName} pide ir más despacio; se espera ${Math.round(MCP_PACE.retryDelays[attempt - 1] / 1000)} s y se reintenta`, 'aviso')
      await sleep(MCP_PACE.retryDelays[attempt - 1])
    }
    await pace(conn.url)
    try {
      const r = await callOnce(conn, toolName, args, Boolean(opts.reuse))
      if (r.ok && r.esError && isRateLimited(r.resultado)) {
        lastLimited = r.resultado
        eased(conn.url, true)
        continue
      }
      eased(conn.url, false)
      return r
    } catch (e) {
      if (e instanceof McpSignInRequired) throw e
      const msg = e instanceof Error ? e.message : String(e)
      if (!isRateLimited(msg)) throw e
      lastLimited = msg
      eased(conn.url, true)
    }
  }
  return { ok: false, error: `El MCP sigue limitando las peticiones después de varios intentos (${lastLimited.slice(0, 160)}). Vuelve a probar en unos minutos.` }
}

function resultToText(res: { content?: unknown; structuredContent?: unknown; toolResult?: unknown }): string {
  const parts: string[] = []
  const content = Array.isArray(res.content) ? (res.content as Record<string, unknown>[]) : []
  for (const c of content) {
    if (c.type === 'text') parts.push(String(c.text ?? ''))
    else if (c.type === 'resource' && c.resource && typeof c.resource === 'object') {
      const r = c.resource as Record<string, unknown>
      parts.push(typeof r.text === 'string' ? r.text : `[recurso ${String(r.uri ?? '')}]`)
    } else if (c.type === 'resource_link') parts.push(`[enlace ${String(c.uri ?? '')}]`)
    else parts.push(`[${String(c.type)} no mostrable]`)
  }
  if (!parts.length && res.structuredContent) parts.push(JSON.stringify(res.structuredContent))
  if (!parts.length && res.toolResult !== undefined) parts.push(JSON.stringify(res.toolResult))
  return parts.join('\n\n')
}
