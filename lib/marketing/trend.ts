/** Utilidades comunes de las gráficas temporales tipo Search Console (Meta Ads y redes). */

export type TrendMetricDef = {
  id: string
  label: string
  color: string
  money?: boolean
  percent?: boolean
  tip: string
  /** Se calcula a partir de otras (CPC, coste/lead…): al agrupar por semanas no se suma, se recalcula */
  derived?: boolean
}

export type TrendRow = { date: string } & Record<string, number | null | string>

/** Con muchos días la línea diaria es ilegible: a partir de 120 días se agrupa por semanas (desde el lunes). */
export function bucketWeekly<T extends TrendRow>(
  points: T[],
  metrics: TrendMetricDef[],
  derive?: (p: T) => Partial<T>,
  /** Campos ocultos que también se suman (p. ej. posición × impresiones, para recalcular la posición media) */
  extraSum: string[] = []
): { points: T[]; weekly: boolean } {
  if (points.length <= 120) return { points, weekly: false }
  const additive = [...metrics.filter((m) => !m.derived).map((m) => m.id), ...extraSum]
  const weeks = new Map<string, T>()
  for (const p of points) {
    const [y, m, d] = p.date.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7))
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    const w = (weeks.get(key) ?? ({ ...Object.fromEntries(metrics.map((x) => [x.id, x.derived ? null : 0])), date: key } as unknown as T)) as Record<string, unknown>
    for (const k of additive) w[k] = Math.round(((Number(w[k]) || 0) + (Number(p[k]) || 0)) * 100) / 100
    weeks.set(key, w as T)
  }
  return { weekly: true, points: Array.from(weeks.values()).map((w) => ({ ...w, ...(derive ? derive(w) : {}) })) }
}
