import { prisma } from '@/lib/prisma'
import { query } from '@/lib/db'
import { INTERNAL_PROJECT_ID } from '@/lib/gestion-proyecto/internal-project'
import { loadExpenseTransactionsForPeriod } from '@/lib/finance/expense-sources'
import { detectRecurringExpenses, recurringOpsMonthly } from '@/lib/finance/recurring-expenses'
import { rangeBounds } from '@/lib/leads/analytics'
import { toIsoDay, type DateRange } from '@/lib/marketing/date-range'
import { timelineWindow } from '@/lib/finance/timeline-window'
import {
  CLIENT_INVOICE_WHERE,
  FISCAL_INVOICE_WHERE,
  SQL_EXCLUDE_DEVELOPER_INVOICES_I,
  SQL_FISCAL_INVOICES_I,
} from '@/lib/invoices/developer-meta'
import type {
  FinanceDashboardAnalytics,
  FinanceMonthPoint,
  ProjectMoneyBucket,
} from '@/lib/finance/dashboard-analytics.types'

export type { FinanceDashboardAnalytics } from '@/lib/finance/dashboard-analytics.types'

function money(n: unknown): number {
  const v = Number(n)
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
}

function emptyBucket(): ProjectMoneyBucket {
  return { count: 0, setup_eur: 0, monthly_eur: 0 }
}

async function bankBalance(): Promise<number> {
  try {
    const { rows } = await query<{ balance: string }>(
      `SELECT balance::text AS balance
       FROM bank_transactions
       WHERE balance IS NOT NULL
       ORDER BY date DESC, created_at DESC
       LIMIT 1`
    )
    return money(rows[0]?.balance)
  } catch {
    return 0
  }
}

async function sumInvoiced(start: Date, end: Date): Promise<number> {
  try {
    // Misma regla que Finanzas (executive-summary): facturas enviadas por fecha de emisión
    const agg = await prisma.invoice.aggregate({
      where: {
        deleted_at: null,
        status: 'sent',
        issue_date: { gte: start, lte: end },
        ...CLIENT_INVOICE_WHERE,
        ...FISCAL_INVOICE_WHERE,
      },
      _sum: { total: true },
    })
    return money(agg._sum.total)
  } catch {
    return 0
  }
}

async function sumBankOutflows(start: Date, end: Date): Promise<number> {
  const startStr = toIsoDay(start)
  const endStr = toIsoDay(end)
  try {
    const { rows } = await query<{ total: string }>(
      `SELECT COALESCE(SUM(ABS(amount)), 0)::text AS total
       FROM bank_transactions
       WHERE date >= $1 AND date <= $2 AND amount < 0`,
      [startStr, endStr]
    )
    return money(rows[0]?.total)
  } catch {
    return 0
  }
}

