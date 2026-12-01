import type { TrendMetricDef } from '@/lib/marketing/trend'

/** Panel general: evolución de inversión, leads, reuniones, clientes y lo cobrado en las fechas elegidas. */
export const OVERVIEW_TREND_METRICS: TrendMetricDef[] = [
  { id: 'spend', label: 'Inversión', color: '#0f766e', money: true, tip: 'Gasto en los canales de marketing: anuncios, email, comisiones de cold calling y pagos del banco asociados a un canal.' },
  { id: 'leads', label: 'Leads', color: '#2563eb', tip: 'Leads creados en estas fechas, de todos los canales.' },
  { id: 'clients', label: 'Clientes', color: '#ea580c', tip: 'Leads de estas fechas que ya son clientes (tienen proyecto o han pagado).' },
  { id: 'meetings', label: 'Reuniones', color: '#7c3aed', tip: 'Reuniones ya celebradas en estas fechas.' },
  { id: 'won', label: 'Cobrado', color: '#65a30d', money: true, tip: '1ª factura cobrada de los clientes nuevos de estas fechas.' },
  { id: 'cpl', label: 'Coste / lead', color: '#db2777', money: true, derived: true, tip: 'Inversión ÷ leads, en los canales con gasto.' },
  { id: 'cac', label: 'Coste / cliente', color: '#b45309', money: true, derived: true, tip: 'Inversión ÷ clientes nuevos, en los canales con gasto.' },
  { id: 'roi', label: 'Retorno', color: '#111827', percent: true, derived: true, tip: '(Cobrado − invertido) ÷ invertido. Lo más reciente suele salir bajo: los clientes tardan en pagar.' },
]

export type OverviewTrendBucket = 'day' | 'week' | 'month'

export type OverviewTrendPoint = {
  date: string
  spend: number
  leads: number
  clients: number
  meetings: number
  won: number
  cpl: number | null
  cac: number | null
  roi: number | null
}
