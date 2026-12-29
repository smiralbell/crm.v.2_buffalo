import { useCallback, useEffect, useMemo, useState } from 'react'
import { nombresDe } from '@/lib/auditoria/ficha'
import type { Reunion } from '@/lib/auditoria/types'
import ApisReunion from './apis/ApisReunion'
import InvestigarApiDialog, { type PartidaApi } from './apis/InvestigarApiDialog'
import Evaluaciones from './viabilidad/Evaluaciones'
import EvaluarDialog, { type PartidaEvaluar } from './viabilidad/EvaluarDialog'
import BarraGrabacion from './BarraGrabacion'
import FichaViva from './FichaViva'
import Grabaciones from './Grabaciones'
import Indicadores from './Indicadores'
import Preguntas from './Preguntas'
import Transcripcion from './Transcripcion'
import { grabador } from './grabar/grabador'
import { useGrabador } from './grabar/useGrabador'
import { useDirecto } from './useDirecto'

/** Durante la reunión: lo que se dice, lo que se va sabiendo y qué conviene preguntar. */
export default function EnDirecto({ r, onEstado }: { r: Reunion; onEstado: () => void }) {
  const g = useGrabador()
  const aqui = g.reunionId === r.id
  const { d, error, refrescar, accion, masPreguntas } = useDirecto(r.id, r.estado === 'en_curso' || (aqui && g.fase !== 'parado'))
  // Lista nueva cada vez: tocar dos veces el mismo dato vuelve a llevar al fragmento
  const [resaltado, setResaltado] = useState<number[]>()
  const ver = useCallback((segs: number[]) => setResaltado([...segs]), [])

  const [api, setApi] = useState<PartidaApi | null>(null)
  const [apisVersion, setApisVersion] = useState(0)
  const investigar = useCallback((segs: number[]) => setApi({ segs }), [])

  const [evaluando, setEvaluando] = useState<PartidaEvaluar | null>(null)
  const [evalVersion, setEvalVersion] = useState(0)
  const evaluar = useCallback((segs: number[]) => setEvaluando({ segs }), [])
  const textoDe = (segs?: number[]) => (segs?.length ? (d?.segmentos ?? []).filter((s) => segs.includes(s.id)).map((s) => s.texto).join(' ') : '')

  // Empezar o terminar cambia el estado de la reunión: se avisa a la sala
  const estado = d?.estado
  useEffect(() => {
    if (estado && estado !== r.estado) onEstado()
  }, [estado, r.estado, onEstado])

  const segmentos = d?.segmentos
  const claves = useMemo(() => new Set((segmentos ?? []).map((s) => `${s.en}|${s.texto}`)), [segmentos])
  useEffect(() => {
    if (aqui) grabador.limpiarRecientes(claves)
  }, [aqui, claves, g.recientes])
  const vivas = useMemo(() => (aqui ? [...g.recientes.filter((s) => !claves.has(`${s.en}|${s.texto}`)), ...(g.parcial ? [g.parcial] : [])] : []), [aqui, g.recientes, g.parcial, claves])
  const hablantes = useMemo(() => Array.from(new Set((segmentos ?? []).map((s) => s.hablante))), [segmentos])
  const ficha = d?.ficha
  const nombres = useMemo(() => (ficha ? nombresDe(ficha) : {}), [ficha])

  if (!d || !ficha) return <p className="py-10 text-center text-sm text-gray-500">{error || 'Cargando…'}</p>
  return (
    <div className="space-y-4">
      <BarraGrabacion r={r} d={d} onCambio={() => void refrescar()} />
      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{error}</p>}
      {!d.ia && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">Falta OPENROUTER_API_KEY: la ficha y las preguntas no se rellenan solas, pero puedes apuntar a mano.</p>}
      {d.ia && d.analisis_error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">La IA no ha podido leer lo último. Se reintenta sola; la transcripción sigue guardándose.</p>}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <Preguntas ficha={ficha} analizando={d.analizando} onAccion={(a) => void accion(a)} onMas={masPreguntas} onVer={ver} onEvaluar={(p) => setEvaluando({ pregunta: [p.texto, p.motivo].filter(Boolean).join(' '), segs: p.segs })} />
          <Indicadores ficha={ficha} onAccion={(a) => void accion(a)} onVer={ver} />
          <ApisReunion reunionId={r.id} ficha={ficha} version={apisVersion} onAccion={(a) => void accion(a)} onInvestigar={setApi} onVer={ver} onListo={() => void refrescar()} />
          <Evaluaciones reunionId={r.id} ficha={ficha} version={evalVersion} onEvaluar={setEvaluando} />
          <FichaViva ficha={ficha} hablantes={hablantes} onAccion={(a) => void accion(a)} onVer={ver} />
        </div>
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="space-y-4 lg:sticky lg:top-4">
            <Transcripcion
              reunionId={r.id}
              segmentos={d.segmentos}
              vivas={vivas}
              nombres={nombres}
              resaltado={resaltado}
              vacio={r.estado === 'terminada' ? 'De esta reunión no hay transcripción.' : 'Aquí irá saliendo lo que se diga, con quién lo dice.'}
              onCorregido={() => void refrescar()}
              onInvestigar={investigar}
              onEvaluar={evaluar}
            />
            <Grabaciones reunionId={r.id} grabaciones={d.grabaciones} soniox={d.soniox} onCambio={() => void refrescar()} />
          </div>
        </div>
      </div>
      <EvaluarDialog
        partida={evaluando}
        reunionId={r.id}
        fragmento={textoDe(evaluando?.segs)}
        onCerrar={() => setEvaluando(null)}
        onLanzada={() => {
          setEvaluando(null)
          setEvalVersion((n) => n + 1)
        }}
      />
      <InvestigarApiDialog
        partida={api}
        reunionId={r.id}
        fragmento={textoDe(api?.segs)}
        onCerrar={() => setApi(null)}
        onLanzada={() => {
          setApi(null)
          setApisVersion((n) => n + 1)
          void refrescar()
        }}
      />
    </div>
  )
}
