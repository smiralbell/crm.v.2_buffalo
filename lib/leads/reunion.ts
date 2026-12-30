/**
 * Una reunión apuntada en el historial del lead (crm_activities, kind 'meeting').
 * Puede tener notas y varias grabaciones, cada una con su transcripción.
 * Sin dependencias de servidor: lo usan también las pantallas.
 */

export type Grabacion = { id: string; nombre: string; inicio: string; segundos: number; texto: string; /** Último trozo guardado: si se reenvía, no se repite */ trozo: number }

export type Reunion = {
  titulo: string
  fecha: string
  presencial: boolean
  notas: string
  resumen: string
  grabaciones: Grabacion[]
}

export type TrozoGrabado = { grabacion: string; nombre?: string; inicio: string; n: number; segundos: number; texto: string }

type Fila = { title: string; body?: string | null; meta?: Record<string, unknown> | null; created_at?: string }

/** Las de Fireflies y las auditorías se mantienen desde su sitio, no desde aquí. */
export function esReunionPropia(kind: string, meta: Record<string, unknown> | null | undefined): boolean {
  return kind === 'meeting' && !meta?.source && !meta?.meeting_recording_id
}

const texto = (v: unknown) => (typeof v === 'string' ? v : '')

export function leerReunion(f: Fila): Reunion {
  const m = f.meta ?? {}
  const fecha = texto(m.fecha) || f.created_at || new Date(0).toISOString()
  const base = { titulo: f.title, fecha, presencial: m.presencial !== false }
  if (Array.isArray(m.grabaciones)) {
    return { ...base, notas: texto(m.notas), resumen: texto(m.resumen), grabaciones: m.grabaciones as Grabacion[] }
  }
  // Las de antes solo guardaban el texto ya montado
  const cuerpo = f.body ?? ''
  const corte = cuerpo.search(/(^|\n)Transcripción:\n/)
  const arriba = (corte >= 0 ? cuerpo.slice(0, corte) : cuerpo).trim()
  const dicho = corte >= 0 ? cuerpo.slice(corte).replace(/^\n?Transcripción:\n/, '').trim() : ''
  if (!dicho) return { ...base, notas: arriba, resumen: '', grabaciones: [] }
  const [resumen, notas = ''] = arriba.split(/(?:^|\n)Notas del equipo:\n/)
  return { ...base, resumen: resumen.trim(), notas: notas.trim(), grabaciones: [{ id: 'primera', nombre: 'Grabación 1', inicio: fecha, segundos: 0, texto: dicho, trozo: 1 }] }
}

export function duracion(segundos: number): string {
  const s = Math.max(0, Math.round(segundos))
  if (s < 60) return `${s} s`
  const min = Math.round(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ''}`.trim()
}

/** Todo lo transcrito, separado por grabaciones si hay más de una. */
export function transcripcion(r: Reunion): string {
  const con = r.grabaciones.filter((g) => g.texto.trim())
  if (con.length <= 1) return con[0]?.texto.trim() ?? ''
  return con.map((g) => `${g.nombre}${g.segundos ? ` (${duracion(g.segundos)})` : ''}\n${g.texto.trim()}`).join('\n\n')
}

/** Lo que se lee en el historial, lo que se exporta y lo que ve el agente de IA. */
export function cuerpoReunion(r: Reunion): string {
  const dicho = transcripcion(r)
  const notas = r.notas.trim()
  return [r.resumen.trim(), notas && (dicho ? `Notas del equipo:\n${notas}` : notas), dicho && `Transcripción:\n${dicho}`].filter(Boolean).join('\n\n')
}

export function metaReunion(r: Reunion): Record<string, unknown> {
  return { presencial: r.presencial, transcrita: r.grabaciones.some((g) => g.texto.trim()), fecha: r.fecha, notas: r.notas, resumen: r.resumen, grabaciones: r.grabaciones }
}

/** Añade un trozo de audio ya transcrito a su grabación (o la empieza). */
export function ponerTrozo(r: Reunion, t: TrozoGrabado): Reunion {
  const hay = r.grabaciones.find((g) => g.id === t.grabacion)
  if (hay) {
    if (t.n <= hay.trozo) return r
    const nueva = { ...hay, segundos: hay.segundos + t.segundos, texto: [hay.texto, t.texto].filter(Boolean).join(' '), trozo: t.n }
    return { ...r, grabaciones: r.grabaciones.map((g) => (g.id === t.grabacion ? nueva : g)) }
  }
  const numeros = r.grabaciones.map((g) => Number(/^Grabación (\d+)$/.exec(g.nombre)?.[1] ?? 0))
  const nombre = t.nombre?.trim().slice(0, 120) || `Grabación ${Math.max(0, r.grabaciones.length, ...numeros) + 1}`
  return { ...r, grabaciones: [...r.grabaciones, { id: t.grabacion, nombre, inicio: t.inicio, segundos: t.segundos, texto: t.texto, trozo: t.n }] }
}

/** Con silencio, el transcriptor se inventa frases de cierre de vídeos. Si es lo único que hay, no hay voz. */
export function sinInventos(t: string): string {
  const s = t.trim()
  return /^[¡!¿?.…\s]*(gracias por ver( el v[ií]deo)?|subt[ií]tulos? (realizados|creados|por)[^\n]*|suscr[ií]b[^\n]{0,40}|gr[aà]cies per veure[^\n]{0,20})[¡!¿?.…\s]*$/i.test(s) ? '' : s
}
