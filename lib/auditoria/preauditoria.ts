import { z } from 'zod'
import { query } from '@/lib/db'
import { createActivity } from '@/lib/crm/activities'
import { collectLeadContext, contextToMarkdown, type LeadContext } from '@/lib/leads/context-sources'
import { dominioDeCorreo } from '@/lib/retencion/marca'
import { fallaPorInternet, iaJson } from './ia'
import { limpiarPreauditoria, preauditoriaEnTexto, TITULO_NOTA } from './preauditoria-texto'
import { fallarPreauditoria, guardarPreauditoria, reservarPreauditoria } from './store'
import { AREAS_PREAUDITORIA, type Fuente, type Preauditoria, type Reunion } from './types'
import { leerWeb, websEnTexto, type WebLeida } from './web'

/**
 * Preauditoría: antes de la primera reunión se investiga al lead con lo que ya sabe el CRM,
 * su web y lo público de internet, y se resume en 4 párrafos como mucho.
 */

const CLAVES = AREAS_PREAUDITORIA.map((a) => a.clave) as [string, ...string[]]

const Esquema = z.object({
  parrafos: z.array(z.string()).min(1),
  areas: z
    .array(
      z.object({
        clave: z.enum(CLAVES).catch('empresa'),
        puntos: z
          .array(
            z.object({
              texto: z.string(),
              certeza: z.enum(['confirmado', 'deducido']).catch('deducido'),
              url: z.string().nullish().transform((v) => v || null),
            })
          )
          .default([]),
      })
    )
    .default([]),
  web: z.string().nullish().transform((v) => v || null),
  linkedin: z.string().nullish().transform((v) => v || null),
  fuentes: z.array(z.object({ titulo: z.string().default(''), url: z.string() })).default([]),
  por_preguntar: z.array(z.string()).default([]),
})

const SISTEMA = `Preparas a Buffalo AI (agencia española de automatización e inteligencia artificial para pymes) para la PRIMERA reunión con un posible cliente. Escribes en español de España, claro y directo, con tildes.

Investigas estas áreas:
- origen: de dónde viene el contacto, recomendaciones, campañas, formularios, conversaciones y quién lo ha contactado.
- empresa: qué hace, dónde está, tamaño, sector, modelo de negocio y mercado.
- web: servicios, catálogo, formularios, canales de contacto y cómo venden por la web.
- producto: qué venden, cómo lo venden, cómo se contrata, cómo se entrega y qué pasa después de la venta.
- departamentos: qué áreas tienen y quién lleva cada una, si se sabe.
- tecnologia: programas y herramientas que usan (web, tienda, CRM, reservas, facturación…).
- procesos: cómo trabajan por dentro.
- oportunidades: automatizaciones, mejoras e IA que les podrían servir, concretas para ESTA empresa.

Reglas:
- «confirmado» solo si lo dice una fuente que has leído (pon su url, o null si es del CRM). Lo que supones por el sector es «deducido» y se escribe como suposición.
- No inventes nada: ni cifras, ni nombres, ni programas. Si no estás seguro de que una web o un perfil sea de esta empresa (nombre parecido, otra ciudad), no lo uses.
- Lo que no se sepa y convenga saber va en por_preguntar (máximo 6, como preguntas naturales para la reunión).
- LinkedIn: usa solo lo que salga en los resultados del buscador; no intentes abrir linkedin.com.
- parrafos: MÁXIMO 4, cada uno de 2 a 4 frases, sin títulos ni listas ni enlaces. 1) quién es y de dónde viene; 2) qué vende y cómo; 3) cómo trabajan y con qué herramientas; 4) dónde puede ayudar Buffalo. Deben leerse en un minuto por WhatsApp.

JSON: {"parrafos":["…"],"areas":[{"clave":"origen|empresa|web|producto|departamentos|tecnologia|procesos|oportunidades","puntos":[{"texto":"…","certeza":"confirmado|deducido","url":"https://… o null"}]}],"web":"https://… o null","linkedin":"https://… o null","fuentes":[{"titulo":"…","url":"https://…"}],"por_preguntar":["…"]}`

function sinPreauditorias(ctx: LeadContext): LeadContext {
  return { ...ctx, sources: ctx.sources.map((s) => ({ ...s, items: s.items.filter((i) => !i.title.startsWith(TITULO_NOTA)) })) }
}

