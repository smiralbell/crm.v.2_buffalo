import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, Plus, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { RESPONSABLES, STAGE_LABEL, VENTAS_CANALES, iniciales, type VentasCanal, type VentasStageKey } from '@/lib/ventas/config'
import type { VentasBoard, VentasCard } from '@/lib/ventas/types'
import { Cargando, Fallo, STAGE_TONO, TARJETA_REPITE, eur, fechaCorta } from '@/components/ventas/shared'
import VentasCardDrawer, { MotivoDialog } from '@/components/ventas/VentasCardDrawer'
import TraerTarjetas from '@/components/ventas/TraerTarjetas'
import NuevoLeadDialog from '@/components/ventas/NuevoLeadDialog'

const diaCorto = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })

/** La línea de abajo de la tarjeta: el próximo paso (o la reunión, en R1/R2 agendada) */
function Siguiente({ c }: { c: VentasCard }) {
  if ((c.stage === 'r1_agendada' || c.stage === 'r2_agendada') && c.reunion && !c.proximo_paso) {
    return <span className="text-gray-600">{fechaCorta(c.reunion.start)}</span>
  }
  if (c.stage === 'ganado' || c.stage === 'perdido') return null
  if (!c.proximo_paso && !c.proximo_fecha) return <span className="font-medium text-amber-600">Sin próximo paso</span>
  const txt = `${c.proximo_paso || 'Próximo paso'}${c.proximo_fecha ? ` · ${diaCorto(c.proximo_fecha)}` : ''}`
  return <span className={cn('truncate', c.vencido ? 'font-medium text-red-600' : 'text-gray-600')}>{c.vencido ? `Vencido: ${txt}` : txt}</span>
}

function Tarjeta({ c, onOpen }: { c: VentasCard; onOpen: () => void }) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/card', c.id)}
      onClick={onOpen}
      className={cn(
        'w-full rounded-xl border border-l-4 p-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:shadow-md',
        c.repite ? TARJETA_REPITE : STAGE_TONO[c.stage].tarjeta,
        c.parada && 'ring-2 ring-red-300'
      )}
    >
      {c.repite && (
        <div className="mb-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-yellow-400 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-yellow-950">★ Cliente</span>
        </div>
      )}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-gray-900">{c.nombre}</div>
          <div className="truncate text-[13px] text-gray-500">
            {c.empresa || '—'}
            {c.conceptos?.length > 1 && <span className="text-gray-400"> · {c.conceptos.length} conceptos</span>}
          </div>
        </div>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-gray-600 ring-1 ring-gray-200" title={`Responsable: ${c.responsable}`}>
          {iniciales(c.responsable)}
        </span>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
        <span className="shrink-0 font-medium tabular-nums text-gray-900">{c.amount ? eur(c.amount) : ''}</span>
        <Siguiente c={c} />
      </div>
      {c.parada && <div className="mt-1.5 text-[11px] font-medium text-red-600">{c.dias_sin_tocar} días sin tocar</div>}
    </button>
  )
}

const selectCls = 'h-9 cursor-pointer appearance-none rounded-xl border border-gray-200 bg-white px-3 pr-8 text-sm font-medium text-gray-700'

