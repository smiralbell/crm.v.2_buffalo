import { describe, expect, it } from 'vitest'
import { suggestPageSlug, summarizeSubmission } from './paginas-html'
import { isValidFormSlug, normalizeFormSlug, normalizePageTipo } from '@/lib/onboarding/public-forms-slug'
import { preparePublicFormDocument } from '@/lib/onboarding/prepare-public-form-html'

describe('suggestPageSlug', () => {
  it('quita tildes, espacios y símbolos', () => {
    expect(suggestPageSlug('La Llar del Vidre', 'propuesta')).toBe('la-llar-del-vidre-propuesta')
    expect(suggestPageSlug('Señor Pérez')).toBe('senor-perez')
  })

  it('quita la forma jurídica', () => {
    expect(suggestPageSlug('Delokos, S.L.', 'propuesta')).toBe('delokos-propuesta')
    expect(suggestPageSlug('Vidres SLU')).toBe('vidres')
    expect(suggestPageSlug('Construcciones Pérez S.A.')).toBe('construcciones-perez')
    expect(suggestPageSlug('Slalom')).toBe('slalom')
  })

  it('sin nombre usa solo el sufijo', () => {
    expect(suggestPageSlug(null, 'pagina')).toBe('pagina')
    expect(suggestPageSlug('', '')).toBe('')
  })

  it('el resultado es un enlace válido', () => {
    const slug = suggestPageSlug('Empresa con un nombre larguísimo que no cabe entero en el enlace', 'propuesta')
    expect(slug.length).toBeLessThanOrEqual(64)
    expect(isValidFormSlug(slug)).toBe(true)
  })
})

describe('normalizeFormSlug', () => {
  it('normaliza lo que escribe el usuario', () => {
    expect(normalizeFormSlug('  Propuesta Ñandú 2027 ')).toBe('propuesta-nandu-2027')
    expect(isValidFormSlug('a')).toBe(false)
    expect(isValidFormSlug('-mal')).toBe(false)
    expect(isValidFormSlug('bien-hecho')).toBe(true)
  })
})

describe('summarizeSubmission', () => {
  it('una línea por campo y sin vacíos', () => {
    expect(summarizeSubmission({ nombre: 'Ana', email: '', empresa: 'Delokos' })).toBe('nombre: Ana\nempresa: Delokos')
  })

  it('listas y objetos se leen', () => {
    expect(summarizeSubmission({ areas: ['web', 'ads'], escala: { a: 1 } })).toBe('areas: web, ads\nescala: {"a":1}')
  })

  it('recorta valores largos y avisa de los campos que faltan', () => {
    const text = summarizeSubmission({ a: 'x'.repeat(50), b: '1', c: '2' }, { maxFields: 2, maxValue: 10 })
    expect(text).toBe(`a: ${'x'.repeat(9)}…\nb: 1\n(+1 campo más)`)
  })
})

describe('tipo de página', () => {
  it('lo que no sea «pagina» es formulario (las filas antiguas siguen igual)', () => {
    expect(normalizePageTipo('pagina')).toBe('pagina')
    expect(normalizePageTipo('formulario')).toBe('formulario')
    expect(normalizePageTipo(undefined)).toBe('formulario')
    expect(normalizePageTipo('otra')).toBe('formulario')
  })

  it('el formulario lleva el script que guarda respuestas y la página no', () => {
    const html = '<!DOCTYPE html><html><body><form><input name="a"></form></body></html>'
    const form = preparePublicFormDocument(html, 'delokos', 'X')
    const pagina = preparePublicFormDocument(html, 'delokos', 'X', { capture: false })
    expect(form).toContain('data-buffalo-form-capture')
    expect(form).toContain('/api/f/')
    expect(pagina).not.toContain('data-buffalo-form-capture')
    expect(pagina).toBe(html)
  })
})
