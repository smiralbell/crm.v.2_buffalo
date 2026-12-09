import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, FlaskConical, Loader2, Square } from 'lucide-react'
import s from './qa.module.css'
import { readJson } from './http'
import { usd } from './BrainPanel'
import type { NormaAviso } from '@/lib/retencion/qa/norma-avisos'
import type { NormaSalud } from '@/lib/retencion/vigilancia/normas-stats'
import type { PruebaRun, PruebaVeredicto } from '@/lib/retencion/vigilancia/normas-prueba'

/* ───────────── cómo van las normas (números reales + avisos de cambio) ───────────── */

export type SaludData = { dias: number; revisadas: number; normas: Record<string, NormaSalud>; avisos: NormaAviso[] }

export function useNormasSalud(proyectoId: string) {
  const [data, setData] = useState<SaludData | null>(null)
  const [busy, setBusy] = useState(false)
  const api = `/api/retencion/proyectos/${proyectoId}/normas-salud`

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (res.ok) setData(d as SaludData)
    } catch {
      /* los números son un extra: si no cargan, la pantalla sigue igual */
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const ignorar = async (id: string) => {
    setBusy(true)
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ignorar_aviso', id }) })
      const d = await readJson<any>(res)
      if (res.ok) setData((p) => (p ? { ...p, avisos: d.avisos as NormaAviso[] } : p))
    } finally {
      setBusy(false)
    }
  }

  return { data, busy, reload: load, ignorar }
}

const SALUD_ESTILO: Record<NormaSalud['salud'], { t: string; cls: string } | null> = {
  sin_datos: null,
  normal: { t: 'Funciona', cls: s.tagGreen },
  no_salta: { t: 'No salta nunca', cls: '' },
  salta_mucho: { t: 'Salta mucho', cls: s.tagAmber },
  falsas_alarmas: { t: 'Falsas alarmas', cls: s.tagAmber },
}

/** Una línea con lo que ha pasado con la norma en los últimos días. */
export function SaludLinea({ salud, revisadas, dias }: { salud: NormaSalud | undefined; revisadas: number; dias: number }) {
  if (!revisadas) return null
  const lectura = salud?.lectura || `No ha avisado en ninguna de las ${revisadas} conversaciones revisadas en ${dias} días.`
  const estilo = SALUD_ESTILO[salud?.salud ?? (revisadas >= 40 ? 'no_salta' : 'sin_datos')]
  return (
    <span className={`${s.liSub} flex flex-wrap items-center gap-1.5`}>
      {estilo && <span className={`${s.tag} ${estilo.cls}`}>{estilo.t}</span>}
      <span>{lectura}</span>
    </span>
  )
}

/** El aviso «posiblemente desactualizada» de una norma, con sus botones. */
export function AvisoCambio({ aviso, isAdmin, onIgnorar, busy }: { aviso: NormaAviso; isAdmin: boolean; onIgnorar: (id: string) => void; busy?: boolean }) {
  return (
    <span className="flex flex-col gap-1 rounded-2xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200/70">
      <span className="flex items-center gap-1.5 font-medium">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        Posiblemente desactualizada · {aviso.sugerencia === 'retirar' ? 'quizá hay que retirarla' : aviso.sugerencia === 'reescribir' ? 'quizá hay que reescribirla' : 'hay que revisarla'}
      </span>
      <span>
        <b className="font-medium">Qué cambió: </b>
        {aviso.cambio}
      </span>
      <span>{aviso.motivo}</span>
      {isAdmin && (
        <button type="button" disabled={busy} onClick={() => onIgnorar(aviso.id)} className="self-start text-[12px] text-amber-800/70 underline-offset-2 hover:underline disabled:opacity-50">
          Ignorar este aviso
        </button>
      )}
    </span>
  )
}

/* ───────────── probar una norma con conversaciones reales ───────────── */

const VEREDICTO: Record<PruebaVeredicto, { t: string; cls: string }> = {
  se_cumple: { t: 'Se cumple', cls: s.tagGreen },
  salta: { t: 'Avisaría', cls: s.tagAmber },
  salta_mucho: { t: 'Avisaría demasiado', cls: s.tagRed },
  no_aplica: { t: 'Casi nunca sale', cls: '' },
  no_comprobable: { t: 'No se puede comprobar', cls: s.tagAmber },
  sin_datos: { t: 'Pocos datos', cls: '' },
}

export type NormaAProbar = { regla: string; contexto?: string | null; como_comprobar?: string | null; gravedad?: 'alta' | 'media' | 'baja'; code?: string | null }

