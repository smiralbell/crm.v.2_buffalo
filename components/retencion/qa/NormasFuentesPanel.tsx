import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, ClipboardList, Eye, EyeOff, Loader2, PenLine, Search, Sparkles, Square, Trash2 } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { usd } from './BrainPanel'
import type { Fuente, Referencia, UnifDecision, UnifItem, UnifRun, UnifTipo } from '@/lib/retencion/vigilancia/normas-filtro'

type Data = {
  fuentes: Fuente[]
  filtro: { usadas: number; caracteres: number; repetidas: { id: string; igual_a: string }[]; vacias: string[]; recortadas: string[]; fuera: string[] }
  unif: UnifRun | null
  referencias: Referencia[]
  normas_activas: number
  tareas?: { id: string; title: string; status: string; updated_at: string | null; added: boolean }[]
}

type Vista = UnifTipo | 'decididas'

const TIPO: Record<UnifTipo, { t: string; cls: string }> = {
  norma: { t: 'Norma', cls: s.tagGreen },
  referencia: { t: 'Referencia', cls: '' },
  descartar: { t: 'Sobra', cls: s.tagAmber },
}
const DECISION: Record<Exclude<UnifDecision, 'pendiente'>, string> = { norma: 'Es norma', referencia: 'Guardada como referencia', descartada: 'Descartada' }
const STATUS: Record<string, string> = { pending: 'pendiente', in_progress: 'en curso', done: 'hecha' }

