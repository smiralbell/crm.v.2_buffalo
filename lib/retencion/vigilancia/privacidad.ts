import type { ConvReview } from './types'

/**
 * El nombre, teléfono, DNI y correo de cada contacto solo los ven administradores y socios.
 * Para el resto (developers con acceso al proyecto) la revisión se enseña sin ellos.
 */

const DNI = /\b(?:\d{8}[-\s]?[A-HJ-NP-TV-Z]|[XYZ][-\s]?\d{7}[-\s]?[A-Z])\b/gi
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const TELEFONO = /\+?\d(?:[\s.-]?\d){8,13}/g

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Quita correos, DNI y teléfonos de un texto (para lo que sale del sistema hacia fuera: informes y Excel). */
export function quitarDatos(texto: string): string {
  return texto.replace(EMAIL, '[correo]').replace(DNI, '[DNI]').replace(TELEFONO, '[teléfono]')
}

function limpiar(texto: string, palabras: string[]): string {
  let t = texto.replace(EMAIL, '[correo]').replace(DNI, '[DNI]').replace(TELEFONO, '[teléfono]')
  for (const p of palabras) t = t.replace(new RegExp(escape(p), 'gi'), '[nombre]')
  return t
}

export function sinDatosPersonales(c: ConvReview): ConvReview {
  const nombre = c.contacto?.nombre?.trim() || ''
  // El nombre entero y cada una de sus palabras (las partículas cortas se dejan)
  const palabras = nombre ? [nombre, ...nombre.split(/\s+/).filter((w) => w.length > 3)] : []
  const t = (v: string) => limpiar(v, palabras)
  const o = <T extends string | null | undefined>(v: T): T => (v ? (t(v) as T) : v)
  const digits = c.conv_id.replace(/\D/g, '')
  return {
    ...c,
    conv_id: /^[\d\s+().-]+$/.test(c.conv_id) && digits.length >= 9 ? `…${digits.slice(-4)}` : c.conv_id.replace(EMAIL, '[correo]'),
    contacto: null,
    experiencia: c.experiencia && {
      ...c.experiencia,
      detalle_derivacion: o(c.experiencia.detalle_derivacion),
      detalle_resolucion: o(c.experiencia.detalle_resolucion),
      naturalidad_detalle: o(c.experiencia.naturalidad_detalle),
    },
    tipo: c.tipo && {
      ...c.tipo,
      resumen: o(c.tipo.resumen),
      instruccion: c.tipo.instruccion && { ...c.tipo.instruccion, porque: o(c.tipo.instruccion.porque), cita: o(c.tipo.instruccion.cita) },
    },
    motivo: t(c.motivo),
    mejora: o(c.mejora),
    evidencia: o(c.evidencia),
    verificacion: o(c.verificacion),
    hallazgos: c.hallazgos?.map((h) => ({ ...h, porque: o(h.porque), cita: o(h.cita) })) ?? c.hallazgos,
    analisis: c.analisis && {
      ...c.analisis,
      manual: c.analisis.manual.map((f) => ({ ...f, cita: t(f.cita), porque: t(f.porque) })),
      sistema: c.analisis.sistema.map((a) => ({ ...a, que: t(a.que), cita: t(a.cita), detalle: o(a.detalle) })),
      humano: c.analisis.humano.map((f) => ({ cita: t(f.cita), porque: t(f.porque), mejor: t(f.mejor) })),
      promesas: c.analisis.promesas.map((p) => ({ ...p, que: t(p.que), cita: t(p.cita), detalle: o(p.detalle) })),
      mejorable: o(c.analisis.mejorable),
      urgente: o(c.analisis.urgente),
    },
  }
}