async function sumMensualidadCobrada(start: Date, end: Date): Promise<number> {
  const startStr = toIsoDay(start)
  const endStr = toIsoDay(end)
  try {
    const { rows } = await query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0)::text AS total
       FROM bank_transactions
       WHERE date >= $1 AND date <= $2
         AND amount > 0
         AND COALESCE(is_recurring_income, FALSE) = TRUE`,
      [startStr, endStr]
    )
    return money(rows[0]?.total)
  } catch {
    return 0
  }
}

async function sumCollected(start: Date, end: Date): Promise<number> {
  const startStr = toIsoDay(start)
  const endStr = toIsoDay(end)
  try {
    const { rows } = await query<{ total: string }>(
      `SELECT COALESCE(SUM(bt.amount), 0)::text AS total
       FROM invoices i
       INNER JOIN bank_transactions bt ON bt.id = i.bank_transaction_id
       WHERE i.deleted_at IS NULL
         AND COALESCE(i.status, '') <> 'cancelled'
         AND ${SQL_EXCLUDE_DEVELOPER_INVOICES_I}
         AND bt.date >= $1 AND bt.date <= $2
         AND bt.amount > 0`,
      [startStr, endStr]
    )
    return money(rows[0]?.total)
  } catch {
    return 0
  }
}

async function currentClientsPortfolio(): Promise<{
  count: number
  setup_eur: number
  monthly_eur: number
}> {
  try {
    const rows = await prisma.$queryRawUnsafe<
      { n: number; setup: number; mrr: number }[]
    >(
      `
      SELECT
        COUNT(*)::int AS n,
        COALESCE(SUM(setup_fee_eur), 0)::float8 AS setup,
        COALESCE(SUM(monthly_fee_eur), 0)::float8 AS mrr
      FROM proyectos
      WHERE es_buffalo = TRUE
        AND status IN ('development', 'active', 'paused')
      `
    )
    const n = Number(rows[0]?.n) || 0
    const setup = money(rows[0]?.setup)
    const mrr = money(rows[0]?.mrr)
    return {
      count: n,
      setup_eur: setup,
      monthly_eur: mrr,
    }
  } catch {
    return { count: 0, setup_eur: 0, monthly_eur: 0 }
  }
}

async function projectBucket(
  opts: {
    /** Onboarding = nacimiento del proyecto; Gestión = paso a es_buffalo */
    mode: 'onboarding_created' | 'gestion_started' | 'finished'
    start: Date
    end: Date
  }
): Promise<ProjectMoneyBucket> {
  const { mode, start, end } = opts
  try {
    let whereSql = ''
    if (mode === 'onboarding_created') {
      // Proyectos que aparecen en Onboarding (creación de la fila)
      // (el proyecto interno de la empresa no es de ningún cliente)
      whereSql = `
        id <> '${INTERNAL_PROJECT_ID}'::uuid
        AND created_at IS NOT NULL
        AND created_at >= $1::timestamptz
        AND created_at <= $2::timestamptz
      `
    } else if (mode === 'gestion_started') {
      // Pasaron al apartado Proyectos / Gestión («Poner en marcha»)
      whereSql = `
        es_buffalo = TRUE
        AND COALESCE(launched_at, fecha_inicio_real) IS NOT NULL
        AND COALESCE(launched_at, fecha_inicio_real)::timestamptz >= $1::timestamptz
        AND COALESCE(launched_at, fecha_inicio_real)::timestamptz <= $2::timestamptz
      `
    } else {
      whereSql = `
        es_buffalo = TRUE
        AND fecha_fin_real IS NOT NULL
        AND fecha_fin_real::timestamptz >= $1::timestamptz
        AND fecha_fin_real::timestamptz <= $2::timestamptz
      `
    }

    const rows = await prisma.$queryRawUnsafe<
      { n: number; setup: number; mrr: number }[]
    >(
      `
      SELECT
        COUNT(*)::int AS n,
        COALESCE(SUM(setup_fee_eur), 0)::float8 AS setup,
        COALESCE(SUM(monthly_fee_eur), 0)::float8 AS mrr
      FROM proyectos
      WHERE ${whereSql}
      `,
      start,
      end
    )
    return {
      count: Number(rows[0]?.n) || 0,
      setup_eur: money(rows[0]?.setup),
      monthly_eur: money(rows[0]?.mrr),
    }
  } catch {
    return emptyBucket()
  }
}

async function recurringMonthly(start: Date, end: Date): Promise<number> {
  try {
    // SaaS + marketing + servicios profesionales (equiv. mensual)
    const { transactions } = await loadExpenseTransactionsForPeriod(start, end, 'bank_only')
    const rows = detectRecurringExpenses(
      transactions.map((t) => ({
        description: t.description,
        amount: t.amount,
        date: t.date,
        expense_bucket: t.expense_bucket ?? null,
      }))
    )
    return money(recurringOpsMonthly(rows))
  } catch {
    return 0
  }
}

async function buildTimeline(range: DateRange): Promise<FinanceMonthPoint[]> {
  const months = timelineWindow(range)
  const [fy, fm] = months[0].split('-').map(Number)
  const [ly, lm] = months[months.length - 1].split('-').map(Number)
  const oldest = new Date(fy, fm - 1, 1)
  const startStr = toIsoDay(oldest)
  const endOfMonth = new Date(ly, lm, 0, 23, 59, 59, 999)
  const endStr = toIsoDay(endOfMonth)

  const emptyMonths = new Map<string, FinanceMonthPoint>()
  for (const value of months) {
    const [y, m] = value.split('-').map(Number)
    const label = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' })
    emptyMonths.set(value, {
      period: value,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      invoiced_eur: 0,
      collected_eur: 0,
      expenses_eur: 0,
      mensualidad_eur: 0,
    })
  }

  try {
    const [inv, col, exp, men] = await Promise.all([
      prisma.$queryRaw<{ ym: string; total: number }[]>`
        SELECT to_char(issue_date, 'YYYY-MM') AS ym,
               COALESCE(SUM(total), 0)::float8 AS total
        FROM invoices
        WHERE deleted_at IS NULL
          AND status = 'sent'
          AND COALESCE(invoice_source, 'client') <> 'developer'
          AND COALESCE(document_type, 'invoice') IN ('invoice', 'credit_note')
          AND issue_date >= ${oldest}
          AND issue_date <= ${endOfMonth}
        GROUP BY 1
      `,
      query<{ ym: string; total: string }>(
        `SELECT to_char(bt.date, 'YYYY-MM') AS ym,
                COALESCE(SUM(i.total), 0)::text AS total
         FROM invoices i
         INNER JOIN bank_transactions bt ON bt.id = i.bank_transaction_id
         WHERE i.deleted_at IS NULL
           AND i.status = 'sent'
           AND i.bank_transaction_id IS NOT NULL
           AND ${SQL_EXCLUDE_DEVELOPER_INVOICES_I}
           AND ${SQL_FISCAL_INVOICES_I}
           AND bt.date >= $1 AND bt.date <= $2
           AND bt.amount > 0
         GROUP BY 1`,
        [startStr, endStr]
      ),
      query<{ ym: string; total: string }>(
        `SELECT to_char(date, 'YYYY-MM') AS ym,
                COALESCE(SUM(ABS(amount)), 0)::text AS total
         FROM bank_transactions
         WHERE date >= $1 AND date <= $2 AND amount < 0
         GROUP BY 1`,
        [startStr, endStr]
      ),
      query<{ ym: string; total: string }>(
        `SELECT to_char(date, 'YYYY-MM') AS ym,
                COALESCE(SUM(amount), 0)::text AS total
         FROM bank_transactions
         WHERE date >= $1 AND date <= $2
           AND amount > 0
           AND COALESCE(is_recurring_income, FALSE) = TRUE
         GROUP BY 1`,
        [startStr, endStr]
      ),
    ])

    for (const r of inv) {
      const row = emptyMonths.get(r.ym)
      if (row) row.invoiced_eur = money(r.total)
    }
    for (const r of col.rows) {
      const row = emptyMonths.get(r.ym)
      if (row) row.collected_eur = money(r.total)
    }
    for (const r of exp.rows) {
      const row = emptyMonths.get(r.ym)
      if (row) row.expenses_eur = money(r.total)
    }
    for (const r of men.rows) {
      const row = emptyMonths.get(r.ym)
      if (row) row.mensualidad_eur = money(r.total)
    }
  } catch (err) {
    console.warn('[finance/dashboard-analytics] timeline failed', err)
  }

  return Array.from(emptyMonths.values())
}

/** Analítica financiera del dashboard para un rango de días (ambos incluidos). */
export async function getFinanceDashboardAnalytics(range: DateRange): Promise<FinanceDashboardAnalytics> {
  const { start, end, label } = rangeBounds(range)

  const [
    bank_balance_eur,
    invoiced_eur,
    expenses_eur,
    portfolio,
    projects_created,
    projects_started,
    projects_finished,
    mensualidad_cobrada_eur,
    recurring_expenses_eur,
    timeline,
  ] = await Promise.all([
    bankBalance(),
    sumInvoiced(start, end),
    sumBankOutflows(start, end),
    currentClientsPortfolio(),
    projectBucket({ mode: 'onboarding_created', start, end }),
    projectBucket({ mode: 'gestion_started', start, end }),
    projectBucket({ mode: 'finished', start, end }),
    sumMensualidadCobrada(start, end),
    recurringMonthly(start, end),
    buildTimeline(range),
  ])

  return {
    range,
    period_label: label,
    kpis: {
      bank_balance_eur,
      invoiced_eur,
      expenses_eur,
      clients_current: portfolio.count,
      clients_current_setup_eur: portfolio.setup_eur,
      clients_current_monthly_eur: portfolio.monthly_eur,
      projects_created,
      projects_started,
      projects_finished,
      mensualidad_cobrada_eur,
      recurring_expenses_eur,
    },
    timeline,
  }
}