const miles = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10} mil` : String(n))

/**
 * De dónde salen las normas: tareas del proyecto o texto a mano. Se ve exactamente lo que leerá la
 * IA, pasa un filtro sin IA (vacías, repetidas, demasiado largas) y la IA lo unifica en normas
 * comprobables, referencias y lo que sobra. Nada es norma hasta que lo apruebas.
 */
export default function NormasFuentesPanel({ proyectoId, isAdmin, onGoNormas }: { proyectoId: string; isAdmin: boolean; onGoNormas: () => void }) {
  const api = `/api/retencion/proyectos/${proyectoId}/normas-fuentes`
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [panel, setPanel] = useState<'tareas' | 'manual' | null>(null)
  const [tareas, setTareas] = useState<NonNullable<Data['tareas']> | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [titulo, setTitulo] = useState('')
  const [texto, setTexto] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [vista, setVista] = useState<Vista>('norma')
  const [edits, setEdits] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setData(d as Data)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  const running = data?.unif?.status === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), 1500)
    return () => clearInterval(t)
  }, [running, load])

  const post = async (key: string, body: Record<string, unknown>) => {
    setBusy(key)
    setErr('')
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (d.fuentes) setData((prev) => ({ ...(d as Data), tareas: prev?.tareas }))
      if (!res.ok) throw new Error(d.error || 'Error')
      return true
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
      return false
    } finally {
      setBusy(null)
    }
  }

  const openTareas = async () => {
    setPanel(panel === 'tareas' ? null : 'tareas')
    if (tareas) return
    try {
      const res = await fetch(`${api}?tareas=1`)
      const d = await readJson<any>(res)
      setTareas((d.tareas as Data['tareas']) || [])
    } catch {
      setTareas([])
    }
  }

  const fuentes = useMemo(() => data?.fuentes || [], [data])
  const byId = useMemo(() => new Map(fuentes.map((f) => [f.id, f])), [fuentes])
  const repetida = useMemo(() => new Map((data?.filtro.repetidas || []).map((r) => [r.id, r.igual_a])), [data])
  const vacia = useMemo(() => new Set([...(data?.filtro.vacias || []), ...(data?.filtro.fuera || [])]), [data])
  const recortada = useMemo(() => new Set(data?.filtro.recortadas || []), [data])

  const unif = data?.unif
  const items = unif?.items || []
  const count = (v: Vista) => (v === 'decididas' ? items.filter((i) => i.decision !== 'pendiente').length : items.filter((i) => i.tipo === v && i.decision === 'pendiente').length)
  const visibles = items.filter((i) => (vista === 'decididas' ? i.decision !== 'pendiente' : i.tipo === vista && i.decision === 'pendiente'))
  const tareasFiltradas = (tareas || []).filter((t) => !q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))

  const decide = (it: UnifItem, decision: Exclude<UnifDecision, 'pendiente'>) =>
    post(`d-${it.id}`, { action: 'decidir', unif_id: unif!.id, item_id: it.id, decision, ...(edits[it.id] != null ? { regla: edits[it.id] } : {}) })

  if (!data) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-500">
        {err || (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
          </>
        )}
      </p>
    )
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-3">
        <p className="text-sm text-gray-700">
          <b className="text-gray-900">{data.normas_activas}</b> normas activas · <b className="text-gray-900">{data.referencias.length}</b> referencias
        </p>
        <button type="button" className={ws.hudBtn} onClick={onGoNormas}>
          Ver las normas
        </button>
      </div>

      <p className="text-sm text-gray-600">
        Elige de dónde salen las normas: <b className="text-gray-800">tareas del proyecto</b> o <b className="text-gray-800">texto a mano</b> (registros de cambios, notas del cliente…). La IA lo une todo, quita lo repetido y separa lo que se puede comprobar leyendo una conversación (norma) de lo que no (referencia: cambios técnicos, a dónde llega un error…). Nada es norma hasta que lo apruebas.
      </p>

      {/* 1. Fuentes */}
      <div className="flex items-center justify-between gap-2">
        <p className={s.secTitle}>
          Lo que leerá la IA · {data.filtro.usadas} de {fuentes.length} · {miles(data.filtro.caracteres)} caracteres
        </p>
        {isAdmin && (
          <div className="flex gap-1.5">
            <button type="button" className={ws.hudBtn} onClick={() => void openTareas()}>
              <ClipboardList className="h-3.5 w-3.5" /> Desde tareas
            </button>
            <button type="button" className={ws.hudBtn} onClick={() => setPanel(panel === 'manual' ? null : 'manual')}>
              <PenLine className="h-3.5 w-3.5" /> A mano
            </button>
          </div>
        )}
      </div>

      {panel === 'tareas' && (
        <div className="flex flex-col gap-2 rounded-2xl border border-gray-100 bg-white p-3">
          <label className="flex h-9 items-center gap-2 rounded-full bg-gray-50 px-3 text-sm text-gray-500">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca una tarea…" className="w-full bg-transparent text-gray-900 outline-none placeholder:text-gray-400" />
          </label>
          {tareas === null ? (
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Cargando tareas…
            </p>
          ) : !tareas.length ? (
            <p className="text-sm text-gray-500">Este proyecto no tiene tareas.</p>
          ) : (
            <>
              <div className="max-h-64 overflow-y-auto">
                {tareasFiltradas.map((t) => (
                  <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={sel.has(t.id)}
                      onChange={(e) =>
                        setSel((prev) => {
                          const n = new Set(prev)
                          if (e.target.checked) n.add(t.id)
                          else n.delete(t.id)
                          return n
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 truncate text-gray-900">{t.title}</span>
                    <span className={s.tag}>{STATUS[t.status] || t.status}</span>
                    {t.added && <span className={`${s.tag} ${s.tagGreen}`}>ya está</span>}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={s.btn} onClick={() => setSel(new Set(tareasFiltradas.map((t) => t.id)))}>
                  Marcar {q ? 'las de la búsqueda' : 'todas'}
                </button>
                <button
                  type="button"
                  className={`${s.btn} ${s.btnDark}`}
                  disabled={!sel.size || busy === 'tareas'}
                  onClick={async () => {
                    if (await post('tareas', { action: 'tareas', ids: Array.from(sel) })) {
                      setSel(new Set())
                      setPanel(null)
                      setTareas(null)
                    }
                  }}
                >
                  {busy === 'tareas' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Añadir {sel.size || ''}
                </button>
                <span className="text-[12px] text-gray-400">Si una ya está, se actualiza con su texto de ahora.</span>
              </div>
            </>
          )}
        </div>
      )}

      {panel === 'manual' && (
        <div className="flex flex-col gap-2 rounded-2xl border border-gray-100 bg-white p-3">
          <div className={ws.field}>
            <label>Título (opcional)</label>
            <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Por ejemplo: Cambios de octubre y noviembre" />
          </div>
          <div className={ws.field}>
            <label>Texto</label>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Pega aquí lo que quieras: registros de cambios, normas del cliente, notas… Puede ser largo y estar desordenado."
              style={{ fontFamily: 'inherit', fontSize: 13, minHeight: 180 }}
            />
          </div>
          <button
            type="button"
            className={`${s.btn} ${s.btnDark} self-start`}
            disabled={texto.trim().length < 3 || busy === 'manual'}
            onClick={async () => {
              if (await post('manual', { action: 'manual', titulo, texto })) {
                setTitulo('')
                setTexto('')
                setPanel(null)
              }
            }}
          >
            {busy === 'manual' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Añadir
          </button>
        </div>
      )}

      {(data.filtro.repetidas.length > 0 || vacia.size > 0 || recortada.size > 0) && (
        <p className="rounded-2xl bg-gray-100 px-3 py-2 text-[13px] text-gray-700">
          Filtro previo (sin IA):
          {data.filtro.repetidas.length > 0 && ` ${data.filtro.repetidas.length} repetidas no se leerán (dicen lo mismo que otra).`}
          {data.filtro.vacias.length > 0 && ` ${data.filtro.vacias.length} vacías.`}
          {recortada.size > 0 && ` ${recortada.size} muy largas se leen recortadas.`}
          {data.filtro.fuera.length > 0 && ` ${data.filtro.fuera.length} antiguas se quedan fuera por el tope total.`}
        </p>
      )}

      {fuentes.length ? (
        <div className={s.list}>
          {fuentes.map((f) => {
            const off = !f.incluida || repetida.has(f.id) || vacia.has(f.id)
            return (
              <div key={f.id} className={`${s.li} ${off ? 'opacity-60' : ''}`}>
                <span className="flex items-start justify-between gap-2">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === f.id ? null : f.id)}>
                    <span className="flex items-center gap-1.5 font-medium">
                      <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform ${open === f.id ? 'rotate-180' : ''}`} />
                      <span className="truncate">{f.titulo || '(sin título)'}</span>
                    </span>
                  </button>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className={s.tag}>{f.tipo === 'tarea' ? 'Tarea' : 'A mano'}</span>
                    {!f.incluida && <span className={s.tag}>apagada</span>}
                    {repetida.has(f.id) && <span className={`${s.tag} ${s.tagAmber}`}>repetida</span>}
                    {recortada.has(f.id) && <span className={`${s.tag} ${s.tagAmber}`}>recortada</span>}
                    <span className="text-[12px] tabular-nums text-gray-400">{miles(f.texto.length)}</span>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                          title={f.incluida ? 'No leerla' : 'Leerla'}
                          onClick={() => void post(`i-${f.id}`, { action: 'incluir', id: f.id, incluida: !f.incluida })}
                        >
                          {f.incluida ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          className="rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                          title="Quitar de las fuentes"
                          onClick={() => {
                            if (window.confirm('¿Quitar esta fuente? La tarea no se borra; solo deja de leerse.')) void post(`q-${f.id}`, { action: 'quitar', id: f.id })
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </span>
                </span>
                {open === f.id && (
                  <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-[12px] leading-relaxed text-gray-700">{f.texto || '(vacía)'}</pre>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <p className="text-sm text-gray-500">Todavía no hay fuentes. Añade tareas del proyecto o pega texto a mano.</p>
      )}

      {/* 2. Unificar */}
      {isAdmin && !running && (
        <button
          type="button"
          className={`${s.btn} ${s.btnDark} justify-center`}
          disabled={!data.filtro.usadas || busy === 'unificar'}
          onClick={() => {
            setVista('norma')
            void post('unificar', { action: 'unificar' })
          }}
        >
          {busy === 'unificar' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {unif ? 'Volver a unificar con IA' : 'Unificar con IA'}
        </button>
      )}
      {running && unif?.progress && (
        <div className="flex flex-col gap-3 rounded-2xl bg-gray-900 p-4 text-white">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-white/50">Unificando</p>
              <p className="truncate text-sm">{unif.progress.fase}</p>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{usd(unif.progress.cost_usd ?? 0)}</p>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-emerald-400 transition-all duration-500" style={{ width: `${Math.round((unif.progress.done / Math.max(1, unif.progress.total)) * 100)}%` }} />
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={busy === 'parar'}
              onClick={() => void post('parar', { action: 'parar' })}
              className="inline-flex h-9 items-center gap-1.5 self-end rounded-full bg-white px-4 text-sm font-medium text-gray-900 disabled:opacity-50"
            >
              <Square className="h-3 w-3" /> Parar
            </button>
          )}
        </div>
      )}
      {unif && (unif.status === 'error' || unif.status === 'stopped') && <p className="text-sm text-amber-800">{unif.error || 'No terminó.'}</p>}

      {/* 3. Resultado */}
      {unif?.status === 'ok' && (
        <>
          <p className="text-[13px] text-gray-500">
            {unif.stats ? `Leídas ${unif.stats.usadas} fuentes en ${unif.stats.trozos} trozo${unif.stats.trozos === 1 ? '' : 's'}: ${unif.stats.extraidos} puntos, unidos en ${items.length}.` : ''}
            {unif.usage ? ` Coste: ${usd(unif.usage.cost_usd)}.` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['norma', 'referencia', 'descartar', 'decididas'] as Vista[]).map((v) => (
              <button key={v} type="button" onClick={() => setVista(v)} className={`${s.tag} ${vista === v ? 'bg-gray-900 text-white' : ''}`}>
                {{ norma: 'Normas', referencia: 'Referencias', descartar: 'Sobran', decididas: 'Decididas' }[v]} · {count(v)}
              </button>
            ))}
            {isAdmin && vista !== 'decididas' && count(vista) > 1 && (
              <button
                type="button"
                className={ws.hudBtn}
                disabled={busy === 'todas'}
                onClick={() => {
                  const decision = vista === 'norma' ? 'norma' : vista === 'referencia' ? 'referencia' : 'descartada'
                  const msg =
                    vista === 'norma'
                      ? '¿Aprobar como normas todas las pendientes (menos las que ya existen)?'
                      : vista === 'referencia'
                        ? '¿Guardar todas como referencia?'
                        : '¿Descartar todas las que sobran?'
                  if (window.confirm(msg)) void post('todas', { action: 'decidir_todas', unif_id: unif.id, tipo: vista, decision })
                }}
              >
                {busy === 'todas' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {vista === 'norma' ? 'Aprobar todas' : vista === 'referencia' ? 'Guardar todas' : 'Descartar todas'}
              </button>
            )}
          </div>
          {visibles.length ? (
            <div className={s.list}>
              {visibles.map((it) => (
                <div key={it.id} className={s.li}>
                  <span className="flex items-start justify-between gap-2">
                    {edits[it.id] != null ? (
                      <textarea
                        value={edits[it.id]}
                        onChange={(e) => setEdits((p) => ({ ...p, [it.id]: e.target.value }))}
                        className="min-h-[60px] w-full rounded-xl border border-gray-200 p-2 text-sm"
                      />
                    ) : (
                      <span className="font-medium">{it.regla}</span>
                    )}
                    <span className="flex shrink-0 flex-wrap justify-end gap-1">
                      <span className={`${s.tag} ${TIPO[it.tipo].cls}`}>{TIPO[it.tipo].t}</span>
                      {it.tipo === 'norma' && it.accion === 'modificar' && <span className={`${s.tag} ${s.tagAmber}`}>cambia {it.norma}</span>}
                      {it.tipo === 'norma' && it.accion === 'ya_existe' && <span className={s.tag}>ya existe {it.norma}</span>}
                      {it.tipo === 'norma' && <span className={`${s.tag} ${it.gravedad === 'alta' ? s.tagRed : ''}`}>{it.gravedad}</span>}
                      {it.canal && it.canal !== 'todos' && <span className={s.tag}>{it.canal}</span>}
                      {it.fecha && <span className={s.tag}>{it.fecha}</span>}
                    </span>
                  </span>
                  {it.motivo && <span className={s.liSub}>{it.motivo}</span>}
                  {it.fuentes.length > 0 && <span className={s.src}>{it.fuentes.map((f) => byId.get(f)?.titulo || f).join(' · ')}</span>}
                  {it.decision !== 'pendiente' ? (
                    <span className={`${s.tag} self-start`}>{DECISION[it.decision]}</span>
                  ) : (
                    isAdmin && (
                      <span className="flex flex-wrap gap-1.5">
                        <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={busy === `d-${it.id}`} onClick={() => void decide(it, 'norma')}>
                          {it.accion === 'modificar' ? `Es norma (sustituye ${it.norma})` : 'Es norma'}
                        </button>
                        <button type="button" className={s.btn} disabled={busy === `d-${it.id}`} onClick={() => void decide(it, 'referencia')}>
                          Referencia
                        </button>
                        <button type="button" className={s.btn} disabled={busy === `d-${it.id}`} onClick={() => void decide(it, 'descartada')}>
                          Descartar
                        </button>
                        <button
                          type="button"
                          className="text-[12px] text-gray-400 hover:text-gray-700"
                          onClick={() =>
                            setEdits((p) => {
                              const n = { ...p }
                              if (n[it.id] != null) delete n[it.id]
                              else n[it.id] = it.regla
                              return n
                            })
                          }
                        >
                          {edits[it.id] != null ? 'Dejar como estaba' : 'Editar el texto'}
                        </button>
                      </span>
                    )
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-500">Nada en este apartado.</p>
          )}
        </>
      )}

      {/* 4. Referencias guardadas */}
      {data.referencias.length > 0 && (
        <>
          <p className={s.secTitle}>Referencias que usa el auditor · {data.referencias.length}</p>
          <p className="text-[13px] text-gray-500">No son normas: se le pasan a la IA al revisar cada conversación para que entienda el sistema y no acuse al agente de algo hecho a propósito.</p>
          <div className={s.list}>
            {data.referencias.map((r) => (
              <div key={r.id} className={s.li}>
                <span className="flex items-start justify-between gap-2">
                  <span className="text-[13px] text-gray-700">{r.texto}</span>
                  {isAdmin && (
                    <button
                      type="button"
                      className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      title="Quitar la referencia"
                      onClick={() => {
                        if (window.confirm('¿Quitar esta referencia? El auditor dejará de tenerla en cuenta.')) void post(`r-${r.id}`, { action: 'quitar_referencia', id: r.id })
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {err && <p className="text-sm text-red-700">{err}</p>}
    </>
  )
}
