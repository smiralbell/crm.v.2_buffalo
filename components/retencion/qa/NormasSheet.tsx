import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { timeAgo } from './FlowBits'
import ProbarNorma, { AvisoCambio, SaludLinea, type useNormasSalud } from './NormaSalud'
import type { Flow1Public, InboxItem } from '@/lib/retencion/qa/types'

const ORIGEN: Record<InboxItem['origen'], string> = {
  cerebro: 'Cerebro',
  manual: 'Manual',
  tarea: 'Tarea',
  ticket: 'Ticket',
  repo: 'Repositorio',
  mejora: 'Vigilancia',
}

const ACCION: Record<InboxItem['propuesta']['accion'], { t: string; c: string }> = {
  nueva: { t: 'Norma nueva', c: s.tagGreen },
  modificar: { t: 'Modifica', c: s.tagAmber },
  ya_existe: { t: 'Ya existe', c: '' },
  no_es_norma: { t: 'No es norma', c: '' },
}

/**
 * Las normas del cliente (contra lo que Vigilancia compara cada conversación) y la bandeja
 * de propuestas: las del cerebro, las de la semana de Vigilancia y las que se apuntan a mano.
 */
export default function NormasSheet({
  proyectoId,
  isAdmin,
  onCount,
  salud,
}: {
  proyectoId: string
  isAdmin: boolean
  onCount?: (pendientes: number) => void
  /** Números reales y avisos de cambio de cada norma */
  salud: ReturnType<typeof useNormasSalud>
}) {
  const [flow, setFlow] = useState<Flow1Public | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [texto, setTexto] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [showDone, setShowDone] = useState(false)

  const api = `/api/retencion/proyectos/${proyectoId}/flujo-cambios`

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setFlow(d.flow as Flow1Public)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const pending = flow?.inbox.filter((i) => i.estado === 'pendiente') || []
  const decided = flow?.inbox.filter((i) => i.estado !== 'pendiente') || []
  const normas = flow?.normas || []

  useEffect(() => {
    if (flow) onCount?.(pending.length)
  }, [flow, pending.length, onCount])

  const call = async (key: string, body: unknown, ok?: (d: Record<string, unknown>) => string) => {
    setBusy(key)
    setErr('')
    setMsg('')
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error')
      if (d.flow) setFlow(d.flow as Flow1Public)
      else await load()
      if (ok) setMsg(ok(d))
      return d as Record<string, unknown>
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
      return null
    } finally {
      setBusy(null)
    }
  }

  if (!flow) {
    return err ? <p className="text-sm text-red-700">{err}</p> : <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
  }

  return (
    <>
      <p className="text-sm text-gray-600">
        Vigilancia compara cada conversación con estas normas. Si el sistema cambia, apúntalo aquí para que la norma cambie también y no salga como un fallo.
      </p>

      <h4 className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Por revisar · {pending.length}</h4>
      {!pending.length && <p className="text-sm text-gray-500">Nada por revisar.</p>}
      {pending.map((it) => {
        const p = it.propuesta
        const editable = p.accion === 'nueva' || p.accion === 'modificar'
        return (
          <div key={it.id} className={`${s.inboxCard} ${p.conflicto ? s.conflict : ''}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={s.tag}>{ORIGEN[it.origen]}</span>
              <span className={`${s.tag} ${ACCION[p.accion].c}`}>
                {ACCION[p.accion].t}
                {p.norma ? ` ${p.norma}` : ''}
              </span>
              {editable && <span className={`${s.tag} ${p.gravedad === 'alta' ? s.tagRed : ''}`}>{p.gravedad}</span>}
              <span className="ml-auto text-[11px] text-gray-400">{timeAgo(it.created_at)}</span>
            </div>
            <p className="text-sm font-medium text-gray-900">{it.titulo}</p>
            {editable && (
              <textarea
                className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900"
                rows={2}
                disabled={!isAdmin}
                value={edits[it.id] ?? p.regla}
                onChange={(e) => setEdits((m) => ({ ...m, [it.id]: e.target.value }))}
              />
            )}
            {p.conflicto && (
              <p className="flex items-start gap-1.5 text-[13px] text-red-700">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Choca con {p.conflicto}
              </p>
            )}
            {p.motivo && <p className="text-[12px] text-gray-500">{p.motivo}</p>}
            {editable && <ProbarNorma proyectoId={proyectoId} isAdmin={isAdmin} norma={{ regla: edits[it.id] ?? p.regla, gravedad: p.gravedad, code: p.norma || null }} />}
            {isAdmin && (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy === it.id}
                  onClick={() => void call(it.id, { action: 'decide', id: it.id, decision: 'aprobar', regla: edits[it.id] })}
                  className="inline-flex h-9 items-center justify-center rounded-full bg-gray-900 px-4 text-[13px] font-medium text-white disabled:opacity-50"
                >
                  {editable ? 'Aprobar' : 'Entendido'}
                </button>
                <button type="button" disabled={busy === it.id} onClick={() => void call(it.id, { action: 'decide', id: it.id, decision: 'descartar' })} className={ws.hudBtn}>
                  Descartar
                </button>
              </div>
            )}
          </div>
        )
      })}
      {decided.length > 0 && (
        <button type="button" className="self-start text-[13px] text-gray-500 underline-offset-2 hover:underline" onClick={() => setShowDone((v) => !v)}>
          {showDone ? 'Ocultar decididas' : `Ver decididas (${decided.length})`}
        </button>
      )}
      {showDone && (
        <div className={s.list}>
          {decided.map((it) => (
            <div key={it.id} className={s.li}>
              <span className="flex items-center justify-between gap-2">
                <span className="truncate">{it.titulo}</span>
                <span className={`${s.tag} ${it.estado === 'aprobada' ? s.tagGreen : ''}`}>{it.estado}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      {isAdmin && (
        <>
          <h4 className="mt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Apuntar un cambio</h4>
          <textarea
            className="w-full rounded-2xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900"
            rows={3}
            placeholder="Ej.: desde hoy el agente ya no da precios por WhatsApp, deriva a un comercial."
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
          <button
            type="button"
            className="inline-flex h-9 items-center justify-center gap-2 self-start rounded-full bg-gray-900 px-4 text-[13px] font-medium text-white disabled:opacity-50"
            disabled={busy === 'manual' || texto.trim().length < 5}
            onClick={() =>
              void call('manual', { action: 'manual', texto }, (d) => `${(d.items as unknown[] | undefined)?.length ?? 0} propuestas por revisar`).then((d) => {
                if (d) setTexto('')
              })
            }
          >
            {busy === 'manual' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Convertir en norma
          </button>
        </>
      )}

      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}

      <h4 className="mt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Normas · {normas.filter((n) => n.estado === 'activa').length} activas</h4>
      {!normas.length && <p className="text-sm text-gray-500">Aún no hay normas. Se crean al aprobar propuestas.</p>}
      {normas.length > 0 && (
        <div className={s.list}>
          {normas.map((n) => (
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
    </>
  )
}
