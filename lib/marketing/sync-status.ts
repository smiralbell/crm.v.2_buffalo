import { getPool } from '@/lib/db'

/** Última sincronización de cada fuente de redes (instagram, zernio): cuándo, si fue bien y qué pasó. */
const SQL_STATUS = `CREATE TABLE IF NOT EXISTS social_sync_status (
  source      TEXT PRIMARY KEY,
  last_run    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ok          BOOLEAN NOT NULL,
  message     TEXT
)`

export type SyncStatus = { configured: boolean; last_run: string | null; ok: boolean | null; message: string | null }

export async function saveSyncStatus(source: string, ok: boolean, message: string): Promise<void> {
  const pool = getPool()
  await pool.query(SQL_STATUS)
  await pool.query(
    `INSERT INTO social_sync_status (source, last_run, ok, message) VALUES ($1, NOW(), $2, $3)
     ON CONFLICT (source) DO UPDATE SET last_run = NOW(), ok = EXCLUDED.ok, message = EXCLUDED.message`,
    [source, ok, message.slice(0, 1000)]
  )
}

export async function readSyncStatus(source: string, configured: boolean): Promise<SyncStatus> {
  let row: { last_run: Date; ok: boolean; message: string | null } | undefined
  try {
    const pool = getPool()
    await pool.query(SQL_STATUS)
    row = (await pool.query(`SELECT last_run, ok, message FROM social_sync_status WHERE source = $1`, [source])).rows[0]
  } catch {
    row = undefined
  }
  return { configured, last_run: row ? new Date(row.last_run).toISOString() : null, ok: row ? row.ok : null, message: row?.message ?? null }
}
