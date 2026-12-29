import { useState } from 'react'
import { Pencil, Quote } from 'lucide-react'
import type { AccionCierre, CierreCompleto, ClaveSeccion, Seccion } from '@/lib/auditoria/cierre'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })

/** Un apartado del acta. Se edita como texto, una línea por punto. */
export default function SeccionActa({ n, clave, nombre, s, citas, ocupado, onAccion }: { n: number; clave: ClaveSeccion; nombre: string; s: Seccion; citas: CierreCompleto['citas']; ocupado: boolean; onAccion: (a: AccionCierre) => void }) {
  const [texto, setTexto] = useState<string | null>(null)
  const [cita, setCita] = useState<number | null>(null)
  return (
    <div className="py-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-900">
          {n}. {nombre}
        </h3>
        {texto === null && (
          <button aria-label={`Editar ${nombre.toLowerCase()}`} className="shrink-0 rounded-xl p-2.5 text-gray-400 hover:bg-gray-100 hover:text-gray-800" onClick={() => setTexto(s.puntos.map((p) => p.texto).join('\n'))}>
            <Pencil className="h-4 w-4" />
          </button>
        )}
      </div>
      {texto !== null ? (
        <div className="mt-2 space-y-2">
          <textarea autoFocus aria-label={nombre} value={texto} maxLength={12000} rows={Math.min(14, Math.max(4, s.puntos.length * 2))} onChange={(e) => setTexto(e.target.value)} className="w-full rounded-xl bg-gray-50 p-3 text-base ring-1 ring-black/10 sm:text-sm" />
          <p className="text-xs text-gray-500">Una línea por punto.</p>
          <div className="flex flex-wrap gap-2">
            <button
              disabled={ocupado}
              className="rounded-xl bg-emerald-600 px-3 py-2 text-white disabled:opacity-50"
              onClick={() => {
                onAccion({ que: 'seccion', clave, texto })
                setTexto(null)
              }}
            >
              Guardar
            </button>
            <button className="rounded-xl px-3 py-2 text-gray-600" onClick={() => setTexto(null)}>
              Cancelar
            </button>
            {s.manual && (
              <button
                className="rounded-xl px-3 py-2 text-gray-600"
                onClick={() => {
                  onAccion({ que: 'seccion_auto', clave })
                  setTexto(null)
                }}
              >
                Volver a la automática
              </button>
            )}
          </div>
        </div>
      ) : s.puntos.length ? (
        <ul className="mt-1 space-y-1.5">
          {s.puntos.map((p, i) => {
            const fragmentos = p.segs.map((x) => citas[x]).filter(Boolean)
            return (
              <li key={i} className="leading-relaxed text-gray-700">
                {p.texto}
                {fragmentos.length > 0 && (
                  <button aria-label="Ver dónde se dice" aria-expanded={cita === i} title="Ver dónde se dice" className="ml-1 inline-flex p-1.5 align-middle text-gray-300 hover:text-gray-700" onClick={() => setCita(cita === i ? null : i)}>
                    <Quote className="h-3.5 w-3.5" />
                  </button>
                )}
                {cita === i && (
                  <span className="mt-1 block space-y-1 rounded-xl bg-gray-50 px-3 py-2 text-gray-600">
                    {fragmentos.map((f, k) => (
                      <span key={k} className="block">
                        <span className="font-medium">{f.hablante}</span> <span className="text-xs text-gray-400">{hora(f.en)}</span> {f.texto}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-1 text-gray-400">No se ha hablado de esto.</p>
      )}
    </div>
  )
}
