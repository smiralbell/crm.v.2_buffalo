import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { VentasStageKey } from '@/lib/ventas/config'

export const eur = (n: number) => `${Math.round(n).toLocaleString('es-ES')} €`
export const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

export function Caja({ titulo, sub, children, className, extra }: { titulo?: string; sub?: string; children: React.ReactNode; className?: string; extra?: React.ReactNode }) {
  return (
    <section className={cn('rounded-2xl border border-gray-200 bg-white p-5', className)}>
      {(titulo || extra) && (
        <div className="flex items-start justify-between gap-3">
          <div>
            {titulo && <h2 className="text-[15px] font-semibold text-gray-900">{titulo}</h2>}
            {sub && <p className="mt-0.5 text-xs text-gray-500">{sub}</p>}
          </div>
          {extra}
        </div>
      )}
      <div className={titulo || extra ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

export function Cambio({ valor, antes }: { valor: number; antes: number }) {
  if (!antes) return <span className="text-xs text-gray-400">sin datos del periodo anterior</span>
  const d = Math.round(((valor - antes) / antes) * 100)
  const up = d >= 0
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium', up ? 'text-emerald-600' : 'text-red-600')}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      {up ? '+' : ''}
      {d} % vs antes
    </span>
  )
}

export function Barra({ valor, max, color = 'bg-emerald-500' }: { valor: number; max: number; color?: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-gray-100">
      <div className={cn('h-2 rounded-full', color)} style={{ width: `${max ? Math.min(100, (valor / max) * 100) : 0}%` }} />
    </div>
  )
}

export function Tabla({ cabeza, filas, vacio = 'Sin datos en estas fechas' }: { cabeza: string[]; filas: React.ReactNode[][]; vacio?: string }) {
  if (!filas.length) return <p className="py-6 text-center text-sm text-gray-400">{vacio}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-200 text-left text-[11px] uppercase tracking-wider text-gray-500">
            {cabeza.map((h, i) => (
              <th key={h} className={cn('pb-2 font-medium', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-gray-100 last:border-0">
              {f.map((c, j) => (
                <td key={j} className={cn('py-2.5 text-gray-800', j > 0 && 'text-right tabular-nums')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Cargando() {
  return (
    <div className="flex justify-center py-20">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" />
    </div>
  )
}

export function Fallo({ texto }: { texto: string }) {
  return <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{texto}</p>
}

export function fechaCorta(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

export function haceDias(d: number | null): string {
  if (d == null) return '—'
  if (d === 0) return 'hoy'
  if (d === 1) return 'ayer'
  return `hace ${d} d`
}

/** Colores por fase: Captación (Nuevo, Contactado) · Reuniones (R1 → R2) · Cierre (Propuesta, Negociación) · Ganado · Perdido.
 *  Cabecera en color fuerte con texto blanco, columna en blanco y cada tarjeta en el color suave de su fase. */
type Tono = { fase: string; barra: string; fondo: string; texto: string; tarjeta: string }
const COLUMNA = 'bg-white border border-gray-200'
const CAPTACION: Tono = { fase: 'Captación', barra: 'bg-sky-500', fondo: COLUMNA, texto: 'text-white', tarjeta: 'bg-sky-50 border-sky-200 border-l-sky-500' }
const REUNIONES: Tono = { fase: 'Reuniones', barra: 'bg-violet-600', fondo: COLUMNA, texto: 'text-white', tarjeta: 'bg-violet-50 border-violet-200 border-l-violet-600' }
const CIERRE: Tono = { fase: 'Cierre', barra: 'bg-amber-500', fondo: COLUMNA, texto: 'text-white', tarjeta: 'bg-amber-50 border-amber-200 border-l-amber-500' }

export const STAGE_TONO: Record<VentasStageKey, Tono> = {
  nuevo: CAPTACION,
  contactado: CAPTACION,
  r1_agendada: REUNIONES,
  r1_hecha: REUNIONES,
  r2_agendada: REUNIONES,
  propuesta: CIERRE,
  negociacion: CIERRE,
  ganado: { fase: 'Ganado', barra: 'bg-emerald-600', fondo: COLUMNA, texto: 'text-white', tarjeta: 'bg-emerald-50 border-emerald-200 border-l-emerald-600' },
  perdido: { fase: 'Fuera', barra: 'bg-red-500', fondo: COLUMNA, texto: 'text-white', tarjeta: 'bg-red-50 border-red-200 border-l-red-500' },
}

/** Cliente que repite (ampliación): misma columna que las demás, pero en dorado para verla de un vistazo */
export const TARJETA_REPITE = 'bg-yellow-100 border-yellow-400 border-l-yellow-500'
