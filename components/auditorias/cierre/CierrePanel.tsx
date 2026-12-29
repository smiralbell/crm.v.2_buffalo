import { useCallback, useEffect, useState } from 'react'
import { Check, ClipboardCheck, Copy, Loader2, RefreshCw, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CLASIFICACION, SECCIONES, type AccionCierre, type CierreCompleto, type ClaveSeccion, type EstadoCierre, type Seccion } from '@/lib/auditoria/cierre'
import type { Reunion } from '@/lib/auditoria/types'
import { fechaHora, mensajeDe, pedir } from '../pedir'
import EditarTexto from '../EditarTexto'
import SeccionActa from './SeccionActa'
import Seguimiento from './Seguimiento'

export type DatosCierre = CierreCompleto & { secciones: Record<ClaveSeccion, Seccion> | null; texto: string | null }
const boton = 'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-700 ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-50 sm:h-9'

/** Después de la reunión: en qué punto está, qué hay que pedir y el acta completa. */
export default function CierrePanel({ r, onCambio }: { r: Reunion; onCambio: () => void }) {
  const [d, setD] = useState<DatosCierre | null>(null)
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [editaResumen, setEditaResumen] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const ruta = `/api/auditorias/${r.id}/cierre`

  const cargar = useCallback(
    () =>
      pedir<DatosCierre>(`/api/auditorias/${r.id}/cierre`)
        .then((x) => {
          setD(x)
          setError('')
        })
        .catch((e) => setError(mensajeDe(e))),
    [r.id]
  )
  useEffect(() => void cargar(), [cargar])
  // Recién terminada se escribe sola en un par de minutos: la pantalla lo espera
  const esperando = d?.estado === 'en_marcha' || (d?.estado === 'no' && r.estado === 'terminada')
  useEffect(() => {
    if (!esperando) return
    const t = window.setInterval(() => void cargar(), 6000)
    return () => window.clearInterval(t)
  }, [esperando, cargar])
  const clase = d?.clasificacion?.estado
  useEffect(() => {
    if (clase && clase !== r.clasificacion) onCambio()
  }, [clase, r.clasificacion, onCambio])

  const enviar = async (method: string, body: unknown) => {
    setOcupado(true)
    setError('')
    try {
      setD(await pedir<DatosCierre>(ruta, { method, body }))
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setOcupado(false)
    }
  }
  const accion = (a: AccionCierre) => void enviar('PATCH', a)

  if (!d) return <p className="py-10 text-center text-sm text-gray-500">{error || 'Cargando…'}</p>
  const c = d.cierre
  const aviso = error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>

  if (!c || !d.secciones || !d.clasificacion) {
    return (
      <div className="space-y-4">
        {aviso}
        <div className="rounded-3xl bg-white px-6 py-14 text-center shadow-sm ring-1 ring-black/5">
          {d.estado === 'en_marcha' ? <Loader2 className="mx-auto h-6 w-6 animate-spin text-emerald-600" /> : <ClipboardCheck className="mx-auto h-6 w-6 text-gray-400" />}
          <p className="mt-3 text-sm font-medium text-gray-900">{d.estado === 'en_marcha' ? 'Escribiendo el acta' : d.estado === 'error' ? 'No se ha podido escribir el acta' : 'Todavía no hay acta'}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
            {d.estado === 'en_marcha'
              ? 'Tarda un par de minutos. Puedes salir de aquí.'
              : d.error || (r.estado === 'terminada' ? 'Se escribe sola en cuanto termina de leerse la conversación.' : 'Se escribe sola al terminar la reunión. También puedes adelantarla con lo que ya se sabe.')}
          </p>
          {d.estado !== 'en_marcha' && (
            <Button className="mt-4 rounded-xl bg-emerald-600 hover:bg-emerald-700" disabled={ocupado} onClick={() => void enviar('POST', {})}>
              Escribirla ahora
            </Button>
          )}
        </div>
      </div>
    )
  }

  const cl = d.clasificacion
  const info = CLASIFICACION[cl.estado]
  return (
    <div className="space-y-4">
      {aviso}
      {d.estado === 'en_marcha' && (
        <p className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800">
          <Loader2 className="h-4 w-4 animate-spin" /> Actualizando el acta. Lo que has editado se conserva.
        </p>
      )}
      {d.estado === 'lista' && d.error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">No se ha podido actualizar: {d.error}</p>}
      {d.desfasado && d.estado === 'lista' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          La conversación ha cambiado desde que se escribió el acta.
          <button className="font-medium underline" disabled={ocupado} onClick={() => void enviar('POST', {})}>
            Actualizarla
          </button>
        </div>
      )}

      <section className={`space-y-2 rounded-3xl p-4 sm:p-5 ${info.fondo}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-base font-semibold">
            <span className={`h-3 w-3 shrink-0 rounded-full ${info.punto}`} /> {info.nombre}
          </h2>
          <select
            aria-label="Cambiar el estado"
            value={cl.manual ? cl.estado : ''}
            disabled={ocupado}
            onChange={(e) => accion({ que: 'clasificacion', estado: (e.target.value || null) as EstadoCierre | null })}
            className="h-9 max-w-full rounded-full bg-white/80 px-3 text-sm text-gray-700 ring-1 ring-black/10"
          >
            <option value="">Estado automático</option>
            {Object.entries(CLASIFICACION).map(([k, v]) => (
              <option key={k} value={k}>
                {v.nombre}
              </option>
            ))}
          </select>
        </div>
        {cl.motivos.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-sm opacity-90">
            {cl.motivos.slice(0, 6).map((m) => (
              <li key={m}>{m}</li>
            ))}
            {cl.motivos.length > 6 && <li>Y {cl.motivos.length - 6} cosas más, en el seguimiento.</li>}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
            {editaResumen ? (
              <EditarTexto
                inicial={c.resumen}
                etiqueta="Resumen"
                max={4000}
                filas={10}
                onCancelar={() => setEditaResumen(false)}
                onGuardar={(texto) => {
                  accion({ que: 'resumen', texto })
                  setEditaResumen(false)
                }}
              />
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-gray-900">Resumen</h2>
                  <button className="rounded-xl px-2.5 py-2 text-sm text-gray-600 hover:bg-gray-100" onClick={() => setEditaResumen(true)}>
                    Editar
                  </button>
                </div>
                <p className="whitespace-pre-line text-[15px] leading-relaxed text-gray-800">{c.resumen}</p>
              </>
            )}
          </section>
          <section className="divide-y divide-gray-100 rounded-3xl bg-white px-4 shadow-sm ring-1 ring-black/5 sm:px-5">
            {SECCIONES.map((s, i) =>
              s.clave === 'pendiente' && !d.secciones!.pendiente.manual ? (
                <div key={s.clave} className="py-4 text-sm">
                  <h3 className="font-semibold text-gray-900">
                    {i + 1}. {s.nombre}
                  </h3>
                  <p className="mt-1 text-gray-600">
                    {(() => {
                      const p = c.pedir.filter((x) => !x.hecho && !x.quitado).length
                      const q = c.dudas.filter((x) => !x.resuelta && !x.quitada).length
                      return p || q ? `${p} ${p === 1 ? 'cosa' : 'cosas'} que pedir al cliente y ${q} ${q === 1 ? 'duda técnica' : 'dudas técnicas'}. Todo está en el seguimiento.` : 'Nada pendiente.'
                    })()}
                  </p>
                </div>
              ) : (
                <SeccionActa key={s.clave} n={i + 1} clave={s.clave} nombre={s.nombre} s={d.secciones![s.clave]} citas={d.citas} ocupado={ocupado} onAccion={accion} />
              )
            )}
          </section>
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <Seguimiento c={c} r={r} email={d.email} ocupado={ocupado} onAccion={accion} />
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={boton}
              onClick={() =>
                void navigator.clipboard.writeText(d.texto ?? '').then(() => {
                  setCopiado(true)
                  window.setTimeout(() => setCopiado(false), 2000)
                })
              }
            >
              {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copiado ? 'Copiada' : 'Copiar el acta'}
            </button>
            {d.estado !== 'en_marcha' && (
              <button className={boton} disabled={ocupado} onClick={() => void enviar('POST', {})}>
                <RefreshCw className="h-4 w-4" /> Volver a escribirla
              </button>
            )}
            {d.se_puede_deshacer && (
              <button className={boton} disabled={ocupado} onClick={() => void enviar('POST', { deshacer: true })}>
                <Undo2 className="h-4 w-4" /> Versión anterior
              </button>
            )}
            <p className="w-full text-xs text-gray-500">
              {d.generado_at && `Escrita el ${fechaHora(d.generado_at)}.`} {d.editado_at && `Editada el ${fechaHora(d.editado_at)}${d.editado_por ? ` por ${d.editado_por}` : ''}.`}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
