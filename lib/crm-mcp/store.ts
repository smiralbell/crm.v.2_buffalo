import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import type { AuthUser } from '@/lib/auth'
import { getPool } from '@/lib/db'
import { decryptDbUrl, encryptDbUrl } from '@/lib/retencion/db-url-crypto'
import { ensureTelegramAgentTables } from '@/lib/telegram-agent/store'
import { columnaProtegida, type TablasConSecretos } from './seguridad'

/**
 * El enlace del MCP del CRM: uno por administrador. Así se sabe quién ha hecho cada cosa y se puede
 * cortar el de una persona sin tocar los demás. Si deja de ser administrador, su enlace deja de valer.
 */

/**
 * Cada persona tiene su «conversación» del MCP (como los chats de Telegram y WhatsApp del agente), para
 * reutilizar deshacer, confirmaciones y registro. 8·10^15 no choca con Telegram (<10^11) ni WhatsApp (7·10^15).
 */
const MCP_CHAT_OFFSET = 8_000_000_000_000_000
export const chatDeMcp = (userId: number) => MCP_CHAT_OFFSET + userId

export type EnlaceMcp = {
  user_id: number
  token_enc: string
  creado_en: string
  ultimo_uso: string | null
  ultima_herramienta: string | null
  usos: number
}

let ensured: Promise<void> | null = null

function ensureTable(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(`
        CREATE TABLE IF NOT EXISTS crm_mcp_enlaces (
          user_id            INT PRIMARY KEY,
          token_enc          TEXT NOT NULL,
          token_hash         TEXT NOT NULL UNIQUE,
          creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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

const huella = (token: string) => createHash('sha256').update(token).digest('hex')

export async function leerEnlace(userId: number): Promise<EnlaceMcp | null> {
  await ensureTable()
  const { rows } = await getPool().query<EnlaceMcp>(
    `SELECT user_id, token_enc, creado_en, ultimo_uso, ultima_herramienta, usos FROM crm_mcp_enlaces WHERE user_id = $1`,
    [userId]
  )
  return rows[0] || null
}

export const tokenDeEnlace = (e: EnlaceMcp) => decryptDbUrl(e.token_enc)

/** Crea o cambia el enlace de una persona. El que tenía deja de valer al momento. */
export async function crearEnlace(userId: number): Promise<string> {
  await ensureTable()
  const token = randomBytes(32).toString('base64url')
  await getPool().query(
    `INSERT INTO crm_mcp_enlaces (user_id, token_enc, token_hash) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET token_enc = EXCLUDED.token_enc, token_hash = EXCLUDED.token_hash,
       creado_en = NOW(), ultimo_uso = NULL, ultima_herramienta = NULL, usos = 0`,
    [userId, encryptDbUrl(token), huella(token)]
  )
  return token
}

export async function borrarEnlace(userId: number): Promise<void> {
  await ensureTable()
  await getPool().query(`DELETE FROM crm_mcp_enlaces WHERE user_id = $1`, [userId])
}

/** De quién es el enlace, si vale y su dueño sigue siendo un administrador activo. */
export async function usuarioDeToken(token: string): Promise<AuthUser | null> {
  if (!token || token.length < 20 || token.length > 200) return null
  await ensureTable()
  const { rows } = await getPool().query<{ token_hash: string; id: number; email: string; name: string }>(
    `SELECT e.token_hash, u.id, u.email, u.name
       FROM crm_mcp_enlaces e JOIN crm_users u ON u.id = e.user_id
      WHERE e.token_hash = $1 AND u.active = TRUE AND u.role = 'admin'`,
    [huella(token)]
  )
  const r = rows[0]
  if (!r || !timingSafeEqual(Buffer.from(r.token_hash), Buffer.from(huella(token)))) return null
  return { id: Number(r.id), email: r.email, name: r.name, role: 'admin' }
}

export function anotarUso(userId: number, herramienta: string): void {
  void getPool()
    .query(`UPDATE crm_mcp_enlaces SET ultimo_uso = NOW(), ultima_herramienta = $2, usos = usos + 1 WHERE user_id = $1`, [
      userId,
      herramienta.slice(0, 120),
    ])
    .catch((e) => console.warn('[crm-mcp] no se pudo apuntar el uso', e instanceof Error ? e.message : e))
}

let secretos: { a: number; tablas: TablasConSecretos } | null = null

/** Tablas con columnas de claves o contraseñas, y sus columnas que sí se pueden leer (se relee cada 10 min). */
export async function tablasConSecretos(): Promise<TablasConSecretos> {
  if (secretos && Date.now() - secretos.a < 10 * 60_000) return secretos.tablas
  const { rows } = await getPool().query<{ t: string; c: string }>(
    `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`
  )
  const todas = new Map<string, string[]>()
  for (const r of rows) todas.set(r.t, [...(todas.get(r.t) || []), r.c])
  const tablas: TablasConSecretos = new Map()
  todas.forEach((cols, t) => {
    if (cols.some((c) => columnaProtegida(t, c))) tablas.set(t, cols.filter((c) => !columnaProtegida(t, c)))
  })
  secretos = { a: Date.now(), tablas }
  return tablas
}

export type CambioMcp = { id: number; herramienta: string; ok: boolean; cuando: string }

/** Lo último que ha cambiado esta persona por el MCP (las consultas no se apuntan). */
export async function ultimosCambios(userId: number, limite = 15): Promise<CambioMcp[]> {
  await ensureTelegramAgentTables()
  const { rows } = await getPool().query(
    `SELECT id, tool, ok, created_at FROM telegram_agent_audit WHERE chat_id = $1 ORDER BY id DESC LIMIT $2`,
    [chatDeMcp(userId), limite]
  )
  return rows.map((r) => ({ id: Number(r.id), herramienta: String(r.tool), ok: Boolean(r.ok), cuando: new Date(r.created_at).toISOString() }))
}
