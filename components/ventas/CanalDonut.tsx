import { useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Sector } from 'recharts'
import { cn } from '@/lib/utils'
import type { VentasCanal } from '@/lib/ventas/config'
import type { CanalFila } from '@/lib/ventas/types'
import { eur, pct } from '@/components/ventas/shared'

/** Mismo color para cada canal en todos los gráficos */
export const CANAL_COLOR: Record<VentasCanal, string> = {
  email: '#00a87e',
  google: '#3b82f6',
  ia: '#8b5cf6',
  redes: '#ec4899',
  red: '#f59e0b',
  paid: '#64748b',
  otros: '#cbd5e1',
}

type Activa = { cx: number; cy: number; innerRadius: number; outerRadius: number; startAngle: number; endAngle: number; fill: string }
const Resaltado = (p: Activa) => <Sector {...p} outerRadius={p.outerRadius + 7} stroke="#fff" strokeWidth={2} />

export function costePorCliente(f: CanalFila): string {
  if (f.coste_trimestre == null) return '—'
  if (f.coste_trimestre === 0) return 'Sin coste'
  return f.clientes_trimestre ? eur(f.coste_trimestre / f.clientes_trimestre) : 'Sin clientes aún'
}

/** Detalle de un canal: lo que sale al pasar el cursor */
function Detalle({ f }: { f: CanalFila }) {
  const filas: [string, string][] = [
    ['Leads', String(f.leads)],
    ['R1 hechas', String(f.r1)],
    ['Ganados', String(f.ganados)],
    ['Tasa de cierre', f.r1 ? `${pct(f.ganados, f.r1)} %` : '—'],
    ['€ ganados', f.euros ? eur(f.euros) : '—'],
    ['€ por cliente (90 días)', costePorCliente(f)],
  ]
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm">
      <div className="mb-2 flex items-center gap-2 font-semibold text-gray-900">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: CANAL_COLOR[f.canal] }} />
        {f.label}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {filas.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-gray-500">{k}</dt>
            <dd className="text-right font-medium tabular-nums text-gray-900">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default function CanalDonut({ titulo, sub, filas, medida }: { titulo: string; sub: string; filas: CanalFila[]; medida: 'leads' | 'ganados' }) {
  const [activo, setActivo] = useState<number | null>(null)
  const datos = filas.filter((f) => f[medida] > 0)
  const total = datos.reduce((s, f) => s + f[medida], 0)
  const sel = activo != null ? datos[activo] : null

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5">
      <h2 className="text-[15px] font-semibold text-gray-900">{titulo}</h2>
      <p className="mt-0.5 text-xs text-gray-500">{sub}</p>
      {total === 0 ? (
        <p className="py-16 text-center text-sm text-gray-400">Aún no hay {medida === 'leads' ? 'leads' : 'clientes'} en estas fechas</p>
      ) : (
        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative mx-auto h-[210px] w-[210px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={datos}
                  dataKey={medida}
                  nameKey="label"
                  innerRadius={62}
                  outerRadius={88}
                  paddingAngle={2}
                  stroke="none"
                  activeIndex={activo ?? undefined}
                  activeShape={Resaltado as never}
                  onMouseEnter={(_, i) => setActivo(i)}
                  onMouseLeave={() => setActivo(null)}
                  isAnimationActive={false}
                >
                  {datos.map((f) => (
                    <Cell key={f.canal} fill={CANAL_COLOR[f.canal]} className="cursor-pointer outline-none" />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            {/* Solo cifra y % dentro del anillo: el nombre del canal va en el detalle de al lado */}
            <div className="pointer-events-none absolute left-1/2 top-1/2 flex w-[104px] -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
              <span className="text-3xl font-bold leading-none tabular-nums text-gray-900">{sel ? sel[medida] : total}</span>
              <span className="mt-1 text-xs font-medium" style={{ color: sel ? CANAL_COLOR[sel.canal] : '#6b7280' }}>
                {sel ? `${pct(sel[medida], total)} %` : medida === 'leads' ? 'leads' : 'clientes'}
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1">
            {sel ? (
              <Detalle f={sel} />
            ) : (
              <ul className="space-y-1.5">
                {datos.map((f, i) => (
                  <li key={f.canal}>
                    <button
                      type="button"
                      onMouseEnter={() => setActivo(i)}
                      onMouseLeave={() => setActivo(null)}
                      className={cn('flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1 text-sm hover:bg-gray-50')}
                    >
                      <span className="flex items-center gap-2 text-gray-700">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: CANAL_COLOR[f.canal] }} />
                        {f.label}
                      </span>
                      <span className="tabular-nums text-gray-500">
                        <b className="text-gray-900">{f[medida]}</b> · {pct(f[medida], total)} %
                      </span>
                    </button>
                  </li>
                ))}
                <li className="px-2 pt-1 text-[11px] text-gray-400">Pasa el cursor por un canal para ver todo su detalle</li>
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
