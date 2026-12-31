import { useEffect, useState } from 'react'
import { ExternalLink, Plus, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ATTRIBUTION_CHANNELS, ATTRIBUTION_VIAS } from '@/lib/marketing/attribution.types'
import { LOST_REASONS } from '@/lib/marketing/sales.types'
import { STAGE_LABEL, MEDIOS_CONTACTO, RESPONSABLES, VENTAS_STAGES, sumaConceptos, type MedioContacto, type VentasStageKey } from '@/lib/ventas/config'
import type { VentasCard } from '@/lib/ventas/types'
import { Cargando, eur, fechaCorta, haceDias } from '@/components/ventas/shared'


type Historial = { id: string; kind: string; title: string; body: string | null; created_by: string | null; created_at: string }

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-200'
const label = 'mb-1 block text-xs font-medium text-gray-500'

export function MotivoDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: (motivo: string, nota: string | null) => void }) {
  const [motivo, setMotivo] = useState('')
  const [nota, setNota] = useState('')
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-gray-900">¿Por qué se pierde?</h3>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {LOST_REASONS.map((r) => (
            <button
              key={r.id}
              onClick={() => setMotivo(r.id)}
              className={cn('rounded-lg border px-3 py-2 text-left text-sm', motivo === r.id ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 hover:bg-gray-50')}
            >
              {r.label}
            </button>
          ))}
        </div>
        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder={motivo === 'momento' ? 'Cuándo volver a llamar (p. ej. «en abril»)' : 'Nota (opcional)'}
          className="mt-3 h-16 w-full rounded-lg border border-gray-200 p-2 text-sm"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100">
            Cancelar
          </button>
          <button disabled={!motivo} onClick={() => onConfirm(motivo, nota.trim() || null)} className="rounded-lg bg-gray-900 px-3 py-2 text-sm text-white disabled:opacity-40">
            Marcar perdido
          </button>
        </div>
      </div>
    </div>
  )
}

