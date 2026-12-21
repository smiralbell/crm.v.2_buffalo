import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { getPool } from '@/lib/db'
import { decryptDbUrl, encryptDbUrl } from '../db-url-crypto'
import { nombresDeCliente } from '../empresa'
import { listMcpServers } from './store'
import type { EntradaUnificada } from './unificado'

/**
 * El enlace secreto del MCP único de clientes (una sola fila) y la lista de MCP que reúne.
 * El token se guarda cifrado (para que un admin lo pueda volver a copiar) y con su huella SHA-256
 * (para comprobarlo sin descifrar). Cambiar el enlace invalida el anterior al momento.
 */

export type McpUnificadoRow = {
  token_enc: string
  token_hash: string
  creado_en: string
  creado_por: string | null
  ultimo_uso: string | null
  ultima_herramienta: string | null
  usos: number
}

let ensured: Promise<void> | null = null

function ensureTable(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(`
        CREATE TABLE IF NOT EXISTS retencion_mcp_unificado (
          id                 INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          token_enc          TEXT NOT NULL,
          token_hash         TEXT NOT NULL,
          creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          creado_por         TEXT,
          ultimo_uso         TIMESTAMPTZ,
          ultima_herramienta TEXT,
          usos               INT NOT NULL DEFAULT 0
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

export const huella = (token: string) => createHash('sha256').update(token).digest('hex')

export async function leerMcpUnificado(): Promise<McpUnificadoRow | null> {
  await ensureTable()
  const { rows } = await getPool().query<McpUnificadoRow>(
    `SELECT token_enc, token_hash, creado_en, creado_por, ultimo_uso, ultima_herramienta, usos FROM retencion_mcp_unificado WHERE id = 1`
  )
  return rows[0] || null
}

export function tokenEnClaro(row: McpUnificadoRow): string {
  return decryptDbUrl(row.token_enc)
}

/** Crea o cambia el enlace. El anterior deja de valer. */
export async function generarTokenUnificado(creadoPor: string | null): Promise<string> {
  await ensureTable()
  const token = randomBytes(32).toString('base64url')
  await getPool().query(
    `INSERT INTO retencion_mcp_unificado (id, token_enc, token_hash, creado_en, creado_por, ultimo_uso, ultima_herramienta, usos)
     VALUES (1, $1, $2, NOW(), $3, NULL, NULL, 0)
     ON CONFLICT (id) DO UPDATE SET token_enc = EXCLUDED.token_enc, token_hash = EXCLUDED.token_hash, creado_en = NOW(),
       creado_por = EXCLUDED.creado_por, ultimo_uso = NULL, ultima_herramienta = NULL, usos = 0`,
    [encryptDbUrl(token), huella(token), creadoPor]
  )
  return token
}

/** Apaga el MCP único: ningún enlace vale hasta que se cree otro. */
export async function desactivarMcpUnificado(): Promise<void> {
  await ensureTable()
  await getPool().query(`DELETE FROM retencion_mcp_unificado WHERE id = 1`)
}

/** ¿Es el token del enlace activo? Comparación en tiempo constante. */
export async function tokenValido(token: string): Promise<boolean> {
  if (!token || token.length < 20 || token.length > 200) return false
  const row = await leerMcpUnificado()
  if (!row) return false
  const a = Buffer.from(huella(token), 'hex')
  const b = Buffer.from(row.token_hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export function anotarUsoUnificado(herramienta: string): void {
  void ensureTable()
    .then(() =>
      getPool().query(
        `UPDATE retencion_mcp_unificado SET ultimo_uso = NOW(), ultima_herramienta = $1, usos = usos + 1 WHERE id = 1`,
        [herramienta.slice(0, 120)]
      )
    )
    .catch((e) => console.warn('[mcp-unificado] no se pudo apuntar el uso', e instanceof Error ? e.message : e))
}

/** Los MCP de clientes que entran: los de proyectos que están en Retención (en producción). */
export async function entradasUnificadas(): Promise<EntradaUnificada[]> {
  const { rows: activos } = await getPool().query<{ id: string }>(
    `SELECT id::text AS id FROM proyectos WHERE COALESCE(es_buffalo, false) = true AND status = 'active'`
  )
  const enRetencion = new Set(activos.map((r) => r.id))
  const servidores = (await listMcpServers()).filter((s) => enRetencion.has(s.proyecto_id))
  const nombres = await nombresDeCliente(Array.from(new Set(servidores.map((s) => s.proyecto_id))))
  return servidores.map((s) => ({
    id: s.id,
    proyecto_id: s.proyecto_id,
    cliente: nombres.get(s.proyecto_id)?.name || s.nombre,
    conector: s.nombre,
    estado: s.estado,
    detalle: s.detalle,
    tools: s.tools || [],
    disabled_tools: s.disabled_tools || [],
  }))
}
