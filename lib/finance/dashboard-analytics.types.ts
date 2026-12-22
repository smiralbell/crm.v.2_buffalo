export type ProjectMoneyBucket = {
  count: number
  setup_eur: number
  monthly_eur: number
}

export type FinanceMonthPoint = {
  period: string
  label: string
  invoiced_eur: number
  collected_eur: number
  expenses_eur: number
  mensualidad_eur: number
}

export type FinanceDashboardAnalytics = {
  range: { since: string; until: string }
  period_label: string
  kpis: {
    bank_balance_eur: number
    invoiced_eur: number
    expenses_eur: number
    clients_current: number
    clients_current_setup_eur: number
    clients_current_monthly_eur: number
    projects_created: ProjectMoneyBucket
    projects_started: ProjectMoneyBucket
    projects_finished: ProjectMoneyBucket
    mensualidad_cobrada_eur: number
    recurring_expenses_eur: number
  }
  timeline: FinanceMonthPoint[]
}
