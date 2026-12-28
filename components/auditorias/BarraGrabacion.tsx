import { useState } from 'react'
import { Loader2, Mic, MonitorUp, Pause, Play, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { siguienteSesion } from '@/lib/auditoria/segmentos'
import type { Directo, Reunion } from '@/lib/auditoria/types'
import { grabador, puedePestana } from './grabar/grabador'
import { reloj, useGrabador, useSalida } from './grabar/useGrabador'
import { mensajeDe, pedir } from './pedir'

/** Grabar, pausar, seguir y terminar, y cómo va la transcripción. */
export default function BarraGrabacion({ r, d, onCambio }: { r: Reunion; d: Directo; onCambio: () => void }) {
  const g = useGrabador()
  const salida = useSalida()
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState<{ mal: boolean; texto: string } | null>(null)

  const aqui = g.reunionId === r.id && g.fase !== 'parado'
  const enOtra = g.reunionId !== r.id && g.fase !== 'parado'
  const ff = d.fireflies
  const conFireflies = ff.estado === 'conectado'
  const video = r.modalidad !== 'presencial'
  // Días antes no tiene sentido buscar a Fireflies
  const cerca = new Date(r.inicio).getTime() - Date.now() < 15 * 60_000

  const empezar = async (fuente: 'micro' | 'pestana') => {
    setAviso(null)
    await grabador.empezar({
      reunionId: r.id,
      titulo: r.nombre,
      fuente,
      // Con Fireflies transcribiendo, la nuestra repetiría cada frase: se guarda solo el audio
      transcribir: d.soniox && !conFireflies,
      previas: siguienteSesion(d.segmentos.map((s) => s.hablante)),
    })
    onCambio()
  }

  const hacer = async (fn: () => Promise<unknown>, bien?: string) => {
    setOcupado(true)
    setAviso(null)
    try {
      await fn()
      if (bien) setAviso({ mal: false, texto: bien })
      onCambio()
    } catch (e) {
      setAviso({ mal: true, texto: mensajeDe(e) })
    } finally {
      setOcupado(false)
    }
  }

  const terminar = () => {
    if (!window.confirm('¿Terminar la reunión? Se cierra la grabación. Si hace falta, luego puedes grabar otra.')) return
    void hacer(async () => {
      if (aqui) await grabador.terminar()
      await pedir(`/api/auditorias/${r.id}/terminar`, { method: 'POST', body: {} })
    })
  }

  const estadoTexto = (): { punto: string; texto: string } | null => {
    if (aqui && g.fase !== 'preparando') {
      if (g.transcripcion === 'conectado') return { punto: 'bg-emerald-500', texto: 'Transcribiendo en directo' }
      if (g.transcripcion === 'conectando') return { punto: 'bg-amber-400', texto: 'Conectando la transcripción…' }
      if (g.transcripcion === 'cortado') return { punto: 'bg-amber-400', texto: `${g.detalle || 'Transcripción cortada'}. El audio se sigue guardando y se reintenta solo.` }
      if (!conFireflies) return { punto: 'bg-gray-300', texto: 'Se guarda el audio, pero sin transcribir: falta SONIOX_API_KEY' }
    }
    if (conFireflies) return { punto: 'bg-emerald-500', texto: 'Fireflies está transcribiendo' }
    if (!video || !cerca || r.estado === 'terminada') return null
    if (ff.estado === 'conectando') return { punto: 'bg-amber-400', texto: 'Conectando con Fireflies…' }
    if (ff.estado === 'error') return { punto: 'bg-amber-400', texto: ff.detalle || 'Fireflies no contesta' }
    if (ff.estado === 'buscando') return { punto: 'bg-gray-300', texto: 'Esperando a que Fireflies entre en la videollamada' }
    return { punto: 'bg-gray-300', texto: 'Fireflies no está configurado: graba desde aquí' }
  }
  const est = estadoTexto()

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="flex flex-wrap items-center gap-2">
        {aqui ? (
          <>
            <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
              <span className={`h-2.5 w-2.5 rounded-full ${g.fase === 'grabando' ? 'animate-pulse bg-red-500' : 'bg-amber-400'}`} />
              <span className="tabular-nums" aria-label="Tiempo grabado">
                {reloj(g.ms)}
              </span>
            </span>
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-100" aria-hidden>
              <span className="block h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${Math.min(100, Math.sqrt(g.nivel) * 130)}%` }} />
            </span>
            {g.fase === 'grabando' && (
              <Button variant="outline" className="h-11 rounded-xl sm:h-9" onClick={() => grabador.pausar()}>
                <Pause className="mr-2 h-4 w-4" /> Pausar
              </Button>
            )}
            {g.fase === 'pausado' && (
              <Button className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 sm:h-9" onClick={() => void grabador.seguir()}>
                <Play className="mr-2 h-4 w-4" /> Seguir
              </Button>
            )}
            {(g.fase === 'preparando' || g.fase === 'cerrando') && (
              <span className="flex items-center gap-2 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> {g.fase === 'preparando' ? 'Preparando el micrófono…' : 'Guardando lo último…'}
              </span>
            )}
            {(g.fase === 'grabando' || g.fase === 'pausado') && (
              <Button variant="outline" className="h-11 rounded-xl sm:h-9" onClick={() => void hacer(() => grabador.terminar())}>
                <Square className="mr-2 h-4 w-4" /> Parar la grabación
              </Button>
            )}
          </>
        ) : (
          <>
            {(!video || !puedePestana()) && (
              <Button disabled={enOtra} className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 sm:h-9" onClick={() => void empezar('micro')}>
                <Mic className="mr-2 h-4 w-4" /> {d.grabaciones.length ? 'Grabar otra parte' : 'Grabar la reunión'}
              </Button>
            )}
            {video && cerca && ff.configurado && !conFireflies && r.enlace && r.estado !== 'terminada' && (
              <Button disabled={ocupado} className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 sm:h-9" onClick={() => void hacer(() => pedir(`/api/auditorias/${r.id}/fireflies`, { method: 'POST' }), 'Fireflies está pidiendo entrar: acéptalo en la videollamada.')}>
                Invitar a Fireflies
              </Button>
            )}
            {video && puedePestana() && !conFireflies && (
              <Button disabled={enOtra} variant="outline" className="h-11 rounded-xl sm:h-9" onClick={() => void empezar('pestana')}>
                <MonitorUp className="mr-2 h-4 w-4" /> Grabar desde aquí
              </Button>
            )}
          </>
        )}
        {r.estado === 'en_curso' && g.fase !== 'cerrando' && (
          <Button disabled={ocupado} variant="ghost" className="ml-auto h-11 rounded-xl text-gray-600 sm:h-9" onClick={terminar}>
            Terminar la reunión
          </Button>
        )}
      </div>

      {est && (
        <p className="flex items-start gap-2 text-sm text-gray-600">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${est.punto}`} />
          {est.texto}
        </p>
      )}
      {enOtra && <p className="text-sm text-gray-600">Ya se está grabando otra reunión ({g.titulo}). Termínala antes de grabar esta.</p>}
      {!aqui && !enOtra && r.estado === 'programada' && <p className="text-sm text-gray-500">Avisa al cliente de que se graba antes de empezar.</p>}
      {aqui && g.silencio && g.fase === 'grabando' && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Hace un rato que no se oye nada. Comprueba que el micrófono es el correcto y no está silenciado.</p>}
      {g.error && (aqui || g.fase === 'parado') && (
        <p className="flex items-start justify-between gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {g.error}
          <button className="shrink-0 font-medium underline" onClick={grabador.quitarError}>
            Entendido
          </button>
        </p>
      )}
      {aviso && <p className={`rounded-xl px-3 py-2 text-sm ${aviso.mal ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>{aviso.texto}</p>}
      {salida.fallo && salida.cuantos > 0 && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {salida.fallo}. Lo grabado está a salvo en este navegador y se envía solo al volver la conexión: no borres los datos del navegador.
        </p>
      )}
    </section>
  )
}