export default function VentasCardDrawer({ cardId, onClose, onChanged }: { cardId: string; onClose: () => void; onChanged: () => void }) {
  const [card, setCard] = useState<VentasCard | null>(null)
  const [historial, setHistorial] = useState<Historial[]>([])
  const [form, setForm] = useState<Record<string, string>>({})
  const [medio, setMedio] = useState<MedioContacto>('whatsapp')
  const [notaContacto, setNotaContacto] = useState('')
  const [paso, setPaso] = useState({ texto: '', fecha: '' })
  const [pasoContacto, setPasoContacto] = useState({ texto: '', fecha: '' })
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [perdiendo, setPerdiendo] = useState(false)
  const [quitando, setQuitando] = useState(false)
  // Desglose: filas en texto mientras se editan
  const [conceptos, setConceptos] = useState<{ nombre: string; setup: string; mensual: string }[]>([])
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    fetch(`/api/ventas/cards/${cardId}`)
      .then((r) => r.json())
      .then((j) => {
        if (!alive || !j.card) return
        const c = j.card as VentasCard
        setCard(c)
        setHistorial(j.historial || [])
        setPaso({ texto: c.proximo_paso || '', fecha: c.proximo_fecha ? c.proximo_fecha.slice(0, 10) : '' })
        setConceptos((c.conceptos || []).map((x) => ({ nombre: x.nombre, setup: x.setup ? String(x.setup) : '', mensual: x.mensual ? String(x.mensual) : '' })))
        setForm({
          nombre: c.nombre === 'Sin nombre' ? '' : c.nombre,
          empresa: c.empresa || '',
          email: c.email || '',
          telefono: c.telefono || '',
          amount: c.amount ? String(c.amount) : '',
          mensualidad: c.mensualidad ? String(c.mensualidad) : '',
          notas: c.notas || '',
        })
      })
    return () => {
      alive = false
    }
  }, [cardId, tick])

  const send = async (method: 'PATCH' | 'POST', body: Record<string, unknown>) => {
    setGuardando(true)
    setError(null)
    try {
      const r = await fetch(`/api/ventas/cards/${cardId}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar')
      setTick((n) => n + 1)
      onChanged()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
      return false
    } finally {
      setGuardando(false)
    }
  }

  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))
  const guardarDatos = () =>
    send('PATCH', {
      nombre: form.nombre || null,
      empresa: form.empresa || null,
      email: form.email || null,
      telefono: form.telefono || null,
      // Con desglose, importe y mensualidad salen de los conceptos: no se mandan a mano
      ...(card?.conceptos?.length ? {} : { amount: num(form.amount), mensualidad: num(form.mensualidad) }),
      notas: form.notas || null,
    })

  const filasConceptos = conceptos.map((c) => ({ nombre: c.nombre.trim(), setup: num(c.setup) ?? 0, mensual: num(c.mensual) ?? 0 }))
  const conceptosValidos = filasConceptos.every((c) => c.nombre && Number.isFinite(c.setup) && Number.isFinite(c.mensual) && c.setup >= 0 && c.mensual >= 0)
  const totalConceptos = sumaConceptos(filasConceptos)
  const guardarConceptos = () => send('PATCH', { conceptos: filasConceptos })

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={onClose}>
      <aside className="flex h-full w-full max-w-[460px] flex-col overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!card ? (
          <Cargando />
        ) : (
          <>
            <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-5 py-4">
              <div className="min-w-0">
                {card.repite && (
                  <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-yellow-400 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-yellow-950">
                    ★ Cliente que repite
                  </span>
                )}
                <h2 className="truncate text-lg font-semibold text-gray-900">{card.nombre}</h2>
                <p className="truncate text-sm text-gray-500">{card.empresa || 'Sin empresa'}</p>
              </div>
              <div className="flex items-center gap-1">
                {card.lead_id && (
                  <a href={`/leads/${card.lead_id}`} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Abrir la ficha completa del lead">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Cerrar">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            <div className="space-y-6 px-5 py-5">
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

              {/* Etapa y responsable */}
              <section className="grid grid-cols-2 gap-3">
               <div>
                <span className={label}>Etapa</span>
                <select
                  value={card.stage}
                  onChange={(e) => {
                    const to = e.target.value as VentasStageKey
                    if (to === 'perdido') setPerdiendo(true)
                    else void send('POST', { action: 'move', to })
                  }}
                  className={input}
                >
                  {VENTAS_STAGES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {STAGE_LABEL[s.key]}
                    </option>
                  ))}
                </select>
                {card.stage === 'perdido' && card.motivo && (
                  <p className="mt-1 text-xs text-gray-500">
                    Motivo: {LOST_REASONS.find((r) => r.id === card.motivo)?.label}
                    {card.motivo_nota ? ` · ${card.motivo_nota}` : ''}
                  </p>
                )}
                {card.reunion && <p className="mt-1 text-xs text-gray-500">{card.reunion.tipo}: {fechaCorta(card.reunion.start)}</p>}
               </div>
               <div>
                <span className={label}>Responsable</span>
                <select value={card.responsable} onChange={(e) => void send('PATCH', { responsable: e.target.value })} className={input}>
                  {RESPONSABLES.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
               </div>
              </section>

              {/* Próximo paso */}
              <section className={cn('rounded-xl border p-4', card.vencido ? 'border-red-200 bg-red-50/50' : !card.proximo_paso && !card.proximo_fecha ? 'border-amber-200 bg-amber-50/50' : 'border-gray-200')}>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold text-gray-900">Próximo paso</span>
                  {card.vencido && <span className="text-xs font-medium text-red-600">Vencido</span>}
                  {!card.proximo_paso && !card.proximo_fecha && <span className="text-xs font-medium text-amber-700">Falta apuntarlo</span>}
                </div>
                <div className="mt-2 flex gap-2">
                  <input value={paso.texto} onChange={(e) => setPaso((p) => ({ ...p, texto: e.target.value }))} placeholder="Llamar, enviar contrato…" className={input} />
                  <input type="date" value={paso.fecha} onChange={(e) => setPaso((p) => ({ ...p, fecha: e.target.value }))} className={cn(input, 'w-40 shrink-0')} />
                </div>
                <div className="mt-2 flex gap-2">
                  <button disabled={guardando} onClick={() => void send('PATCH', { proximo_paso: paso.texto || null, proximo_fecha: paso.fecha || null })} className="rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-40">
                    Guardar
                  </button>
                  {(card.proximo_paso || card.proximo_fecha) && (
                    <button disabled={guardando} onClick={() => void send('PATCH', { proximo_paso: null, proximo_fecha: null })} className="rounded-lg px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100">
                      Hecho, quitar
                    </button>
                  )}
                </div>
              </section>

              {/* Contacto */}
              <section className="rounded-xl border border-gray-200 p-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold text-gray-900">Registrar contacto</span>
                  <span className="text-xs text-gray-500">
                    Último: {card.ultimo_contacto ? `${haceDias(card.dias_ultimo_contacto)}${card.ultimo_contacto.by ? ` · ${card.ultimo_contacto.by.split('@')[0]}` : ''}` : 'nunca'}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {MEDIOS_CONTACTO.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setMedio(m.id)}
                      className={cn('rounded-full border px-3 py-1 text-xs', medio === m.id ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-600 hover:bg-gray-50')}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <input value={notaContacto} onChange={(e) => setNotaContacto(e.target.value)} placeholder="Nota (opcional): «le reenvié la propuesta»" className={cn(input, 'mt-2')} />
                <div className="mt-2 flex gap-2">
                  <input value={pasoContacto.texto} onChange={(e) => setPasoContacto((p) => ({ ...p, texto: e.target.value }))} placeholder="Y ahora… (próximo paso)" className={input} />
                  <input type="date" value={pasoContacto.fecha} onChange={(e) => setPasoContacto((p) => ({ ...p, fecha: e.target.value }))} className={cn(input, 'w-40 shrink-0')} />
                </div>
                <button
                  disabled={guardando}
                  onClick={async () => {
                    const conPaso = pasoContacto.texto || pasoContacto.fecha
                    const ok = await send('POST', {
                      action: 'contacto',
                      medio,
                      nota: notaContacto || null,
                      ...(conPaso ? { proximo_paso: pasoContacto.texto || null, proximo_fecha: pasoContacto.fecha || null } : {}),
                    })
                    if (ok) {
                      setNotaContacto('')
                      setPasoContacto({ texto: '', fecha: '' })
                    }
                  }}
                  className="mt-2 rounded-lg bg-gray-900 px-3 py-1.5 text-sm text-white disabled:opacity-40"
                >
                  Apuntar contacto
                </button>
              </section>

              {/* Conceptos: el desglose de lo que se vende */}
              <section className="space-y-3 rounded-xl border border-gray-200 p-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-semibold text-gray-900">Conceptos</span>
                  <span className="text-xs text-gray-400">{conceptos.length ? 'El importe es la suma' : 'Opcional, si vende varias cosas'}</span>
                </div>
                {conceptos.length > 0 && (
                  <div className="space-y-2">
                    {conceptos.map((c, i) => (
                      <div key={i} className="grid grid-cols-[1fr_1fr_28px] items-end gap-2 rounded-lg bg-gray-50 p-2">
                        <input
                          value={c.nombre}
                          placeholder="Qué se vende (p. ej. agente WhatsApp)"
                          aria-label="Qué se vende"
                          onChange={(e) => setConceptos((xs) => xs.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                          className={cn(input, 'col-span-3')}
                        />
                        <label className="block">
                          <span className="mb-0.5 block text-[11px] text-gray-500">Setup (€)</span>
                          <input
                            value={c.setup}
                            inputMode="decimal"
                            onChange={(e) => setConceptos((xs) => xs.map((x, j) => (j === i ? { ...x, setup: e.target.value } : x)))}
                            className={input}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-[11px] text-gray-500">€/mes</span>
                          <input
                            value={c.mensual}
                            inputMode="decimal"
                            onChange={(e) => setConceptos((xs) => xs.map((x, j) => (j === i ? { ...x, mensual: e.target.value } : x)))}
                            className={input}
                          />
                        </label>
                        <button
                          onClick={() => setConceptos((xs) => xs.filter((_, j) => j !== i))}
                          className="mb-1 flex h-7 w-7 items-center justify-center rounded-lg text-gray-400 hover:bg-white hover:text-red-600"
                          aria-label="Quitar concepto"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-gray-100 pt-2 text-sm">
                      <span className="text-gray-500">Total</span>
                      <b className="tabular-nums text-gray-900">
                        {eur(totalConceptos.setup)}
                        {totalConceptos.mensual ? ` + ${eur(totalConceptos.mensual)}/mes` : ''}
                      </b>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setConceptos((xs) => [...xs, { nombre: '', setup: '', mensual: '' }])}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Añadir concepto
                  </button>
                  {(conceptos.length > 0 || (card.conceptos?.length ?? 0) > 0) && (
                    <button disabled={guardando || !conceptosValidos} onClick={guardarConceptos} className="rounded-lg bg-gray-900 px-4 py-1.5 text-sm text-white disabled:opacity-40">
                      Guardar conceptos
                    </button>
                  )}
                </div>
                {!conceptosValidos && <p className="text-xs text-red-600">Cada concepto necesita un nombre e importes en números.</p>}
              </section>

              {/* Datos */}
              <section className="space-y-3">
                <span className="text-sm font-semibold text-gray-900">Datos</span>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ['nombre', 'Nombre'],
                      ['empresa', 'Empresa'],
                      ['email', 'Email'],
                      ['telefono', 'Teléfono'],
                      ['amount', 'Importe setup (€)'],
                      ['mensualidad', 'Mensualidad (€/mes)'],
                    ] as const
                  ).map(([k, l]) => (
                    <label key={k} className="block">
                      <span className={label}>{l}</span>
                      <input
                        value={form[k] ?? ''}
                        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
                        disabled={(k === 'amount' || k === 'mensualidad') && (card.conceptos?.length ?? 0) > 0}
                        title={(k === 'amount' || k === 'mensualidad') && (card.conceptos?.length ?? 0) > 0 ? 'Se calcula con los conceptos' : undefined}
                        className={cn(input, 'disabled:bg-gray-50 disabled:text-gray-500')}
                        inputMode={k === 'amount' || k === 'mensualidad' ? 'decimal' : undefined}
                      />
                    </label>
                  ))}
                </div>
                <label className="block">
                  <span className={label}>Notas</span>
                  <textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="h-24 w-full rounded-lg border border-gray-200 p-3 text-sm" />
                </label>
                <button disabled={guardando} onClick={guardarDatos} className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-40">
                  Guardar datos
                </button>
              </section>

              {/* Canal */}
              <section className="space-y-3">
                <span className="text-sm font-semibold text-gray-900">Canal</span>
                <p className="text-xs text-gray-500">
                  Entró por: <b className="font-medium text-gray-700">{card.origen || 'sin origen'}</b> (lo pone el sistema)
                </p>
                <label className="block">
                  <span className={label}>Cómo nos conoció (es lo que cuenta en las métricas)</span>
                  <select value={card.canal_detalle} onChange={(e) => void send('PATCH', { canal: e.target.value, via: card.via })} className={input}>
                    {ATTRIBUTION_CHANNELS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                    {!ATTRIBUTION_CHANNELS.some((c) => c.id === card.canal_detalle) && <option value={card.canal_detalle}>{card.canal_detalle_label}</option>}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>Por dónde contactó</span>
                  <select value={card.via || ''} onChange={(e) => void send('PATCH', { canal: card.canal_detalle, via: e.target.value || null })} className={input}>
                    <option value="">—</option>
                    {ATTRIBUTION_VIAS.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
                {card.canal === 'email' && (
                  <label className="block">
                    <span className={label}>Herramienta de email</span>
                    <select value={card.herramienta || ''} onChange={(e) => void send('PATCH', { herramienta: e.target.value || null })} className={input}>
                      <option value="">No se sabe</option>
                      <option value="cavviar">Cavviar</option>
                      <option value="warmbly">Warmbly</option>
                    </select>
                  </label>
                )}
              </section>

              {/* Historial */}
              <section>
                <span className="text-sm font-semibold text-gray-900">Historial</span>
                <ul className="mt-2 space-y-2">
                  {historial.slice(0, 25).map((h) => (
                    <li key={h.id} className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
                      <div className="flex justify-between gap-2">
                        <span className="text-gray-800">{h.title}</span>
                        <span className="shrink-0 text-xs text-gray-400">{new Date(h.created_at).toLocaleDateString('es-ES')}</span>
                      </div>
                      {h.body && <p className="mt-0.5 text-xs text-gray-500">{h.body}</p>}
                    </li>
                  ))}
                  {!historial.length && <li className="text-sm text-gray-400">Sin movimientos todavía</li>}
                </ul>
              </section>

              <footer className="space-y-3 border-t border-gray-100 pt-4 text-xs text-gray-400">
                <div className="flex items-center justify-between">
                  <span>Importe en juego: {card.amount ? eur(card.amount) : '—'}</span>
                  <button onClick={() => void send('POST', { action: 'prueba', value: !card.es_prueba })} className="underline hover:text-gray-700">
                    {card.es_prueba ? 'No es una prueba' : 'Marcar como prueba (no borra nada)'}
                  </button>
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-gray-500">
                  <input
                    type="checkbox"
                    checked={card.repite}
                    onChange={(e) => void send('PATCH', { repite: e.target.checked })}
                    className="mt-0.5 h-3.5 w-3.5 accent-yellow-500"
                  />
                  <span>
                    <b className="font-medium text-gray-700">Cliente que repite</b> (ampliación): sale en dorado y no cuenta como captación en el Panel
                  </span>
                </label>
                {!quitando ? (
                  <button onClick={() => setQuitando(true)} className="text-red-500 underline hover:text-red-700">
                    Quitar del pipeline
                  </button>
                ) : (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                    <p className="text-sm">
                      ¿Quitar a <strong>{card.nombre}</strong> del pipeline? El lead y su historial se quedan en el CRM y lo puedes volver a añadir cuando quieras.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        disabled={guardando}
                        onClick={async () => {
                          if (await send('POST', { action: 'quitar' })) onClose()
                        }}
                        className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        Sí, quitar
                      </button>
                      <button onClick={() => setQuitando(false)} className="rounded-md px-3 py-1.5 text-xs text-gray-600 hover:bg-white">
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </footer>
            </div>
          </>
        )}
      </aside>
      {perdiendo && (
        <MotivoDialog
          onCancel={() => setPerdiendo(false)}
          onConfirm={(motivo, nota) => {
            setPerdiendo(false)
            void send('POST', { action: 'move', to: 'perdido', motivo, nota })
          }}
        />
      )}
    </div>
  )
}
