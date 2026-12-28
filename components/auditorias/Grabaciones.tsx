import { useState } from 'react'
import { Download, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import type { Grabacion } from '@/lib/auditoria/types'
import { reloj } from './grabar/useGrabador'
import { mensajeDe, pedir } from './pedir'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })

/** Las grabaciones ya hechas: escuchar, descargar, volver a transcribir o borrar el audio. */
export default function Grabaciones({ reunionId, grabaciones, soniox, onCambio }: { reunionId: string; grabaciones: Grabacion[]; soniox: boolean; onCambio: () => void }) {
  const [error, setError] = useState('')
  const hechas = grabaciones.filter((g) => g.estado === 'terminada')
  if (!hechas.length) return null

  const hacer = async (g: Grabacion, method: 'POST' | 'DELETE') => {
    if (method === 'DELETE' && !window.confirm(`¿Borrar el audio de la grabación ${g.orden}? No se puede deshacer. La transcripción se queda.`)) return
    setError('')
    try {
      await pedir(`/api/auditorias/${reunionId}/grabaciones/${g.id}`, { method })
      onCambio()
    } catch (e) {
      setError(mensajeDe(e))
    }
  }

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <h2 className="text-sm font-semibold text-gray-900">Grabaciones</h2>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <ul className="space-y-3">
        {hechas.map((g) => (
          <li key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-gray-700">
            <span className="w-full sm:w-auto">
              {g.orden}. {hora(g.iniciada_at)} · {reloj(g.duracion_ms)}
            </span>
            {g.audio_borrado || !g.bytes ? (
              <span className="text-gray-400">{g.audio_borrado ? 'Audio borrado' : 'Sin audio'}</span>
            ) : (
              <>
                <audio controls preload="none" src={`/api/auditorias/${reunionId}/grabaciones/${g.id}/audio`} className="h-10 min-w-0 flex-1 basis-56" />
                <a href={`/api/auditorias/${reunionId}/grabaciones/${g.id}/audio?bajar=1`} aria-label="Descargar el audio" title="Descargar el audio" className="rounded-xl p-2.5 text-gray-500 hover:bg-gray-100">
                  <Download className="h-4 w-4" />
                </a>
                {soniox && (
                  <button disabled={g.transcripcion_estado === 'en_marcha'} onClick={() => void hacer(g, 'POST')} aria-label="Volver a transcribir" title="Volver a transcribir desde el audio" className="rounded-xl p-2.5 text-gray-500 hover:bg-gray-100">
                    {g.transcripcion_estado === 'en_marcha' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  </button>
                )}
                <button onClick={() => void hacer(g, 'DELETE')} aria-label="Borrar el audio" title="Borrar el audio" className="rounded-xl p-2.5 text-gray-500 hover:bg-red-50 hover:text-red-700">
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
            {g.transcripcion_estado === 'en_marcha' && <span className="w-full text-xs text-gray-500">Transcribiendo desde el audio: tarda unos minutos.</span>}
            {g.transcripcion_estado === 'no' && g.huecos && soniox && !g.audio_borrado && <span className="w-full text-xs text-gray-500">Hubo cortes: se completa sola desde el audio en un momento.</span>}
            {g.transcripcion_estado === 'error' && <span className="w-full text-xs text-red-700">No se ha podido transcribir: {g.transcripcion_error}</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