async function buscarWeb(ctx: LeadContext, markdown: string): Promise<WebLeida | null> {
  const candidatos = [
    ...[ctx.lead.email, ...ctx.lead.emails_extra].map(dominioDeCorreo),
    ...websEnTexto(markdown),
  ].filter((d): d is string => Boolean(d))
  for (const d of Array.from(new Set(candidatos)).slice(0, 3)) {
    const web = await leerWeb(d)
    if (web) return web
  }
  return null
}

export async function investigar(r: Reunion): Promise<Preauditoria> {
  const ctx = await collectLeadContext(r.lead_id, { includePrices: false })
  if (!ctx) throw new Error('El lead ya no existe')
  const md = contextToMarkdown(sinPreauditorias(ctx), { maxBodyChars: 2500 }).slice(0, 24_000)
  const web = await buscarWeb(ctx, md)
  const user = [
    `Reunión: ${r.titulo}${r.lugar ? ` · Lugar: ${r.lugar}` : ''}`,
    `\n<crm>\n${md}\n</crm>`,
    web
      ? `\n<web dominio="${web.dominio}">\nHerramientas detectadas en el código de la web: ${web.tecnologias.join(', ') || 'ninguna reconocible'}\n${web.paginas
          .map((p) => `--- ${p.url}\n${p.texto}`)
          .join('\n')
          .slice(0, 26_000)}\n</web>`
      : '\nNo se ha encontrado su web a partir del correo ni de sus mensajes: búscala.',
    r.linkedin_texto ? `\n<linkedin pegado_por="el equipo">\n${r.linkedin_texto.slice(0, 12_000)}\n</linkedin>` : '',
  ].join('\n')

  const pedir = (internet: boolean) =>
    iaJson({
      system: SISTEMA,
      user: internet
        ? `${user}\n\nBusca en internet lo que falte: la empresa (nombre + ciudad), su LinkedIn de empresa y el de la persona, noticias, reseñas y herramientas que usen.`
        : `${user}\n\nNo tienes acceso a internet: usa solo lo de arriba.`,
      schema: Esquema,
      internet,
    })

  let conInternet = true
  let res: Awaited<ReturnType<typeof pedir>>
  try {
    res = await pedir(true)
  } catch (e) {
    if (!fallaPorInternet(e)) throw e
    console.warn('[auditorias] sin internet', e instanceof Error ? e.message : e)
    conInternet = false
    res = await pedir(false)
  }
  const leidas: Fuente[] = web ? web.paginas.map((p) => ({ titulo: p.url.replace(/^https:\/\//, ''), url: p.url })) : []
  return limpiarPreauditoria({ ...(res.datos as Preauditoria), web: res.datos.web || (web ? `https://${web.dominio}` : null), con_internet: conInternet }, [
    ...leidas,
    ...res.citas,
  ])
}

/** Queda en el historial del lead; si se vuelve a investigar, se actualiza la misma nota. */
async function apuntarEnHistorial(r: Reunion, p: Preauditoria): Promise<void> {
  if (!r.contact_id) return
  const body = preauditoriaEnTexto(p)
  const { rowCount } = await query(
    `UPDATE crm_activities SET body = $2, updated_at = NOW()
      WHERE contact_id = $1 AND kind = 'note' AND meta->>'source' = 'preauditoria' AND meta->>'meeting_id' = $3`,
    [r.contact_id, body, r.id]
  )
  if (rowCount) return
  await createActivity({
    contactId: r.contact_id,
    leadId: r.lead_id,
    kind: 'note',
    title: `${TITULO_NOTA} · ${r.titulo}`.slice(0, 200),
    body,
    meta: { source: 'preauditoria', meeting_id: r.id },
    createdBy: 'Preauditoría automática',
  })
}

/** Hace la siguiente investigación pendiente, o la de una reunión concreta. false si no había nada que hacer. */
export async function investigarSiguiente(id?: string): Promise<boolean> {
  const r = await reservarPreauditoria(id)
  if (!r) return false
  try {
    const p = await investigar(r)
    await guardarPreauditoria(r.id, p)
    await apuntarEnHistorial(r, p).catch((e) => console.warn('[auditorias] historial', e instanceof Error ? e.message : e))
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.warn('[auditorias] preauditoría', r.id, msg)
    await fallarPreauditoria(r.id, msg)
  }
  return true
}
