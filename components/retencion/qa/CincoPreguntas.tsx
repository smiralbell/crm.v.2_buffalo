import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { casosDe, porQue, PREGUNTAS, preguntas } from '@/lib/retencion/vigilancia/experiencia'
import type { ConvReview, ExperienciaMetrics, Pregunta, PreguntaId } from '@/lib/retencion/vigilancia/types'

export type Semana = { desde: string; hasta: string; preguntas: Pregunta[] }

const fecha = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

/**
 * Las cinco preguntas sobre la experiencia, contestadas. Grande: lo de la revisión que se está viendo.
 * Debajo: los últimos 7 días con su aviso. Y quién está detrás de cada respuesta.
 */
export default function CincoPreguntas({ m, items, convs, semana }: { m?: ExperienciaMetrics | null; items?: Pregunta[] | null; convs?: ConvReview[] | null; semana?: Semana | null }) {
  const [abierta, setAbierta] = useState<PreguntaId | null>(null)
  const list = items ?? preguntas(m)
  if (!list) return null
  return (
    <div className="flex flex-col rounded-2xl border border-gray-100 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-semibold text-gray-900">Cómo lo vivieron las personas</p>
        {m && <p className="text-[12px] text-gray-400">{m.analizadas === 1 ? '1 conversación analizada' : `${m.analizadas} conversaciones analizadas`}</p>}
      </div>
      <ul className="divide-y divide-gray-100">
        {list.map((p) => {
          const w = semana?.preguntas.find((x) => x.id === p.id)
          const aviso = w ? w.alerta : p.alerta
          const casos = convs ? casosDe(p.id, convs) : []
          const open = abierta === p.id
          const color = aviso ? 'bg-amber-500' : (w || p).valor === 'Sin datos' ? 'bg-gray-300' : 'bg-emerald-500'
          return (
            <li key={p.id} className="py-3 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <p className="flex min-w-0 items-start gap-2 text-[14px] font-medium text-gray-900">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${color}`} />
                  {p.pregunta}
                </p>
                <p className="shrink-0 text-right text-[17px] font-semibold tabular-nums text-gray-900">{p.valor}</p>
              </div>
              <div className="flex flex-col gap-1 pl-4 text-[13px] text-gray-500">
                {p.detalle.map((d) => (
                  <p key={d}>{d}</p>
                ))}
                {w && (
                  <p className="text-gray-600">
                    <b className="font-medium">7 días:</b> {w.valor}
                    {w.antes ? ` · la semana anterior: ${w.antes}` : ''}
                  </p>
                )}
                {!w && p.antes && <p>La semana anterior: {p.antes}</p>}
                {aviso && <p className="w-fit rounded-xl bg-amber-50 px-2.5 py-1 text-amber-800">{aviso}</p>}
                {casos.length > 0 && (
                  <button type="button" onClick={() => setAbierta(open ? null : p.id)} className="inline-flex w-fit items-center gap-1 py-1 text-[13px] font-medium text-emerald-700">
                    {PREGUNTAS[p.id].verCuales} ({casos.length})
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                )}
                {open && (
                  <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-xl bg-gray-50 p-3">
                    {casos.map((c) => (
                      <li key={`${c.fuente}-${c.conv_id}`} className="break-words">
                        <b className="font-medium text-gray-800">{c.contacto?.nombre || c.conv_id}</b>
                        {c.contacto?.nombre ? <span className="text-gray-400"> · {c.contacto.telefono || c.conv_id}</span> : null}
                        <br />
                        {porQue(p.id, c.experiencia!)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {semana && (
        <p className="mt-3 text-[12px] text-gray-400">
          Los avisos se calculan con los 7 días del {fecha(semana.desde)} al {fecha(semana.hasta)} frente a los 7 anteriores.
        </p>
      )}
    </div>
  )
}
