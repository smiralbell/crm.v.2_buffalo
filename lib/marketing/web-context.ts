import { rangeLabel } from '@/lib/marketing/date-range'
import type { SearchConsoleData } from '@/lib/marketing/search-console.types'
import type { WebRangeData } from '@/lib/marketing/web-range'

/** Contexto de la web en Markdown (Search Console + formularios y agendas), para pegarlo en Claude. Sin datos personales. */

const n = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: d }))
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim()
const delta = (a: number | null | undefined, b: number | null | undefined) =>
  a == null || b == null || b === 0 ? '' : ` (${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)} % vs periodo anterior)`

export function buildWebContextMarkdown(gsc: SearchConsoleData | null, web: WebRangeData | null, siteLabel: string, generatedAt = new Date()): string {
  const range = gsc?.range ?? web?.range
  const out: string[] = []
  out.push(`# Web · ${siteLabel}${range ? ` · ${rangeLabel(range)}` : ''}`)
  out.push('')
  out.push(
    `Datos del CRM de Buffalo${range ? `. Periodo: ${range.since} a ${range.until} (ambos incluidos)` : ''}. Generado: ${generatedAt.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}.`
  )
  out.push('Webs: buffaloia.com (principal), academy.buffaloia.com (formación) y creative.buffaloia.com (IA generativa). Search Console va 2-3 días por detrás.')
  out.push('')

  out.push('## Resumen')
  out.push('')
  out.push('| Métrica | Valor |')
  out.push('|---|---|')
  if (gsc?.totals) {
    out.push(`| Clics en Google | ${n(gsc.totals.clicks)}${delta(gsc.totals.clicks, gsc.prev?.clicks)} |`)
    out.push(`| Impresiones | ${n(gsc.totals.impressions)}${delta(gsc.totals.impressions, gsc.prev?.impressions)} |`)
    out.push(`| CTR | ${n(gsc.totals.ctr, 1)} % |`)
    out.push(`| Posición media | ${n(gsc.totals.position, 1)} (periodo anterior: ${n(gsc.prev?.position, 1)}) |`)
  } else out.push('| Search Console | sin conectar |')
  if (web) {
    out.push(`| Formularios | ${web.forms} (${web.forms_pending} pendientes de contestar) |`)
    out.push(`| Agendas (Cal.com) | ${web.cal_counts_for_site ? web.cal : 'no se sabe de qué web vienen'} |`)
    const leads = web.forms + (web.cal_counts_for_site ? web.cal : 0)
    if (gsc?.totals?.clicks) out.push(`| Conversión (leads ÷ clics de Google) | ${n((leads / gsc.totals.clicks) * 100, 1)} % |`)
  }
  out.push('')

  if (web?.forms_by_site.length) {
    out.push('## Formularios por web')
    out.push('')
    for (const s of web.forms_by_site) out.push(`- ${s.site}: ${s.n}`)
    out.push('')
  }

  if (gsc?.queries.length) {
    out.push(`## Búsquedas en Google (${gsc.queries.length})`)
    out.push('')
    out.push('| Búsqueda | Clics | Impresiones | CTR | Posición |')
    out.push('|---|---|---|---|---|')
    for (const q of gsc.queries.slice(0, 100)) out.push(`| ${cell(q.query)} | ${n(q.clicks)} | ${n(q.impressions)} | ${n(q.ctr, 1)} % | ${n(q.position, 1)} |`)
    out.push('')
  }
  if (gsc?.pages.length) {
    out.push(`## Páginas (${gsc.pages.length})`)
    out.push('')
    out.push('| Página | Clics | Impresiones | CTR | Posición |')
    out.push('|---|---|---|---|---|')
    for (const p of gsc.pages.slice(0, 100)) out.push(`| ${p.page} | ${n(p.clicks)} | ${n(p.impressions)} | ${n(p.ctr, 1)} % | ${n(p.position, 1)} |`)
    out.push('')
  }
  if (gsc?.daily.length || web?.daily.length) {
    out.push('## Día a día')
    out.push('')
    out.push('| Día | Clics | Impresiones | Posición | Formularios | Agendas |')
    out.push('|---|---|---|---|---|---|')
    const g = new Map((gsc?.daily ?? []).map((d) => [d.date, d]))
    for (const d of web?.daily ?? gsc?.daily.map((x) => ({ date: x.date, form: 0, cal: 0 })) ?? []) {
      const x = g.get(d.date)
      out.push(`| ${d.date} | ${n(x?.clicks)} | ${n(x?.impressions)} | ${n(x?.position, 1)} | ${d.form} | ${d.cal} |`)
    }
    out.push('')
  }
  return out.join('\n')
}