export default function VentasPipeline({ reloadToken = 0 }: { reloadToken?: number }) {
  const [board, setBoard] = useState<VentasBoard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [canal, setCanal] = useState<VentasCanal | 'todos'>('todos')
  const [responsable, setResponsable] = useState<string>('todos')
  const [tipo, setTipo] = useState<'todos' | 'nuevos' | 'repiten'>('todos')
  const [buscar, setBuscar] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const [verPerdidos, setVerPerdidos] = useState(false)
  const [pendientePerdido, setPendientePerdido] = useState<string | null>(null)
  const [nuevo, setNuevo] = useState<VentasStageKey | null>(null)
  const [traer, setTraer] = useState(false)
  const [tick, setTick] = useState(0)

  const cargar = useCallback(() => setTick((n) => n + 1), [])

  useEffect(() => {
    let alive = true
    fetch('/api/ventas/board')
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Error')
        return j as VentasBoard
      })
      .then((b) => alive && (setBoard(b), setError(null)))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [reloadToken, tick])

  const cards = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return (board?.cards ?? []).filter(
      (c) =>
        (canal === 'todos' || c.canal === canal) &&
        (responsable === 'todos' || c.responsable === responsable) &&
        (tipo === 'todos' || (tipo === 'repiten') === c.repite) &&
        (!q || `${c.nombre} ${c.empresa || ''} ${c.email || ''}`.toLowerCase().includes(q))
    )
  }, [board, canal, responsable, tipo, buscar])

  const mover = async (cardId: string, to: VentasStageKey, extra?: { motivo: string; nota: string | null }) => {
    if (to === 'perdido' && !extra) {
      setPendientePerdido(cardId)
      return
    }
    setBoard((b) => (b ? { ...b, cards: b.cards.map((c) => (c.id === cardId ? { ...c, stage: to, dias_en_etapa: 0, dias_sin_tocar: 0, parada: false } : c)) } : b))
    const r = await fetch(`/api/ventas/cards/${cardId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'move', to, ...(extra || {}) }),
    })
    if (!r.ok) {
      const j = await r.json().catch(() => ({}))
      alert(j.error || 'No se pudo mover')
    }
    cargar()
  }

  if (error) return <Fallo texto={error} />
  if (!board) return <Cargando />

  const enJuego = cards.filter((c) => c.stage !== 'ganado' && c.stage !== 'perdido').reduce((s, c) => s + c.amount, 0)
  const sinPaso = cards.filter((c) => c.stage !== 'ganado' && c.stage !== 'perdido' && !c.proximo_paso && !c.proximo_fecha && !c.reunion).length
  const podridas = cards.filter((c) => c.parada).length
  const columnas = board.stages.filter((s) => s.key !== 'perdido')
  const perdidos = cards.filter((c) => c.stage === 'perdido')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setNuevo('nuevo')} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gray-900 px-3 text-sm font-medium text-white hover:bg-gray-800">
          <Plus className="h-4 w-4" /> Añadir lead
        </button>
        <div className="relative">
          <select value={canal} onChange={(e) => setCanal(e.target.value as VentasCanal | 'todos')} className={selectCls} aria-label="Canal">
            <option value="todos">Todos los canales</option>
            {VENTAS_CANALES.filter((c) => c.activo).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
        </div>
        <div className="relative">
          <select value={responsable} onChange={(e) => setResponsable(e.target.value)} className={selectCls} aria-label="Responsable">
            <option value="todos">Todo el equipo</option>
            {RESPONSABLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
        </div>
        <div className="relative">
          <select value={tipo} onChange={(e) => setTipo(e.target.value as 'todos' | 'nuevos' | 'repiten')} className={selectCls} aria-label="Tipo de cliente">
            <option value="todos">Nuevos y que repiten</option>
            <option value="nuevos">Solo clientes nuevos</option>
            <option value="repiten">Solo clientes que repiten</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar nombre o empresa" className="h-9 w-56 rounded-xl border border-gray-200 bg-white pl-8 pr-3 text-sm" />
        </div>
        <div className="ml-auto flex flex-wrap gap-2 text-sm">
          <span className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-gray-600">
            En juego <b className="ml-1 text-gray-900">{eur(enJuego)}</b>
          </span>
          {podridas > 0 && <span className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-red-700">{podridas} sin tocar</span>}
          {sinPaso > 0 && <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-800">{sinPaso} sin próximo paso</span>}
        </div>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-4">
        {columnas.map((s) => {
          let col = cards.filter((c) => c.stage === s.key)
          if (s.key === 'ganado') col = col.filter((c) => (c.dias_en_etapa ?? 0) <= 31)
          const total = col.reduce((sum, c) => sum + c.amount, 0)
          const tono = STAGE_TONO[s.key]
          return (
            <div
              key={s.key}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/card')
                if (id) void mover(id, s.key)
              }}
              className={cn('flex w-[268px] shrink-0 flex-col overflow-hidden rounded-2xl', tono.fondo)}
            >
              <div className={cn('px-3 pb-2.5 pt-2', tono.barra, tono.texto)}>
                <div className="text-[10px] font-semibold uppercase tracking-wider opacity-80">{tono.fase}</div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold">{STAGE_LABEL[s.key]}</span>
                  <span className="rounded-full bg-white/25 px-2 text-xs font-semibold tabular-nums">{col.length}</span>
                </div>
                <div className="text-xs tabular-nums opacity-90">
                  {total ? eur(total) : ' '}
                  {s.key === 'ganado' && ' · últimos 30 días'}
                </div>
              </div>
              <div className="flex-1 space-y-2 p-2">
                {col.map((c) => (
                  <Tarjeta key={c.id} c={c} onOpen={() => setAbierta(c.id)} />
                ))}
                {s.key !== 'ganado' && (
                  <button type="button" onClick={() => setNuevo(s.key)} className="flex w-full items-center justify-center gap-1 rounded-xl py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 hover:text-gray-900">
                    <Plus className="h-3.5 w-3.5" /> Añadir
                  </button>
                )}
              </div>
            </div>
          )
        })}

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const id = e.dataTransfer.getData('text/card')
            if (id) void mover(id, 'perdido')
          }}
          className={cn('flex w-[268px] shrink-0 flex-col overflow-hidden rounded-2xl', STAGE_TONO.perdido.fondo)}
        >
          <button type="button" onClick={() => setVerPerdidos((v) => !v)} className={cn('px-3 pb-2.5 pt-2 text-left', STAGE_TONO.perdido.barra, STAGE_TONO.perdido.texto)}>
            <div className="text-[10px] font-semibold uppercase tracking-wider opacity-80">Fuera</div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold">Perdido</span>
              <span className="rounded-full bg-white/25 px-2 text-xs font-semibold tabular-nums">{perdidos.length}</span>
            </div>
            <div className="text-xs opacity-90">{verPerdidos ? 'Ocultar' : 'Ver'} · suelta aquí para perder</div>
          </button>
          {verPerdidos && (
            <div className="space-y-2 p-2">
              {perdidos.map((c) => (
                <Tarjeta key={c.id} c={c} onOpen={() => setAbierta(c.id)} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-gray-400">
        {board.pruebas > 0 && <span>{board.pruebas} tarjeta(s) marcadas como prueba no se enseñan ni cuentan.</span>}
        <button type="button" onClick={() => setTraer(true)} className="underline hover:text-gray-600">
          Traer tarjetas del pipeline anterior
        </button>
      </div>

      {abierta && <VentasCardDrawer cardId={abierta} onClose={() => setAbierta(null)} onChanged={cargar} />}
      {nuevo && (
        <NuevoLeadDialog
          etapa={nuevo}
          onClose={() => setNuevo(null)}
          onCreated={(id) => {
            setNuevo(null)
            cargar()
            if (id) setAbierta(id)
          }}
        />
      )}
      {traer && <TraerTarjetas onClose={() => setTraer(false)} onDone={cargar} />}
      {pendientePerdido && (
        <MotivoDialog
          onCancel={() => setPendientePerdido(null)}
          onConfirm={(motivo, nota) => {
            const id = pendientePerdido
            setPendientePerdido(null)
            void mover(id, 'perdido', { motivo, nota })
          }}
        />
      )}
    </div>
  )
}
