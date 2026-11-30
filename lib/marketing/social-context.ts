import { rangeLabel } from '@/lib/marketing/date-range'
import { interactions, networkLabel, type InsightRow, type SocialData } from '@/lib/marketing/social.types'

/**
 * Contexto de redes sociales en Markdown, para pegarlo en Claude u otro asistente.
 * De los leads solo va nombre, empresa, canal y estado (sin email ni teléfono).
 */

const n = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 1 }))
const cell = (s: string | null | undefined) => (s ? s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim() : '—')
const pct = (a: number, b: number | null | undefined) => (!b ? '—' : `${((a / b) * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`)

function insights(title: string, rows: InsightRow[]): string[] {
  if (!rows.length) return []
  return [
    `### ${title}`,
    '',
    '| Grupo | Piezas | Vistas medias | Frente a la media |',
    '|---|---|---|---|',
    ...rows.map((r) => `| ${cell(r.label)} | ${r.piezas} | ${n(r.vistas_media)} | ${r.ratio == null ? '—' : `${n(r.ratio)}x`} |`),
    '',
  ]
}

export function buildSocialContextMarkdown(d: SocialData, generatedAt = new Date()): string {
  const scope = d.red ? networkLabel(d.red) : 'todas las redes'
  const k = d.kpis
  const out: string[] = []
  out.push(`# Redes sociales · ${scope} · ${rangeLabel(d.range)}`)
  out.push('')
  out.push(
    `Datos del CRM de Buffalo. Periodo: ${d.range.since} a ${d.range.until} (ambos incluidos). Generado: ${generatedAt.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}.`
  )
  out.push('Las cifras de cada publicación son las acumuladas hasta hoy. Las piezas se cuentan en el día en que se publicaron.')
  out.push('')
  out.push('## Resumen')
  out.push('')
  out.push('| Métrica | Valor |')
  out.push('|---|---|')
  out.push(`| Piezas publicadas | ${k.publicadas} |`)
  out.push(`| Visualizaciones | ${n(k.vistas)} (periodo anterior igual de largo: ${n(k.vistas_prev)}) |`)
  out.push(`| Alcance | ${n(k.alcance)} |`)
  out.push(`| Interacciones | ${n(k.interacciones)} |`)
  out.push(`| Tasa de interacción | ${k.engagement_pct == null ? '—' : `${n(k.engagement_pct)} %`} |`)
  out.push(`| Guardados | ${n(k.guardados)} |`)
  out.push(`| Compartidos | ${n(k.compartidos)} |`)
  out.push(`| Seguidores | ${n(k.seguidores)} (nuevos en el periodo: ${n(k.seguidores_nuevos)}) |`)
  out.push(`| Leads | ${k.leads} (${k.reuniones} en reunión) |`)
  out.push('')

  if (!d.red && d.redes.length) {
    out.push('## Por red')
    out.push('')
    out.push('| Red | Cuenta | Piezas | Vistas | Interacciones | Se ve (% del vídeo) | Seguidores nuevos | Leads |')
    out.push('|---|---|---|---|---|---|---|---|')
    for (const r of d.redes) out.push(`| ${r.label} | ${cell(r.account)} | ${r.piezas} | ${n(r.vistas)} | ${n(r.interacciones)} | ${r.retencion_pct == null ? '—' : `${n(r.retencion_pct)} %`} | ${n(r.seguidores_nuevos)} | ${r.leads} |`)
    out.push('')
  }

  out.push(`## Publicaciones (${d.posts.length})`)
  out.push('')
  if (!d.posts.length) out.push('Sin publicaciones en estas fechas.')
  else {
    out.push('| Fecha | Red | Formato | Pilar | Texto | Vistas | Alcance | Me gusta | Coment. | Compart. | Guard. | Interacción | Tiempo visto | Enlace |')
    out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
    for (const p of d.posts) {
      const texto = cell(p.titulo_plan || (p.texto || '').split('\n')[0]).slice(0, 120)
      out.push(
        `| ${p.published_at.slice(0, 10)} | ${networkLabel(p.network)} | ${p.formato} | ${cell(p.pilar)} | ${texto} | ${n(p.vistas)} | ${n(p.alcance)} | ${n(p.me_gusta)} | ${n(p.comentarios)} | ${n(p.compartidos)} | ${n(p.guardados)} | ${pct(interactions(p), p.alcance ?? p.vistas)} | ${p.tiempo_medio_s == null ? '—' : `${n(p.tiempo_medio_s)} s`} | ${p.url || '—'} |`
      )
    }
  }
  out.push('')

  out.push('## Qué funciona')
  out.push('')
  out.push(...insights('Por formato', d.por_formato))
  out.push(...insights('Por día de publicación', d.por_dia))
  out.push(...insights('Por hora de publicación (Madrid)', d.por_hora))
  out.push(...insights('Por pilar del calendario', d.por_pilar))
  out.push(...insights('Vídeos por duración', d.por_duracion))

  const segs = d.accounts.filter((a) => a.seguidores_nuevos != null || a.seguidores != null)
  if (segs.length) {
    out.push('## Seguidores por día')
    out.push('')
    out.push('| Día | Red | Seguidores | Nuevos |')
    out.push('|---|---|---|---|')
    for (const a of segs) out.push(`| ${a.fecha} | ${networkLabel(a.network)} | ${n(a.seguidores)} | ${n(a.seguidores_nuevos)} |`)
    out.push('')
  }

  out.push(`## Leads (${d.lead_items.length})`)
  out.push('')
  if (!d.lead_items.length) out.push('Ningún lead por estos canales en estas fechas.')
  else for (const l of d.lead_items) out.push(`- **${cell(l.name)}**${l.empresa ? ` (${cell(l.empresa)})` : ''} · ${l.created_at.slice(0, 10)} · ${l.channel_label}${l.reunion ? ' · en reunión' : ''}${l.estado ? ` · estado: ${l.estado}` : ''}`)
  out.push('')

  if (d.plan.length) {
    out.push('## Calendario (Planificación)')
    out.push('')
    for (const p of d.plan) out.push(`- ${p.fecha} · ${networkLabel(p.canal)} · ${p.formato} · ${cell(p.titulo)} · ${p.situacion}${p.post ? ` · ${n(p.post.vistas)} vistas` : ''}`)
    out.push('')
  }
  if (d.alerts.length) {
    out.push('## Avisos')
    out.push('')
    for (const a of d.alerts) out.push(`- ${a.text}`)
    out.push('')
  }
  return out.join('\n')
}
