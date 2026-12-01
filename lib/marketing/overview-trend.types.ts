import type { TrendMetricDef } from '@/lib/marketing/trend'

/** Panel general: evolución mes a mes de inversión, leads, reuniones, clientes y lo cobrado. */
export const OVERVIEW_TREND_METRICS: TrendMetricDef[] = [
  { id: 'spend', label: 'Inversión', color: '#0f766e', money: true, tip: 'Gasto en captación del mes: anuncios, email, comisiones de cold calling y pagos asociados.' },
  { id: 'leads', label: 'Leads', color: '#2563eb', tip: 'Leads creados en el mes, de todos los canales.' },
  { id: 'clients', label: 'Clientes', color: '#ea580c', tip: 'Leads del mes que ya han pagado la 1ª factura.' },
  { id: 'meetings', label: 'Reuniones', color: '#7c3aed', tip: 'Reuniones ya celebradas en el mes.' },
  { id: 'won', label: 'Cobrado', color: '#65a30d', money: true, tip: '1ª factura cobrada de los clientes nuevos del mes.' },
  { id: 'cpl', label: 'Coste / lead', color: '#db2777', money: true, derived: true, tip: 'Inversión ÷ leads, en los canales con gasto.' },
  { id: 'cac', label: 'Coste / cliente', color: '#b45309', money: true, derived: true, tip: 'Inversión ÷ clientes nuevos, en los canales con gasto.' },
  { id: 'roi', label: 'Retorno', color: '#111827', percent: true, derived: true, tip: '(Cobrado − invertido) ÷ invertido. El mes en curso suele salir bajo: los clientes tardan en pagar.' },
]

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
