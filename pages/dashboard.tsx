import { GetServerSideProps } from 'next'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { useState } from 'react'
import { requireAuth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import Layout from '@/components/Layout'
import AnnualGoalCard from '@/components/finances/AnnualGoalCard'
import { buildAnnualGoalDetail } from '@/lib/finance/kpi-details'
import type { AnnualGoalDetail } from '@/lib/finance/types'
import { ArrowRight, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getAnnualRevenueTarget } from '@/lib/finance/annual-target'
import { sumBankCobros, sumBankCobrosYtd, sumOutstandingInvoices } from '@/lib/finance/bank-cobros'
import { CLIENT_INVOICE_WHERE } from '@/lib/invoices/developer-meta'
import TeamGoals from '@/components/objetivos/TeamGoals'
import DashboardTutorial from '@/components/crm/DashboardTutorial'

// Recharts — client-side only
const RevenueChart = dynamic(() => import('@/components/Dashboard/RevenueChart'), { ssr: false })
const LeadsAnalyticsPanel = dynamic(() => import('@/components/leads/LeadsAnalyticsPanel'), {
  ssr: false,
  loading: () => (
    <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="h-6 w-48 animate-pulse rounded bg-muted" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
        ))}
      </div>
    </div>
  ),
})
const FinanceAnalyticsPanel = dynamic(() => import('@/components/finance/FinanceAnalyticsPanel'), {
  ssr: false,
  loading: () => (
    <div className="rounded-2xl border border-border bg-card p-5 h-40 animate-pulse" />
  ),
})

// ── Types ──────────────────────────────────────────────────────────────
interface StageRow  { stage: string; count: number; amount: number }
interface MonthRow  { month: string; revenue: number }

interface DashboardProps {
  annualGoal: AnnualGoalDetail
  pipelineStages: StageRow[]
  monthlyRevenue:  MonthRow[]
}

// ── Config ─────────────────────────────────────────────────────────────
const fmt = (v: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v)

const STAGE_COLORS: Record<string, string> = {
  'LEAD':              '#6B7280',
  'CONTACTO':          '#3B82F6',
  'REUNIÓN':           '#8B5CF6',
  'PROPUESTA ENVIADA': '#F59E0B',
  'NEGOCIANDO':        '#F97316',
  'CONTRATO FIRMADO':  '#10B981',
  'FACTURA EMITIDA':   '#06B6D4',
  'ONBOARDING':        '#6366F1',
  'EN DESARROLLO':     '#2563EB',
  'ACTIVO':            '#22C55E',
  'REMARKETING':       '#EC4899',
}

// ── Server-side data ───────────────────────────────────────────────────
export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    await requireAuth(context)

    const now = new Date()
    const y   = now.getFullYear()
    const m   = now.getMonth()

    const startThisMonth = new Date(y, m, 1)
    const endThisMonth   = new Date(y, m + 1, 0, 23, 59, 59, 999)
    const sixMonthsAgo   = new Date(y, m - 5, 1)

    // ── Objetivo anual ────────────────────────────────────────────────
    const [collectedYTD, collectedThisMonth, annualTarget, outstanding] = await Promise.all([
      sumBankCobrosYtd(now),
      sumBankCobros(startThisMonth, endThisMonth),
      getAnnualRevenueTarget(),
      sumOutstandingInvoices(),
    ])
    const annualGoal = buildAnnualGoalDetail({
      ytdInvoiced: collectedYTD,
      invoiced_this_month: collectedThisMonth,
      now,
      target: annualTarget,
      pending_invoices_total: outstanding.total,
      pending_invoices_count: outstanding.count,
    })
    if (collectedYTD >= annualTarget) {
      const { scheduleAnnualGoalCheck } = await import('@/lib/finance/annual-target-alert')
      scheduleAnnualGoalCheck({ ytd: collectedYTD, target: annualTarget, now })
    }

    // ── Pipeline ──────────────────────────────────────────────────────
    const allCards = await prisma.pipelineCard.findMany({
      where: { deleted_at: null },
      select: { stage: true, amount: true },
    })

    const stageMap: Record<string, { count: number; amount: number }> = {}

    allCards.forEach(c => {
      const s = c.stage
      if (!stageMap[s]) stageMap[s] = { count: 0, amount: 0 }
      stageMap[s].count++
      stageMap[s].amount += c.amount ? Number(c.amount) : 0
    })

    const stageOrder = ['LEAD','CONTACTO','REUNIÓN','PROPUESTA ENVIADA','NEGOCIANDO','CONTRATO FIRMADO','FACTURA EMITIDA','ONBOARDING','EN DESARROLLO','ACTIVO','REMARKETING']
    const pipelineStages: StageRow[] = stageOrder
      .filter(s => stageMap[s])
      .map(s => ({ stage: s, count: stageMap[s].count, amount: stageMap[s].amount }))

    // ── Monthly revenue (last 6 months) ───────────────────────────────
    const invoicesForChart = await prisma.invoice.findMany({
      where: { deleted_at: null, issue_date: { gte: sixMonthsAgo }, ...CLIENT_INVOICE_WHERE },
      select: { issue_date: true, total: true },
    })

    const monthRevMap: Record<string, number> = {}
    for (let i = 5; i >= 0; i--) {
      const d   = new Date(y, m - i, 1)
      const key = d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' })
      monthRevMap[key] = 0
    }
    invoicesForChart.forEach(inv => {
      const key = inv.issue_date.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' })
      if (key in monthRevMap) monthRevMap[key] += Number(inv.total)
    })
    const monthlyRevenue: MonthRow[] = Object.entries(monthRevMap).map(([month, revenue]) => ({ month, revenue }))

    return {
      props: {
        annualGoal,
        pipelineStages,
        monthlyRevenue,
      },
    }
  } catch (error) {
    if (error instanceof Error && ['No session','Invalid session','Expired session','Invalid token'].includes(error.message)) {
      return { redirect: { destination: '/login', permanent: false } }
    }
    console.error('Dashboard error:', error)
    const annualGoal = buildAnnualGoalDetail({ ytdInvoiced: 0, invoiced_this_month: 0 })
    return {
      props: {
        annualGoal,
        pipelineStages: [], monthlyRevenue: [],
      },
    }
  }
}

