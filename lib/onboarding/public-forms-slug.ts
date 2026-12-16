/** Nombre del enlace público /f/[slug]: minúsculas, números y guiones (2–64). */
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/

export function normalizeFormSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

export function isValidFormSlug(slug: string): boolean {
  return slug.length >= 2 && slug.length <= 64 && SLUG_RE.test(slug)
}

/**
 * Tipo de página pública:
 * - formulario: lleva el script que guarda las respuestas en el CRM (como siempre).
 * - pagina: solo para ver (propuesta, presentación…); no recoge respuestas.
 */
export const PUBLIC_PAGE_TIPOS = ['formulario', 'pagina'] as const
export type PublicPageTipo = (typeof PUBLIC_PAGE_TIPOS)[number]

/** Lo que no sea «pagina» es formulario: así las filas antiguas siguen funcionando igual. */
export function normalizePageTipo(raw: unknown): PublicPageTipo {
  return raw === 'pagina' ? 'pagina' : 'formulario'
}
