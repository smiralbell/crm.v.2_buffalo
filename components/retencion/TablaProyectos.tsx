import { useRouter } from 'next/router'
import { ChevronRight } from 'lucide-react'

export type FilaProyecto = {
  id: string
  empresa: string
  persona: string | null
  email: string | null
  proyecto: string
  referencia: string | null
  servicio: string
  estado: string
  alta: string | null
  mensualidad: string | null
}

const TH = 'px-5 py-3 font-medium text-gray-500'

/** Los proyectos en producción en una lista. Los precios, solo para administradores. */
export default function TablaProyectos({ filas, conPrecios }: { filas: FilaProyecto[]; conPrecios: boolean }) {
  const router = useRouter()
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/80 text-left">
              <th className={TH}>Empresa</th>
              <th className={`${TH} hidden sm:table-cell`}>Proyecto</th>
              {conPrecios && (
                <>
                  <th className={`${TH} hidden text-right md:table-cell`}>Alta</th>
                  <th className={`${TH} text-right`}>Mensualidad</th>
                </>
              )}
              <th className={`${TH} hidden md:table-cell`}>Estado</th>
              <th className="w-10" aria-label="Abrir" />
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const abrir = () => void router.push(`/retencion/proyectos/${f.id}`)
              return (
                <tr
                  key={f.id}
                  onClick={abrir}
                  onKeyDown={(e) => e.key === 'Enter' && abrir()}
                  tabIndex={0}
                  role="link"
                  className="cursor-pointer border-b border-gray-50 transition-colors last:border-0 hover:bg-gray-50 focus:outline-none focus-visible:bg-gray-50"
                >
                  <td className="px-5 py-4">
                    <div className="text-[15px] font-semibold text-gray-900">{f.empresa}</div>
                    {f.persona && <div className="mt-0.5 text-xs text-gray-400">{f.persona}</div>}
                    {f.email && <div className="mt-0.5 break-all text-xs text-gray-400">{f.email}</div>}
                  </td>
                  <td className="hidden px-5 py-4 sm:table-cell">
                    <div className="text-gray-600">{f.proyecto}</div>
                    {f.referencia && <div className="mt-0.5 font-mono text-[11px] text-gray-400">{f.referencia}</div>}
                    <div className="mt-0.5 text-xs text-gray-400">{f.servicio}</div>
                  </td>
                  {conPrecios && (
                    <>
                      <td className="hidden px-5 py-4 text-right font-medium tabular-nums text-gray-700 md:table-cell">{f.alta ?? '—'}</td>
                      <td className="px-5 py-4 text-right font-semibold tabular-nums text-gray-900">
                        {f.mensualidad ? <>{f.mensualidad}<span className="text-xs font-normal text-gray-400">/mes</span></> : '—'}
                      </td>
                    </>
                  )}
                  <td className="hidden px-5 py-4 md:table-cell">
                    <span className="inline-block rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">{f.estado}</span>
                  </td>
                  <td className="py-4 pr-4">
                    <ChevronRight className="ml-auto h-4 w-4 text-gray-300" />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
