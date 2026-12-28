/** Cabecera Range de una petición de audio. null: se pide entero. */
export function leerRango(cabecera: string | undefined, total: number): { desde: number; hasta: number } | 'fuera' | null {
  const m = cabecera?.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2])) return null
  const desde = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]))
  const hasta = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1
  return desde > hasta || desde >= total ? 'fuera' : { desde, hasta }
}
