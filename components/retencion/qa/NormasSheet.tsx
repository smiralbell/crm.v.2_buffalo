import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import s from './qa.module.css'
import { readJson } from './http'
import { AvisoCambio, SaludLinea, type useNormasSalud } from './NormaSalud'
import VaciarNormas from './VaciarNormas'
import type { Vaciado } from '@/lib/retencion/vigilancia/normas-vaciar'
import type { Flow1Public, InboxItem } from '@/lib/retencion/qa/types'

const ORIGEN: Record<InboxItem['origen'], string> = {
  cerebro: 'Cerebro',
  manual: 'Manual',
  tarea: 'Tarea',
  ticket: 'Ticket',
  repo: 'Repositorio',
  mejora: 'Vigilancia',
}

/**
 * Las normas que Vigilancia comprueba en cada conversación: solo las que ya están aprobadas.
 * Todo lo nuevo (a mano, tareas, cerebro, Vigilancia, tickets) pasa antes por el filtro.
 * Cada una enseña cómo le va (avisos y falsas alarmas de los últimos 30 días) y si un cambio del
 * sistema puede haberla dejado desactualizada.
 */
export default function NormasSheet({
  proyectoId,
  isAdmin,
  salud,
  onCambio,
}: {
  proyectoId: string
  isAdmin: boolean
  /** Números reales y avisos de cambio de cada norma */
  salud: ReturnType<typeof useNormasSalud>
  /** Al vaciar o recuperar, para que el mapa se ponga al día */
  onCambio?: () => void
}) {
  const [flow, setFlow] = useState<Flow1Public | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [verInactivas, setVerInactivas] = useState(false)
  const [vaciado, setVaciado] = useState<Vaciado | null>(null)

  const api = `/api/retencion/proyectos/${proyectoId}/flujo-cambios`

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setFlow(d.flow as Flow1Public)
      setVaciado((d.vaciado as Vaciado | null) ?? null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const call = async (key: string, body: unknown) => {
    setBusy(key)
    setErr('')
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error')
      if (d.flow) setFlow(d.flow as Flow1Public)
      else await load()
      if (d.vaciado !== undefined) setVaciado((d.vaciado as Vaciado | null) ?? null)
      onCambio?.()
      return true
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
      return false
    } finally {
      setBusy(null)
    }
  }

  if (!flow) {
    return err ? <p className="text-sm text-red-700">{err}</p> : <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
  }

  const activas = flow.normas.filter((n) => n.estado === 'activa')
  const otras = flow.normas.filter((n) => n.estado !== 'activa')
  const visibles = verInactivas ? flow.normas : activas

  return (
    <>
      {err && <p className="text-sm text-red-700">{err}</p>}
      <h4 className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
        Normas activas · {activas.length}
        {salud.data && salud.data.avisos.length > 0 ? ` · ${salud.data.avisos.length} posiblemente desactualizada${salud.data.avisos.length === 1 ? '' : 's'}` : ''}
      </h4>
      {!activas.length && <p className="text-sm text-gray-500">Aún no hay normas aprobadas. Añade textos, tareas o propuestas, pásalos por el filtro y aprueba lo que valga.</p>}
      {visibles.length > 0 && (
        <div className={s.list}>
          {visibles.map((n) => (
            <div key={n.id} className={s.li} style={n.estado !== 'activa' ? { opacity: 0.55 } : undefined}>
              <span className="flex items-center justify-between gap-2">
                <span className={s.src}>{n.code}</span>
                <span className="flex items-center gap-1">
                  {n.estado === 'sustituida' && <span className={s.tag}>sustituida</span>}
                  {n.estado === 'retirada' && <span className={`${s.tag} ${s.tagAmber}`}>retirada</span>}
                  <span className={`${s.tag} ${n.gravedad === 'alta' ? s.tagRed : ''}`}>{n.gravedad}</span>
                </span>
              </span>
              <span>{n.regla}</span>
              {n.contexto && (
                <span className={s.liSub}>
                  <b className="font-medium text-gray-600">Por qué: </b>
                  {n.contexto}
                </span>
              )}
              {n.como_comprobar && (
                <span className={s.liSub}>
                  <b className="font-medium text-gray-600">Cómo se comprueba: </b>
                  {n.como_comprobar}
                </span>
              )}
              <span className={s.liSub}>{[n.area, n.canal, ORIGEN[n.origen_tipo]].filter(Boolean).join(' · ')}</span>
              {n.estado === 'activa' && salud.data && <SaludLinea salud={salud.data.normas[n.code]} revisadas={salud.data.revisadas} dias={salud.data.dias} />}
              {n.estado === 'activa' &&
                salud.data?.avisos
                  .filter((a) => a.code === n.code)
                  .map((a) => <AvisoCambio key={a.id} aviso={a} isAdmin={isAdmin} busy={salud.busy} onIgnorar={(id) => void salud.ignorar(id)} />)}
              {isAdmin && n.estado !== 'sustituida' && (
                <button
                  type="button"
                  className="self-start text-[12px] text-gray-400 hover:text-gray-700 disabled:opacity-50"
                  disabled={busy === `n-${n.code}`}
                  onClick={() => {
                    if (n.estado === 'activa' && !window.confirm(`¿Retirar ${n.code}? La auditoría dejará de usarla. No se borra: puedes reactivarla.`)) return
                    void call(`n-${n.code}`, { action: n.estado === 'activa' ? 'retirar' : 'reactivar', code: n.code })
                  }}
                >
                  {n.estado === 'activa' ? 'Retirar' : 'Reactivar'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {otras.length > 0 && (
        <button type="button" className="self-start text-[13px] text-gray-500 underline-offset-2 hover:underline" onClick={() => setVerInactivas((v) => !v)}>
          {verInactivas ? 'Ocultar las retiradas y sustituidas' : `Ver las retiradas y sustituidas (${otras.length})`}
        </button>
      )}
      {isAdmin && (
        <VaciarNormas
          activas={activas.length}
          hayAlgo={flow.normas.length > 0 || flow.inbox_pendientes > 0}
          ultimo={vaciado}
          busy={busy === 'vaciar'}
          onVaciar={() => call('vaciar', { action: 'vaciar', confirmacion: 'VACIAR' })}
          onDeshacer={(id) => call('vaciar', { action: 'deshacer_vaciado', id })}
        />
      )}
    </>
  )
}
