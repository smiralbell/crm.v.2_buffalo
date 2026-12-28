import { cuandoEs } from './reuniones'
import { MODALIDAD_LABEL, type Fuente, type Preauditoria, type Reunion } from './types'

/** Texto de la preauditoría para WhatsApp y el historial (puro, sin red ni base de datos). */

export const TITULO_NOTA = 'Preauditoría'
export const MAX_PARRAFOS = 4

const urlBuena = (u: string | null | undefined): string | null => {
  try {
    const x = new URL(String(u))
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null
  } catch {
    return null
  }
}

/** Lo que la IA no puede saltarse: 4 párrafos, enlaces de verdad y sin repetir. */
export function limpiarPreauditoria(p: Preauditoria, masFuentes: Fuente[] = []): Preauditoria {
  let parrafos = p.parrafos.flatMap((t) => t.split(/\n{2,}/)).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (parrafos.length > MAX_PARRAFOS) parrafos = [...parrafos.slice(0, MAX_PARRAFOS - 1), parrafos.slice(MAX_PARRAFOS - 1).join(' ')]
  const fuentes = new Map<string, Fuente>()
  for (const f of [...p.fuentes, ...masFuentes]) {
    const url = urlBuena(f.url)
    if (url && !fuentes.has(url)) fuentes.set(url, { titulo: f.titulo?.trim() || new URL(url).hostname, url })
  }
  const areas = new Map<string, Preauditoria['areas'][number]>()
  for (const a of p.areas) {
    const puntos = a.puntos.filter((x) => x.texto.trim()).map((x) => ({ ...x, texto: x.texto.trim(), url: urlBuena(x.url) }))
    if (puntos.length) areas.set(a.clave, { clave: a.clave, puntos: [...(areas.get(a.clave)?.puntos ?? []), ...puntos] })
  }
  return {
    parrafos,
    areas: Array.from(areas.values()),
    web: urlBuena(p.web),
    linkedin: urlBuena(p.linkedin),
    fuentes: Array.from(fuentes.values()).slice(0, 20),
    por_preguntar: p.por_preguntar.map((t) => t.trim()).filter(Boolean).slice(0, 6),
    con_internet: p.con_internet,
  }
}

export function preauditoriaEnTexto(p: Preauditoria): string {
  return [
    ...p.parrafos,
    p.por_preguntar.length ? `Por preguntar:\n${p.por_preguntar.map((q) => `- ${q}`).join('\n')}` : '',
    p.fuentes.length ? `Fuentes:\n${p.fuentes.map((f) => `- ${f.url}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** El WhatsApp de media hora antes: con quién, cuándo, dónde y el contexto en 4 párrafos como mucho. */
export function mensajeAviso(r: Reunion, enlaceSala: string, ahora = new Date()): { asunto: string; texto: string } {
  const quien = r.empresa && r.empresa !== r.nombre ? `${r.nombre} (${r.empresa})` : r.nombre
  const donde = r.modalidad === 'videollamada' ? r.enlace : r.lugar
  const p = r.preauditoria
  const cuerpo = p
    ? p.parrafos
    : [
        r.preauditoria_estado === 'error'
          ? 'No he podido preparar la preauditoría. Ábrela en el CRM para volver a intentarlo.'
          : 'La preauditoría todavía se está preparando: la verás en el enlace en cuanto termine.',
      ]
  return {
    asunto: `Reunión con ${quien}, ${cuandoEs(new Date(r.inicio), ahora)}`,
    texto: [
      `Reunión con ${quien}, ${cuandoEs(new Date(r.inicio), ahora)}.\n${MODALIDAD_LABEL[r.modalidad]}${donde ? `: ${donde}` : ''}`,
      ...cuerpo,
      `Auditoría: ${enlaceSala}`,
    ].join('\n\n'),
  }
}
