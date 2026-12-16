/**
 * Páginas HTML con enlace público desde la ficha del lead.
 * Funciones puras (sin base de datos) para poder probarlas.
 * Los datos viven en onboarding_public_forms / onboarding_form_submissions
 * (lib/onboarding/public-forms.ts) y se sirven en /f/[slug].
 */

/** Formas jurídicas que no aportan nada al enlace («Delokos, S.L.» → «delokos»). */
const FORMA_JURIDICA = /[\s,]+(s\.?\s?l\.?\s?u\.?|s\.?\s?l\.?|s\.?\s?a\.?|s\.?\s?c\.?|c\.?\s?b\.?|s\.?\s?coop\.?)\s*$/i

/** Propone un nombre de enlace a partir de la empresa o el nombre del lead. */
export function suggestPageSlug(base: string | null | undefined, suffix = ''): string {
  base = String(base || '').trim().replace(FORMA_JURIDICA, '')
  const clean = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  const head = clean(String(base || '')).slice(0, 40).replace(/-+$/g, '')
  const tail = clean(suffix)
  return [head, tail].filter(Boolean).join('-').slice(0, 64).replace(/-+$/g, '')
}

function valueToText(value: unknown): string {
  if (value == null) return ''
  if (Array.isArray(value)) return value.map(valueToText).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return String(value)
}

/**
 * Resumen corto de una respuesta para el historial del lead:
 * «campo: valor» por línea, sin campos vacíos, recortado.
 */
export function summarizeSubmission(
  payload: Record<string, unknown>,
  opts: { maxFields?: number; maxValue?: number } = {}
): string {
  const maxFields = opts.maxFields ?? 8
  const maxValue = opts.maxValue ?? 160
  const lines: string[] = []
  const entries = Object.entries(payload || {}).filter(([, v]) => valueToText(v).trim() !== '')
  for (const [key, value] of entries.slice(0, maxFields)) {
    let text = valueToText(value).replace(/\s+/g, ' ').trim()
    if (text.length > maxValue) text = `${text.slice(0, maxValue - 1)}…`
    lines.push(`${key}: ${text}`)
  }
  const rest = entries.length - maxFields
  if (rest > 0) lines.push(`(+${rest} campo${rest === 1 ? '' : 's'} más)`)
  return lines.join('\n')
}
