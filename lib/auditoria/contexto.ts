import { query } from '@/lib/db'
import { INTERNAL_PROJECT_ID } from '@/lib/gestion-proyecto/internal-project'
import { nombresDe, type Ficha } from './ficha'
import type { Segmento } from './segmentos'

/** Contexto que comparten la evaluación de viabilidad y el cierre. */

/** La conversación en texto. Si no cabe, se quedan las partes que rodean a `centro` y el final. */
export function conversacionEnTexto(segs: Segmento[], ficha: Ficha, max: number, centro: number[] = []): string {
  const nombres = nombresDe(ficha)
  const lineas = segs.map((s) => `[#${s.id}] ${nombres[s.hablante] || s.hablante}: ${s.texto}`)
  let total = lineas.reduce((n, l) => n + l.length + 1, 0)
  if (total <= max) return lineas.join('\n')
  const focos = segs.flatMap((s, i) => (centro.includes(s.id) ? [i] : []))
  // Primero se quita lo que queda más lejos de lo que importa
  const distancia = (i: number) => Math.min(lineas.length - 1 - i, ...focos.map((f) => Math.abs(f - i)))
  const orden = lineas.map((_, i) => i).sort((a, b) => distancia(b) - distancia(a))
  const fuera = new Set<number>()
  for (const i of orden) {
    if (total <= max) break
    fuera.add(i)
    total -= lineas[i].length + 1
  }
  return lineas.map((l, i) => (fuera.has(i) ? (fuera.has(i - 1) ? '' : '[…]') : l)).filter(Boolean).join('\n')
}

export type ProyectoNuestro = { id: string; nombre: string; detalle: string }

const SERVICIO: Record<string, string> = {
  voice_agent: 'agente de voz',
  text_agent: 'agente de chat',
  dashboard_app: 'panel o aplicación',
  automation: 'automatización',
  lead_gen: 'captación de leads',
  geo_seo: 'GEO y SEO',
}

/** Proyectos que ha hecho Buffalo, sin importes: sirven de referencia técnica. */
export async function proyectosNuestros(): Promise<ProyectoNuestro[]> {
  try {
    const { rows } = await query<{ id: string; name: string; service_type: string; status: string; extras: string | null; pide: string | null }>(
      `SELECT p.id::text, p.name, p.service_type, p.status,
              CONCAT_WS(', ', CASE WHEN p.has_voz THEN 'voz' END, CASE WHEN p.has_chat THEN 'chat' END, CASE WHEN p.has_dash THEN 'panel' END,
                CASE WHEN p.addon_whatsapp THEN 'WhatsApp' END, CASE WHEN p.addon_crm_integration THEN 'conexión con su CRM' END, CASE WHEN p.addon_outbound THEN 'llamadas salientes' END,
                CASE WHEN p.addon_web_widget THEN 'chat en la web' END, CASE WHEN p.addon_transcription THEN 'transcripción' END) AS extras,
              (SELECT STRING_AGG(d->>'texto', '; ') FROM auditoria_reuniones r, jsonb_array_elements(r.ficha->'datos') d
                WHERE r.lead_id = p.lead_id AND jsonb_typeof(r.ficha->'datos') = 'array' AND d->>'tipo' IN ('funcionalidad', 'herramienta', 'proceso') AND COALESCE(d->>'quitado', 'false') <> 'true') AS pide
         FROM proyectos p WHERE p.id <> $1::uuid ORDER BY p.created_at DESC LIMIT 80`,
      [INTERNAL_PROJECT_ID]
    )
    return rows.map((p) => ({
      id: p.id,
      nombre: p.name,
      detalle: [SERVICIO[p.service_type] || p.service_type, p.extras, p.status === 'active' ? 'en producción' : p.status === 'done' ? 'terminado' : '', p.pide ? `Se hizo para: ${p.pide.slice(0, 500)}` : ''].filter(Boolean).join('. '),
    }))
  } catch (e) {
    console.warn('[auditorias] proyectos', e instanceof Error ? e.message : e)
    return []
  }
}
