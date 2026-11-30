import { rangeLabel, type DateRange } from '@/lib/marketing/date-range'
import type { TrendPoint } from '@/lib/marketing/meta-trend'

/**
 * Contexto de Meta Ads en Markdown, para pegarlo en Claude u otro asistente.
 * No incluye email ni teléfono de los leads (datos personales que no hacen falta para analizar).
 */

type Summary = {
  campaigns: number
  spend: number | null
  impressions: number | null
  link_clicks: number | null
  landing_page_views: number | null
  leads_meta: number | null
  crm_leads: number
  cpc: number | null
  cost_per_lead: number | null
}

type Campaign = {
  name: string
  status: string | null
  objective: string | null
  daily_budget: number | null
  lifetime_budget: number | null
  start_time: string | null
  stop_time: string | null
  spend: number | null
  impressions: number | null
  link_clicks: number | null
  landing_page_views: number | null
  leads_meta: number | null
  crm_leads: number
  cpc: number | null
  cost_per_lead: number | null
}

type Lead = {
  created_at: string
  nombre: string | null
  empresa: string | null
  campaign_name: string | null
  adset_name: string | null
  ad_name: string | null
  form_name: string | null
  status: string
  lead_estado: string | null
  answers: { label?: string | null; name?: string | null; value?: string | null; values?: string[] | null }[]
}

const num = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 0 }))
const money = (v: number | null | undefined, cur: string) =>
  v == null ? '—' : `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'USD' ? '$' : '€'}`
const pct = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || !b ? '—' : `${((a / b) * 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`
const cell = (s: string | null | undefined) => (s ? s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim() : '—')

function answerText(a: Lead['answers'][number]) {
  const v = a.value ?? (a.values || []).join(', ')
  return `${cell(a.label || a.name)}: ${cell(v)}`
}

export function buildMetaContextMarkdown(input: {
  range: DateRange
  currency: string
  summary: Summary | null
  campaigns: Campaign[]
  trend: TrendPoint[]
  leads: Lead[]
  generatedAt?: Date
}): string {
  const { range, currency: cur, summary: s, campaigns, trend, leads } = input
  const when = (input.generatedAt || new Date()).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
  const out: string[] = []

  out.push(`# Meta Ads · ${rangeLabel(range)}`)
  out.push('')
  out.push(`Datos del CRM de Buffalo. Periodo: ${range.since} a ${range.until} (ambos incluidos). Generado: ${when}. Moneda: ${cur}.`)
  out.push('')
  out.push('## Resumen')
  out.push('')
  out.push('| Métrica | Valor |')
  out.push('|---|---|')
  out.push(`| Campañas | ${num(s?.campaigns)} |`)
  out.push(`| Gasto | ${money(s?.spend, cur)} |`)
  out.push(`| Impresiones | ${num(s?.impressions)} |`)
  out.push(`| Clics en enlace | ${num(s?.link_clicks)} |`)
  out.push(`| CTR (clics / impresiones) | ${pct(s?.link_clicks, s?.impressions)} |`)
  out.push(`| Visitas a destino | ${num(s?.landing_page_views)} |`)
  out.push(`| Leads (según Meta) | ${num(s?.leads_meta)} |`)
  out.push(`| Leads en el CRM | ${num(s?.crm_leads)} |`)
  out.push(`| CPC | ${money(s?.cpc, cur)} |`)
  out.push(`| Coste por lead (Meta) | ${money(s?.cost_per_lead, cur)} |`)
  out.push('')
  out.push('Notas: «Leads Meta» es lo que cuenta Meta; «Leads CRM» son personas reales que han entrado al CRM por el id de campaña. Pueden no coincidir.')
  out.push('')

  out.push('## Campañas')
  out.push('')
  if (!campaigns.length) out.push('Sin campañas en este periodo.')
  else {
    out.push('| Campaña | Estado | Objetivo | Presupuesto | Fechas | Gasto | Impresiones | Clics | CTR | Visitas | Leads Meta | Leads CRM | CPC | Coste/lead |')
    out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for (const c of campaigns) {
      const budget = c.daily_budget != null ? `${money(c.daily_budget, cur)}/día` : c.lifetime_budget != null ? `${money(c.lifetime_budget, cur)} total` : '—'
      const dates = `${c.start_time?.slice(0, 10) || '—'} → ${c.stop_time?.slice(0, 10) || 'activa'}`
      out.push(
        `| ${cell(c.name)} | ${cell(c.status)} | ${cell(c.objective)} | ${budget} | ${dates} | ${money(c.spend, cur)} | ${num(c.impressions)} | ${num(c.link_clicks)} | ${pct(c.link_clicks, c.impressions)} | ${num(c.landing_page_views)} | ${num(c.leads_meta)} | ${num(c.crm_leads)} | ${money(c.cpc, cur)} | ${money(c.cost_per_lead, cur)} |`
      )
    }
  }
  out.push('')

  out.push('## Evolución diaria (todas las campañas)')
  out.push('')
  const active = trend.filter((p) => (p.spend || 0) > 0 || (p.impressions || 0) > 0)
  if (!active.length) out.push('Sin actividad diaria.')
  else {
    out.push('| Día | Gasto | Impresiones | Clics | Visitas | Leads Meta | CPC | Coste/lead |')
    out.push('|---|---|---|---|---|---|---|---|')
    for (const p of trend) {
      out.push(
        `| ${p.date} | ${money(p.spend, cur)} | ${num(p.impressions)} | ${num(p.link_clicks)} | ${num(p.landing_page_views)} | ${num(p.leads_meta)} | ${money(p.cpc, cur)} | ${money(p.cost_per_lead, cur)} |`
      )
    }
  }
  out.push('')

  out.push(`## Leads de Meta (${leads.length})`)
  out.push('')
  if (!leads.length) out.push('Ningún lead de formularios de Meta en este periodo.')
  else {
    out.push('Sin email ni teléfono a propósito.')
    out.push('')
    for (const l of leads) {
      const head = `- **${cell(l.nombre) === '—' ? 'Sin nombre' : cell(l.nombre)}**${l.empresa ? ` (${cell(l.empresa)})` : ''} · ${l.created_at.slice(0, 10)} · estado CRM: ${cell(l.lead_estado)} · entrada: ${cell(l.status)}`
      out.push(head)
      const origin = [l.campaign_name && `campaña ${cell(l.campaign_name)}`, l.adset_name && `conjunto ${cell(l.adset_name)}`, l.ad_name && `anuncio ${cell(l.ad_name)}`, l.form_name && `formulario ${cell(l.form_name)}`]
        .filter(Boolean)
        .join(' · ')
      if (origin) out.push(`  - ${origin}`)
      const answers = (l.answers || []).filter((a) => !/mail|phone|tel[eé]fono|m[oó]vil/i.test(`${a.label || ''} ${a.name || ''}`))
      if (answers.length) out.push(`  - Respuestas: ${answers.map(answerText).join(' · ')}`)
    }
  }
  out.push('')
  return out.join('\n')
}
