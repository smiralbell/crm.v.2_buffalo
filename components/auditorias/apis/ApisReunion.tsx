import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Loader2, Plus, Quote, X } from 'lucide-react'
import { clavePrograma, type ApiGuardada } from '@/lib/auditoria/apis'
import type { Accion, Ficha } from '@/lib/auditoria/ficha'
import Panel from '../Panel'
import { pedir } from '../pedir'
import ApiDetalle, { EtiquetaViabilidad } from './ApiDetalle'
import type { PartidaApi } from './InvestigarApiDialog'

/** Los programas con los que hay que conectarse en este proyecto y si se puede. */
export default function ApisReunion({
  reunionId,
  ficha,
  version,
  onAccion,
  onInvestigar,
  onVer,
  onListo,
}: {
  reunionId: string
  ficha: Ficha
  /** Sube cuando se lanza una investigación, para volver a preguntar */
  version: number
  onAccion: (a: Accion) => void
  onInvestigar: (p: PartidaApi) => void
  onVer: (segs: number[]) => void
  onListo: () => void
}) {
  const [apis, setApis] = useState<ApiGuardada[]>([])
  const [abierta, setAbierta] = useState<string | null>(null)

  const cargar = useCallback(
    () =>
      pedir<{ apis: ApiGuardada[] }>(`/api/apis?reunion_id=${reunionId}`)
        .then((d) => setApis(d.apis))
        .catch(() => undefined),
    [reunionId]
  )
  useEffect(() => void cargar(), [cargar, version])
  const enMarcha = apis.some((a) => a.estado === 'en_marcha')
  useEffect(() => {
    if (!enMarcha) return
    const t = window.setInterval(() => void cargar(), 5000)
    return () => {
      window.clearInterval(t)
      // Al acabar cambia la viabilidad de la ficha
      onListo()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enMarcha, cargar])

  const vivas = ficha.integraciones.filter((i) => !i.quitada)
  const programas = Array.from(new Map(vivas.map((i) => [clavePrograma(i.programa), i.programa])))
  // Investigadas en esta reunión que no tienen una conexión en la ficha
  const sueltas = apis.filter((a) => !programas.some(([k]) => k === clavePrograma(a.programa)))
  const detalle = apis.find((a) => a.id === abierta) ?? null

  const Estado = ({ a, programa, operaciones, segs }: { a?: ApiGuardada; programa: string; operaciones: string[]; segs: number[] }) =>
    a ? (
      <button className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50" onClick={() => setAbierta(a.id)}>
        {a.estado === 'en_marcha' ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Investigando
          </>
        ) : (
          <>
            {a.estado === 'error' ? 'Ha fallado' : 'Ver'} <ChevronRight className="h-4 w-4" />
          </>
        )}
      </button>
    ) : (
      <button className="h-9 shrink-0 rounded-xl px-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50" onClick={() => onInvestigar({ programa, operaciones, segs })}>
        Investigar
      </button>
    )

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">Programas que conectar</h2>
        <button className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-600 hover:bg-gray-100 sm:h-8" onClick={() => onInvestigar({})}>
          <Plus className="h-4 w-4" /> Investigar API
        </button>
      </div>
      {!programas.length && !sueltas.length && <p className="text-sm text-gray-500">Cuando se hable de un programa que haya que conectar, saldrá aquí para investigarlo.</p>}
      <ul className="space-y-3">
        {programas.map(([clave, programa]) => {
          const suyas = vivas.filter((i) => clavePrograma(i.programa) === clave)
          return (
            <li key={clave}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-medium text-gray-900">{programa}</span>
                <Estado a={apis.find((a) => clavePrograma(a.programa) === clave)} programa={programa} operaciones={suyas.map((i) => i.operacion)} segs={suyas.flatMap((i) => i.segs).slice(0, 12)} />
              </div>
              <ul>
                {suyas.map((i) => (
                  <li key={i.id} className="flex items-center gap-1 text-sm text-gray-700">
                    <span className="min-w-0 flex-1">{i.operacion}</span>
                    <EtiquetaViabilidad v={i.viabilidad} />
                    {i.segs.length > 0 && (
                      <button className="p-2 text-gray-400 hover:text-gray-800" aria-label="Ver dónde se dice" title="Ver dónde se dice" onClick={() => onVer(i.segs)}>
                        <Quote className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button className="p-2 text-gray-400 hover:text-gray-800" aria-label={`Quitar «${i.operacion}»`} title="No hace falta" onClick={() => onAccion({ que: 'integracion_quitar', id: i.id })}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
        {sueltas.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm font-medium text-gray-900">{a.programa}</span>
            <Estado a={a} programa={a.programa} operaciones={[]} segs={[]} />
          </li>
        ))}
      </ul>
      <Panel abierto={Boolean(detalle)} onCerrar={() => setAbierta(null)} titulo={detalle?.programa ?? ''} ancho="sm:max-w-2xl">
        {detalle && (
          <ApiDetalle
            a={detalle}
            onCambio={(a) => {
              setApis((xs) => xs.map((x) => (x.id === a.id ? a : x)))
              onListo()
            }}
          />
        )}
      </Panel>
    </section>
  )
}