/**
 * Prueba la norma con una muestra de conversaciones reales que Vigilancia ya revisó:
 * «con esta norma, 3 de 20 habrían fallado» y ejemplos con su cita. No cambia nada.
 */
export default function ProbarNorma({ proyectoId, isAdmin, norma }: { proyectoId: string; isAdmin: boolean; norma: NormaAProbar }) {
  const api = `/api/retencion/proyectos/${proyectoId}/normas-prueba`
  const [run, setRun] = useState<PruebaRun | null>(null)
  const [err, setErr] = useState('')
  const [starting, setStarting] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const poll = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`${api}?prueba=${encodeURIComponent(id)}`)
        const d = await readJson<any>(res)
        if (!res.ok) throw new Error(d.error || 'Error')
        setRun(d.run as PruebaRun)
        if ((d.run as PruebaRun).status === 'running') timer.current = setTimeout(() => void poll(id), 2500)
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Error')
      }
    },
    [api]
  )

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  if (!isAdmin) return null

  const start = async () => {
    if (timer.current) clearTimeout(timer.current)
    setStarting(true)
    setErr('')
    setRun(null)
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'probar', ...norma }) })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error')
      await poll(String(d.id))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    } finally {
      setStarting(false)
    }
  }

  const stop = async () => {
    await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'parar' }) }).catch(() => undefined)
  }

  const running = run?.status === 'running'
  const r = run?.result

  return (
    <span className="flex flex-col gap-2">
      <span className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={s.btn} disabled={starting || running} onClick={() => void start()}>
          {starting || running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
          Probar con conversaciones reales
        </button>
        {running && (
          <>
            <span className="text-[12px] text-gray-500">
              Leyendo {run?.progress?.done ?? 0} de {run?.progress?.total ?? '…'} conversaciones
            </span>
            <button type="button" className="inline-flex items-center gap-1 text-[12px] text-gray-400 hover:text-gray-700" onClick={() => void stop()}>
              <Square className="h-3 w-3" /> Parar
            </button>
          </>
        )}
      </span>

      {run && run.status === 'error' && <span className="text-[13px] text-red-700">{run.error || 'No se pudo hacer la prueba.'}</span>}
      {run && run.status === 'stopped' && <span className="text-[13px] text-gray-500">Prueba parada.</span>}
      {err && <span className="text-[13px] text-red-700">{err}</span>}

      {r && run?.status === 'ok' && (
        <span className="flex flex-col gap-2 rounded-2xl bg-gray-50 px-3 py-2.5 ring-1 ring-black/5">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className={`${s.tag} ${VEREDICTO[r.veredicto].cls}`}>{VEREDICTO[r.veredicto].t}</span>
            <span className="text-[13px] font-medium text-gray-900">{r.lectura}</span>
          </span>
          <span className="flex flex-wrap gap-1.5 text-[12px] text-gray-600">
            <span className={`${s.tag} ${r.incumplen ? s.tagRed : ''}`}>{r.incumplen} fallan</span>
            <span className={`${s.tag} ${r.dudas ? s.tagAmber : ''}`}>{r.dudas} con dudas</span>
            <span className={`${s.tag} ${r.cumplen ? s.tagGreen : ''}`}>{r.cumplen} la cumplen</span>
            <span className={s.tag}>{r.no_aplica} no tocan el tema</span>
            <span className="self-center text-gray-400">
              · {r.leidas} leídas{run.usage?.cost_usd != null ? ` · ${usd(run.usage.cost_usd)}` : ''}
            </span>
          </span>
          {r.ejemplos.length > 0 && (
            <span className="flex flex-col gap-1.5">
              {r.ejemplos.map((e) => (
                <span key={`${e.fuente}-${e.conv_id}`} className="rounded-xl bg-white px-2.5 py-2 text-[12.5px] text-gray-700 ring-1 ring-black/5">
                  <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400">
                    <span className={`${s.tag} ${e.resultado === 'incumple' ? s.tagRed : s.tagAmber}`}>{e.resultado === 'incumple' ? 'Fallaría' : 'Duda'}</span>
                    {e.fuente} · {e.conv_id}
                    {e.at ? ` · ${new Date(e.at).toLocaleDateString('es-ES')}` : ''}
                  </span>
                  {e.porque && <span className="mt-0.5 block">{e.porque}</span>}
                  {e.cita && <span className="mt-0.5 block italic text-gray-500">«{e.cita}»</span>}
                </span>
              ))}
            </span>
          )}
          <span className="text-[11.5px] text-gray-400">Es una muestra: orienta, no sentencia. No se ha cambiado ninguna norma ni conversación.</span>
        </span>
      )}
    </span>
  )
}