// ══════════════════════════════════════════════════════════════════════
export default function Dashboard({
  annualGoal,
  pipelineStages,
  monthlyRevenue,
}: DashboardProps) {
  const router = useRouter()
  const [creatingGoal, setCreatingGoal] = useState(false)
  const maxCount   = Math.max(...pipelineStages.map(s => s.count), 1)

  return (
    <Layout>
      <div className="space-y-6">
        {/* ── Objetivo anual (mismo componente y datos que Finanzas) ── */}
        <AnnualGoalCard
          goal={annualGoal}
          href="/finances#objetivo-anual"
          editable
          onTargetSaved={async () => {
            await router.replace(router.asPath, undefined, { scroll: false })
          }}
          actions={
            <>
              <Button type="button" variant="outline" size="sm" className="h-9 w-9 rounded-xl p-0" title="Nuevo objetivo del equipo" aria-label="Nuevo objetivo del equipo" onClick={() => setCreatingGoal(true)}>
                <Plus className="h-4 w-4" />
              </Button>
              <DashboardTutorial />
            </>
          }
        />

        {/* ── Objetivos del equipo ── */}
        <TeamGoals creating={creatingGoal} onCreatingChange={setCreatingGoal} />

        {/* ── Analítica financiera ── */}
        <div id="finance-analytics">
          <FinanceAnalyticsPanel />
        </div>

        {/* ── Analítica de leads ── */}
        <div id="leads-analytics">
          <LeadsAnalyticsPanel />
        </div>

        {/* ── Gráfico + Embudo ── */}
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">

          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-sm font-semibold text-foreground">Facturación mensual (6 meses)</h2>
              <Link href="/invoices" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors">
                Ver facturas <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <RevenueChart data={monthlyRevenue} />
          </div>

          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-sm font-semibold text-foreground">Embudo de ventas</h2>
              <Link href="/pipelines" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors">
                Abrir pipeline <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            {pipelineStages.length === 0 ? (
              <div className="h-48 flex flex-col items-center justify-center gap-2">
                <p className="text-sm text-muted-foreground">Sin datos de pipeline todavía</p>
                <Link href="/pipelines" className="text-xs text-muted-foreground hover:text-foreground underline transition-colors">Ir al pipeline →</Link>
              </div>
            ) : (
              <div className="space-y-2">
                {pipelineStages.map(s => {
                  const color    = STAGE_COLORS[s.stage] || '#6B7280'
                  const widthPct = Math.max(4, Math.round((s.count / maxCount) * 100))
                  return (
                    <div key={s.stage} className="flex items-center gap-3">
                      <div className="w-28 sm:w-36 flex-shrink-0 text-[11px] font-semibold text-muted-foreground truncate">{s.stage}</div>
                      <div className="flex-1 bg-muted rounded-full h-4 overflow-hidden">
                        <div
                          className="h-full rounded-full flex items-center justify-end pr-2 transition-all"
                          style={{ width: `${widthPct}%`, backgroundColor: color }}
                        >
                          {s.count >= 2 && (
                            <span className="text-[9px] font-bold text-white leading-none">{s.count}</span>
                          )}
                        </div>
                      </div>
                      <div className="w-6 flex-shrink-0 text-center">
                        <span className="text-xs font-bold text-foreground">{s.count}</span>
                      </div>
                      <div className="w-16 sm:w-20 flex-shrink-0 text-right text-[11px] font-medium text-muted-foreground tabular-nums">
                        {s.amount > 0 ? fmt(s.amount) : ''}
                      </div>
                    </div>
                  )
                })}
                <div className="flex items-center justify-end gap-1 pt-1 text-[10px] text-muted-foreground/70">
                  <span>nº tarjetas · importe estimado</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Acciones rápidas ── */}
        <div className="rounded-2xl border border-border bg-card/80 px-5 py-5 text-center">
          <p className="text-xs font-medium text-muted-foreground mb-4">Acciones rápidas</p>
          <div className="flex flex-wrap justify-center gap-2">
            {[
              { label: 'Nueva factura',       href: '/invoices/new' },
              { label: 'Nuevo lead',          href: '/leads' },
              { label: 'Ver pipeline',        href: '/pipelines' },
              { label: 'Finanzas',            href: '/finances' },
            ].map(a => (
              <Link
                key={a.href}
                href={a.href}
                className="flex items-center gap-1.5 px-4 h-9 rounded-xl bg-card border border-border text-xs font-medium text-foreground/80 hover:border-foreground/20 hover:shadow-sm transition-all"
              >
                {a.label}
              </Link>
            ))}
          </div>
        </div>

      </div>
    </Layout>
  )
}
