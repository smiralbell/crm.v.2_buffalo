import { useState } from 'react'
import { ChevronDown, Plus, Quote } from 'lucide-react'
import { viabilidad, type Accion, type Ficha } from '@/lib/auditoria/ficha'
import { AREAS, cobertura, TIPOS_PROYECTO, type Area, type EstadoRequisito } from '@/lib/auditoria/requisitos'
import EditarTexto from './EditarTexto'

const ESTADO: Record<EstadoRequisito, { nombre: string; punto: string }> = {
  confirmado: { nombre: 'Confirmado', punto: 'bg-emerald-500' },
  parcial: { nombre: 'A medias', punto: 'bg-amber-400' },
  falta: { nombre: 'Falta', punto: 'bg-gray-300' },
  no_aplica: { nombre: 'No aplica', punto: 'bg-gray-100 ring-1 ring-gray-300' },
}

/** Cuánto se sabe (cobertura) y si técnicamente se puede (viabilidad). Son dos cosas distintas. */
export default function Indicadores({ ficha, onAccion, onVer }: { ficha: Ficha; onAccion: (a: Accion) => void; onVer: (segs: number[]) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [nuevoEn, setNuevoEn] = useState<Area | null>(null)
  const c = cobertura(ficha.requisitos)
  const v = viabilidad(ficha)

  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <button className="grid w-full grid-cols-2 items-start gap-4 text-left" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <Medidor titulo="Información recogida" valor={`${c.porcentaje} %`} detalle={`${c.confirmados} de ${c.aplicables} requisitos`} pct={c.porcentaje} color="bg-emerald-500" />
        <span className="flex items-start gap-2">
          <Medidor
            titulo="Viabilidad técnica"
            valor={v.porcentaje === null || v.sin_investigar === v.total ? 'Sin investigar' : `${v.porcentaje} %`}
            detalle={
              !v.total
                ? 'Aún no hay programas que conectar'
                : v.sin_investigar === v.total
                  ? `${v.total} ${v.total === 1 ? 'conexión' : 'conexiones'} por investigar`
                  : `${v.resueltas} de ${v.total} conexiones claras${v.peor === 'bloqueado' ? ', alguna bloqueada' : ''}`
            }
            pct={v.porcentaje ?? 0}
            color={v.peor === 'bloqueado' ? 'bg-red-500' : v.peor === 'incierto' ? 'bg-orange-400' : 'bg-sky-500'}
          />
          <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-gray-400 transition-transform ${abierto ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {abierto && (
        <div className="mt-4 space-y-4 border-t border-gray-100 pt-4">
          <div>
            <p className="mb-2 text-xs text-gray-500">Tipo de proyecto: según lo que elijas cambia lo que hay que preguntar.</p>
            <div className="flex flex-wrap gap-1.5">
              {TIPOS_PROYECTO.map((t) => {
                const si = ficha.tipos.includes(t.clave)
                return (
                  <button
                    key={t.clave}
                    aria-pressed={si}
                    onClick={() => onAccion({ que: 'tipos', tipos: si ? ficha.tipos.filter((x) => x !== t.clave) : [...ficha.tipos, t.clave] })}
                    className={`min-h-[2.25rem] rounded-full px-3 text-xs ${si ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                  >
                    {t.nombre}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="grid gap-x-6 gap-y-4 xl:grid-cols-2">
            {AREAS.map((a) => {
              const suma = c.areas.find((x) => x.clave === a.clave)!
              return (
                <div key={a.clave}>
                  <p className="mb-1.5 flex items-center justify-between text-xs font-semibold text-gray-700">
                    {a.nombre}
                    <span className="font-normal text-gray-400">
                      {suma.confirmados}/{suma.aplicables}
                    </span>
                  </p>
                  <ul className="space-y-1.5">
                    {ficha.requisitos
                      .filter((r) => r.area === a.clave && !r.fuera)
                      .map((r) => (
                        <li key={r.id} className="flex items-start gap-2 text-sm text-gray-700">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ESTADO[r.estado].punto}`} />
                          <span className={`min-w-0 flex-1 ${r.estado === 'no_aplica' ? 'text-gray-400 line-through' : ''}`}>{r.texto}</span>
                          {r.segs.length > 0 && (
                            <button aria-label="Ver dónde se dice" title="Ver dónde se dice" className="p-2 text-gray-400 hover:text-gray-700 sm:p-1" onClick={() => onVer(r.segs)}>
                              <Quote className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <select
                            aria-label={`Estado de «${r.texto}»`}
                            value={r.estado}
                            onChange={(e) => onAccion({ que: 'requisito', id: r.id, estado: e.target.value as EstadoRequisito })}
                            className="h-9 shrink-0 rounded-full sm:h-7 bg-gray-100 px-2 text-xs text-gray-600"
                          >
                            {Object.entries(ESTADO).map(([k, e]) => (
                              <option key={k} value={k}>
                                {e.nombre}
                              </option>
                            ))}
                          </select>
                        </li>
                      ))}
                  </ul>
                  {nuevoEn === a.clave ? (
                    <div className="mt-2">
                      <EditarTexto
                        inicial=""
                        etiqueta="Qué más hay que saber"
                        max={160}
                        onCancelar={() => setNuevoEn(null)}
                        onGuardar={(texto) => {
                          onAccion({ que: 'requisito_crear', area: a.clave, texto })
                          setNuevoEn(null)
                        }}
                      />
                    </div>
                  ) : (
                    <button className="mt-0.5 flex items-center gap-1 py-2 text-xs text-gray-400 hover:text-gray-700" onClick={() => setNuevoEn(a.clave)}>
                      <Plus className="h-3.5 w-3.5" /> Añadir
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

function Medidor({ titulo, valor, detalle, pct, color }: { titulo: string; valor: string; detalle: string; pct: number; color: string }) {
  return (
    <span className="block min-w-0 flex-1">
      <span className="block text-xs text-gray-500">{titulo}</span>
      <span className={`block font-semibold tabular-nums text-gray-900 ${/\d/.test(valor) ? 'text-2xl' : 'py-1 text-base'}`}>{valor}</span>
      <span className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-gray-100">
        <span className={`block h-full rounded-full transition-[width] duration-500 ${color}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="block text-xs text-gray-500">{detalle}</span>
    </span>
  )
}
