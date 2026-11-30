import pg from 'pg'
import nodemailer from 'nodemailer'
import { readFile } from 'fs/promises'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

/**
 * Informe de leads desde el 26-11-2026, ejecutado UNA sola vez al desplegar.
 *
 * - Ejecuta prisma/history/REPORT_LEADS_DESDE_2026_11_26.sql (solo lectura).
 * - Manda el resultado por correo al canal de respaldo (LEAD_FALLBACK_EMAIL).
 * - Marca el informe como hecho en one_time_jobs solo si el correo sale;
 *   si no hay SMTP o falla, se reintenta en el siguiente despliegue.
 * - Nunca detiene el arranque: sale con código 0 en cualquier caso.
 */

const REPORT_ID = 'leads-report-2026-11-26'
const DEFAULT_TO = 'agenciabuffaloo@gmail.com'

const log = (msg, extra) => console.log(`[leads-report] ${msg}`, extra ?? '')

function smtpConfig() {
  const env = (k) => process.env[k]?.trim() || undefined
  const host = env('SMTP_HOST')
  const user = env('SMTP_USER')
  const pass = env('SMTP_PASS')
  if (!host || !user || !pass) return null
  const port = Number(env('SMTP_PORT') || '465')
  const secureRaw = env('SMTP_SECURE')
  const secure = secureRaw ? ['1', 'true', 'yes', 'on'].includes(secureRaw.toLowerCase()) : port === 465
  return { host, port, secure, auth: { user, pass }, from: env('SMTP_FROM') || user }
}

function renderText(rows) {
  if (!rows.length) return 'No ha entrado ningún lead desde el jueves 26-11-2026 (ni por CRM ni por formulario web).'
  const cols = ['canal_entrada', 'creado', 'origen', 'nombre', 'empresa', 'email', 'telefono', 'estado']
  const lines = rows.map((r) => cols.map((c) => `${c}: ${r[c] ?? '—'}`).join(' | '))
  return `${rows.length} entrada(s) desde el jueves 26-11-2026, más recientes primero:\n\n${lines.join('\n')}`
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return log('DATABASE_URL no definida; se omite.')

  const pool = new pg.Pool({ connectionString: databaseUrl })
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS one_time_jobs (
      name    TEXT PRIMARY KEY,
      ran_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`)
    const done = await pool.query('SELECT 1 FROM one_time_jobs WHERE name = $1', [REPORT_ID])
    if (done.rowCount) return log('ya enviado en un despliegue anterior.')

    const cfg = smtpConfig()
    if (!cfg) return log('SMTP sin configurar; se reintenta en el siguiente despliegue.')

    const sqlPath = join(dirname(fileURLToPath(import.meta.url)), '../prisma/history/REPORT_LEADS_DESDE_2026_11_26.sql')
    const sql = await readFile(sqlPath, 'utf8')
    const { rows } = await pool.query(sql)

    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
    })
    await transporter.sendMail({
      from: cfg.from,
      to: process.env.LEAD_FALLBACK_EMAIL?.trim() || DEFAULT_TO,
      subject: `Informe de leads desde el 26-11 (${rows.length})`,
      text: renderText(rows),
    })

    await pool.query('INSERT INTO one_time_jobs (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [REPORT_ID])
    log(`enviado: ${rows.length} entrada(s).`)
  } catch (err) {
    console.error('[leads-report] no se pudo generar o enviar el informe', err)
  } finally {
    await pool.end()
  }
}

await main()
