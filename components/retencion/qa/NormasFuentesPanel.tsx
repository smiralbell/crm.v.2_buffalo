import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, Eye, EyeOff, Filter, Loader2, RefreshCw, Search, Sparkles, Square, Trash2 } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { usd } from './BrainPanel'
import CambiosRepoSheet from './CambiosRepoSheet'
import CopiarRegistro from './CopiarRegistro'
import FiltroResultado from './FiltroResultado'
import type { useNormasSalud } from './NormaSalud'
import type { CambiosRepo } from '@/lib/retencion/vigilancia/cambios-sync'
import { conChoque } from '@/lib/retencion/vigilancia/normas-choques'
import { grupoDe } from '@/lib/retencion/vigilancia/normas-juez'
import { UNIF_PASOS, type Fuente, type Referencia, type UnifPaso, type UnifRun } from '@/lib/retencion/vigilancia/normas-filtro'

export type NormasFuentesData = {
  fuentes: Fuente[]
  filtro: { usadas: number; caracteres: number; repetidas: { id: string; igual_a: string }[]; vacias: string[]; recortadas: string[]; fuera: string[] }
  unif: UnifRun | null
  referencias: Referencia[]
  normas_activas: number
  /** Propuestas del cerebro, de Vigilancia y de tickets que esperan pasar al filtro (la lista trae las más recientes) */
  propuestas: { id: string; origen: string; regla: string; area: string; canal: string; gravedad: string; accion: string; norma: string | null; motivo: string; created_at: string }[]
  propuestas_pendientes: number
  /** La carpeta de cambios del repositorio y su revisión diaria */
  cambios: CambiosRepo
  tareas?: { id: string; title: string; status: string; updated_at: string | null; added: boolean }[]
}

/** Las hojas del flujo de normas: las entradas, el filtro y las referencias. */
export type NormasModo = 'manual' | 'tareas' | 'repo' | 'propuestas' | 'filtro' | 'referencias'

export type NormasFuentes = ReturnType<typeof useNormasFuentes>

/** Datos del flujo de normas, compartidos por los nodos y sus hojas (y al día mientras la IA unifica). */
export function useNormasFuentes(proyectoId: string) {
  const api = `/api/retencion/proyectos/${proyectoId}/normas-fuentes`
  const [data, setData] = useState<NormasFuentesData | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setData(d as NormasFuentesData)
      setErr('')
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

  const post = useCallback(
    async (key: string, body: Record<string, unknown>) => {
      setBusy(key)
      setErr('')
      try {
        const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        const d = await readJson<any>(res)
        if (d.fuentes) setData(d as NormasFuentesData)
        if (!res.ok) throw new Error(d.error || 'Error')
        return true
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Error')
        return false
      } finally {
        setBusy(null)
      }
    },
    [api]
  )

  const fuentes = useMemo(() => data?.fuentes || [], [data])
  const items = useMemo(() => data?.unif?.items || [], [data])
  const resumen = {
    manual: fuentes.filter((f) => f.tipo === 'manual').length,
    tareas: fuentes.filter((f) => f.tipo === 'tarea').length,
    cambios: fuentes.filter((f) => f.tipo === 'repo').length,
    cambiosNuevos: data?.cambios?.pendientes ?? 0,
    /** Puntos que contradicen una norma (o a otro punto) y esperan que alguien decida */
    choques: data?.unif?.status === 'ok' ? conChoque(items).length : 0,
    propuestas: data?.propuestas_pendientes ?? 0,
    propuestasPasadas: fuentes.filter((f) => f.tipo === 'propuestas').length,
    usadas: data?.filtro.usadas ?? 0,
    fuera: (data?.filtro.repetidas.length ?? 0) + (data?.filtro.vacias.length ?? 0) + (data?.filtro.fuera.length ?? 0),
    // Lo que el filtro no ha podido decidir solo
    porDecidir: data?.unif?.status === 'ok' ? items.filter((i) => grupoDe(i) === 'preguntar').length : 0,
    referencias: data?.referencias.length ?? 0,
    normas: data?.normas_activas ?? 0,
  }

  return { api, data, err, busy, running, post, load, resumen }
}

const STATUS: Record<string, string> = { pending: 'pendiente', in_progress: 'en curso', done: 'hecha' }

const miles = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10} mil` : String(n))

/**
 * Las hojas del flujo de normas. Entradas: texto a mano y tareas del proyecto. Filtro: primero sin IA
 * (vacías, repetidas, demasiado largas) y luego la IA decide sola qué es norma; solo pregunta las dudas.
 */
export default function NormasFuentesPanel({
  nf,
  proyectoId,
  salud,
  modo,
  isAdmin,
  onGoNormas,
  onModo,
}: {
  nf: NormasFuentes
  proyectoId: string
  /** Números reales de cada norma activa */
  salud: ReturnType<typeof useNormasSalud>
  modo: NormasModo
  isAdmin: boolean
  onGoNormas: () => void
  onModo: (m: NormasModo) => void
}) {
  const { api, data, busy, post, running, err } = nf
  const [tareas, setTareas] = useState<NonNullable<NormasFuentesData['tareas']> | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [titulo, setTitulo] = useState('')
  const [texto, setTexto] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const loadTareas = useCallback(async () => {
    try {
      const res = await fetch(`${api}?tareas=1`)
      const d = await readJson<any>(res)
      setTareas((d.tareas as NormasFuentesData['tareas']) || [])
    } catch {
      setTareas([])
    }
  }, [api])

  useEffect(() => {
    if (modo === 'tareas' && tareas === null) void loadTareas()
  }, [modo, tareas, loadTareas])

  const fuentes = useMemo(() => data?.fuentes || [], [data])
  const byId = useMemo(() => new Map(fuentes.map((f) => [f.id, f])), [fuentes])
  const repetida = useMemo(() => new Map((data?.filtro.repetidas || []).map((r) => [r.id, r.igual_a])), [data])
  const vacia = useMemo(() => new Set([...(data?.filtro.vacias || []), ...(data?.filtro.fuera || [])]), [data])
  const recortada = useMemo(() => new Set(data?.filtro.recortadas || []), [data])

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

  const unif = data.unif
  const lanzar = (modoRev: 'fuentes' | 'todas') => void post(`unificar-${modoRev}`, { action: 'unificar', modo: modoRev })
  const tareasFiltradas = (tareas || []).filter((t) => !q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))

  const listaFuentes = (lista: Fuente[], vacio: string) =>
    lista.length ? (
      <div className={s.list}>
        {lista.map((f) => {
          const off = !f.incluida || repetida.has(f.id) || vacia.has(f.id)
          const igual = repetida.get(f.id)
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
                  {modo === 'filtro' && <span className={s.tag}>{f.tipo === 'tarea' ? 'Tarea' : f.tipo === 'propuestas' ? 'Propuestas' : f.tipo === 'repo' ? 'Cambio' : 'A mano'}</span>}
                  {f.tipo === 'repo' && <span className={s.tag}>{new Date(f.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' })}</span>}
                  {f.tipo === 'repo' && !f.filtrada_at && f.incluida && <span className={`${s.tag} ${s.tagGreen}`}>nuevo</span>}
                  {!f.incluida && <span className={s.tag}>apagada</span>}
                  {igual && <span className={`${s.tag} ${s.tagAmber}`}>repetida</span>}
                  {vacia.has(f.id) && <span className={`${s.tag} ${s.tagAmber}`}>fuera</span>}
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
                      {f.tipo !== 'repo' && (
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
                      )}
                    </>
                  )}
                </span>
              </span>
              {igual && <span className={s.liSub}>Dice lo mismo que «{byId.get(igual)?.titulo || 'otra fuente'}»: solo se lee esa.</span>}
              {open === f.id && (
                <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl bg-gray-50 p-3 text-[12px] leading-relaxed text-gray-700">{f.texto || '(vacía)'}</pre>
              )}
            </div>
          )
        })}
      </div>
    ) : (
      <p className="text-sm text-gray-500">{vacio}</p>
    )

  /* ───── Entrada: a mano ───── */
  if (modo === 'manual') {
    return (
      <>
        <p className="text-sm text-gray-600">
          Pega lo que quieras: normas del cliente, registros de cambios, notas de reuniones… Puede ser largo y estar desordenado. Pasa por el filtro antes de convertirse en norma.
        </p>
        {isAdmin && (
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
                placeholder="Una norma por línea o un texto entero: da igual, la IA lo ordena."
                style={{ fontFamily: 'inherit', fontSize: 13, minHeight: 160 }}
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
                }
              }}
            >
              {busy === 'manual' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Añadir
            </button>
          </div>
        )}
        <p className={s.secTitle}>Textos añadidos · {nf.resumen.manual}</p>
        {listaFuentes(
          fuentes.filter((f) => f.tipo === 'manual'),
          'Todavía no has añadido ningún texto.'
        )}
        <SiguientePaso onClick={() => onModo('filtro')} />
        {err && <p className="text-sm text-red-700">{err}</p>}
      </>
    )
  }

  /* ───── Entrada: tareas del proyecto ───── */
  if (modo === 'tareas') {
    return (
      <>
        <p className="text-sm text-gray-600">Elige las tareas de este proyecto que dicen cómo debe comportarse el agente. Se guarda una copia de su texto; si la tarea cambia, vuelve a añadirla para actualizarla.</p>
        {isAdmin && (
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
                        void loadTareas()
                      }
                    }}
                  >
                    {busy === 'tareas' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Añadir {sel.size || ''}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        <p className={s.secTitle}>Tareas añadidas · {nf.resumen.tareas}</p>
        {listaFuentes(
          fuentes.filter((f) => f.tipo === 'tarea'),
          'Todavía no has añadido ninguna tarea.'
        )}
        <SiguientePaso onClick={() => onModo('filtro')} />
        {err && <p className="text-sm text-red-700">{err}</p>}
      </>
    )
  }

  /* ───── Entrada: la carpeta de cambios del repositorio ───── */
  if (modo === 'repo') {
    const lista = fuentes.filter((f) => f.tipo === 'repo').reverse()
    return (
      <>
        <p className="text-sm text-gray-600">
          Lee la carpeta de cambios del repositorio: cada archivo cuenta qué se cambió, cómo estaba antes y cómo está ahora. Los nuevos pasan por el filtro, que decide solo: lo que es de código no se convierte en norma, y si algo contradice una norma que ya tienes, te pregunta.
        </p>
        <CambiosRepoSheet
          proyectoId={proyectoId}
          cambios={data.cambios}
          isAdmin={isAdmin}
          busy={busy}
          filtrando={running}
          post={post}
          onFiltrar={() => {
            onModo('filtro')
            void post('unificar-cambios', { action: 'unificar', modo: 'cambios' })
          }}
        />
        <p className={s.secTitle}>Cambios traídos · {lista.length}</p>
        {listaFuentes(lista, 'Todavía no se ha traído ningún cambio.')}
        {err && <p className="text-sm text-red-700">{err}</p>}
      </>
    )
  }

  /* ───── Entrada: propuestas del cerebro, de Vigilancia y de tickets ───── */
  if (modo === 'propuestas') {
    const total = data.propuestas_pendientes
    const origen: Record<string, string> = { cerebro: 'Cerebro', manual: 'A mano', tarea: 'Tarea', ticket: 'Ticket', repo: 'Repositorio', mejora: 'Vigilancia' }
    const pasables = data.propuestas.filter((p) => p.accion === 'nueva' || p.accion === 'modificar').length
    return (
      <>
        <p className="text-sm text-gray-600">
          Aquí caen las normas que el <b className="text-gray-800">cerebro</b> propone al leer el sistema, las mejoras que saca <b className="text-gray-800">Vigilancia</b> y las de los tickets. Ninguna es norma todavía: al pulsar «Pasar al filtro» se juntan con lo demás, se quitan las repetidas y las que ya tienes, y la IA decide sola cuáles son norma. Solo te pregunta las dudas.
        </p>
        {isAdmin && total > 0 && (
          <button
            type="button"
            className={`${s.btn} ${s.btnDark} self-start`}
            disabled={busy === 'pasar_propuestas'}
            onClick={() => void post('pasar_propuestas', { action: 'pasar_propuestas' }).then((ok) => ok && onModo('filtro'))}
          >
            {busy === 'pasar_propuestas' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
            Pasar {total} {total === 1 ? 'propuesta' : 'propuestas'} al filtro
          </button>
        )}
        <p className={s.secTitle}>
          Esperando · {total}
          {total > data.propuestas.length ? ` (se enseñan las ${data.propuestas.length} más recientes)` : ''}
        </p>
        {data.propuestas.length ? (
          <div className={s.list}>
            {data.propuestas.map((p) => (
              <div key={p.id} className={s.li}>
                <span className="flex items-start justify-between gap-2">
                  <span className="text-[13px] text-gray-800">{p.regla || '(sin texto)'}</span>
                  {isAdmin && (
                    <button
                      type="button"
                      className="shrink-0 rounded-full p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      title="Descartarla: no pasa al filtro"
                      onClick={() => void post(`dp-${p.id}`, { action: 'descartar_propuesta', id: p.id })}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
                <span className="flex flex-wrap gap-1">
                  <span className={s.tag}>{origen[p.origen] || p.origen}</span>
                  {p.accion === 'modificar' && p.norma && <span className={`${s.tag} ${s.tagAmber}`}>cambia {p.norma}</span>}
                  {p.accion !== 'nueva' && p.accion !== 'modificar' && <span className={s.tag}>{p.accion === 'ya_existe' ? 'ya existe' : 'no es norma'}</span>}
                  {p.area && <span className={s.tag}>{p.area}</span>}
                  <span className={`${s.tag} ${p.gravedad === 'alta' ? s.tagRed : ''}`}>{p.gravedad}</span>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">No hay propuestas esperando. Cuando el cerebro o Vigilancia propongan normas nuevas, aparecerán aquí.</p>
        )}
        {total > pasables && data.propuestas.length === total && <p className="text-[12px] text-gray-400">Las que ya existen o no son norma no pasan al filtro: se descartan solas.</p>}
        {err && <p className="text-sm text-red-700">{err}</p>}
      </>
    )
  }

  /* ───── Salida: referencias ─────
  if (modo === 'referencias') {
    return (
      <>
        <p className="text-sm text-gray-600">
          Aquí van las cosas ciertas del sistema que NO se pueden comprobar leyendo una conversación (por ejemplo, a dónde llega un aviso de error o qué cambió en el código). No se valoran como norma: solo se le pasan a la IA al revisar cada conversación para que entienda el sistema y no acuse al agente de algo hecho a propósito. Las crea el filtro solo.
        </p>
        {data.referencias.length ? (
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
        ) : (
          <p className="text-sm text-gray-500">Todavía no hay referencias. Las crea el filtro cuando algo no es norma pero ayuda a entender las conversaciones.</p>
        )}
        {err && <p className="text-sm text-red-700">{err}</p>}
      </>
    )
  }

  /* ───── Filtro ───── */
  const porLeer = fuentes.filter((f) => f.tipo !== 'repo' || !f.filtrada_at)
  return (
    <>
      <p className="text-sm text-gray-600">La IA lee lo que has metido y decide sola qué es norma y qué no, comprobándolo dos veces. Solo te pregunta lo que no tiene claro.</p>

      {running && unif?.progress && (
        <>
          <div className="flex flex-col gap-3 rounded-2xl bg-gray-900 p-4 text-white">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-white/50">Filtrando</p>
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
          <PasosUnif pasos={unif.progress.pasos} />
        </>
      )}
      {unif && (unif.status === 'error' || unif.status === 'stopped') && <p className="text-sm text-amber-800">{unif.error || 'No terminó.'}</p>}

      {unif?.status === 'ok' && (
        <FiltroResultado
          key={unif.id}
          proyectoId={proyectoId}
          unif={unif}
          titulos={new Map(fuentes.map((f) => [f.id, f.titulo]))}
          salud={salud}
          isAdmin={isAdmin}
          busy={busy}
          post={post}
          onConfirmar={() => lanzar('fuentes')}
        />
      )}

      {isAdmin && !running && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className={`${s.btn} ${unif?.status === 'ok' ? '' : s.btnDark} justify-center`}
            disabled={!data.filtro.usadas || busy === 'unificar-fuentes'}
            onClick={() => lanzar('fuentes')}
          >
            {busy === 'unificar-fuentes' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {unif ? 'Volver a filtrar' : 'Filtrar con IA'}
          </button>
          {data.normas_activas > 0 && (
            <button
              type="button"
              className={`${s.btn} justify-center`}
              disabled={busy === 'unificar-todas'}
              title="Vuelve a leer también las normas que ya están activas: mejora su explicación y te pregunta si alguna sobra"
              onClick={() => lanzar('todas')}
            >
              {busy === 'unificar-todas' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Revisar también las {data.normas_activas} normas activas
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={ws.hudBtn} onClick={onGoNormas}>
          Ver las normas · {data.normas_activas}
        </button>
        <button type="button" className={ws.hudBtn} onClick={() => onModo('referencias')}>
          Ver las referencias · {data.referencias.length}
        </button>
      </div>

      <details className="group rounded-2xl border border-gray-100 px-3 py-2.5">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-medium text-gray-600 [&::-webkit-details-marker]:hidden">
          Ver lo que ha leído y cómo ha trabajado
          <ChevronDown className="h-4 w-4 text-gray-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-[13px] text-gray-500">
            {porLeer.length} {porLeer.length === 1 ? 'fuente' : 'fuentes'} · {miles(data.filtro.caracteres)} caracteres
            {nf.resumen.fuera ? ` · ${nf.resumen.fuera} quitadas sin IA` : ''}
            {unif?.usage ? ` · la última vez costó ${usd(unif.usage.cost_usd)}` : ''}
            {unif?.finished_at ? ` (${new Date(unif.finished_at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}
          </p>
          {listaFuentes(porLeer, 'Todavía no hay nada que filtrar: añade texto a mano, tareas o busca cambios en el repositorio.')}
          {!running && <PasosUnif pasos={unif?.progress?.pasos} />}
          {isAdmin && unif && <CopiarRegistro proyectoId={proyectoId} ambito="normas" ejecucion={unif.id} />}
        </div>
      </details>

      {err && <p className="text-sm text-red-700">{err}</p>}
    </>
  )
}

const PASO_ESTILO: Record<UnifPaso['estado'], { dot: string; t: string }> = {
  pendiente: { dot: 'bg-gray-300', t: 'Pendiente' },
  en_curso: { dot: 'bg-gray-900 animate-pulse', t: 'En curso' },
  hecho: { dot: 'bg-emerald-500', t: 'Hecho' },
  aviso: { dot: 'bg-amber-500', t: 'Con avisos' },
  error: { dot: 'bg-red-500', t: 'Error' },
}

/** Los pasos del filtro, con su estado y lo que hizo cada uno en la última ejecución. */
function PasosUnif({ pasos }: { pasos?: UnifPaso[] }) {
  return (
    <ol className="flex flex-col gap-1.5">
      {UNIF_PASOS.map((p, i) => {
        const st = pasos?.find((x) => x.id === p.id) || { estado: 'pendiente' as const, detalle: '' }
        const e = PASO_ESTILO[st.estado]
        return (
          <li key={p.id} className="flex gap-3 rounded-2xl bg-gray-50 px-3 py-2.5">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[12px] font-semibold text-gray-700 ring-1 ring-black/5">
              {st.estado === 'en_curso' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-gray-900">{p.titulo}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                  <span className={`h-2 w-2 rounded-full ${e.dot}`} />
                  {e.t}
                </span>
              </span>
              <span className={`block text-[13px] ${st.estado === 'error' ? 'text-red-700' : st.estado === 'aviso' ? 'text-amber-800' : 'text-gray-500'}`}>
                {st.detalle || p.que}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function SiguientePaso({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={`${ws.hudBtn} self-start`} onClick={onClick}>
      <Sparkles className="h-3.5 w-3.5" /> Siguiente: filtrar y unificar
    </button>
  )
}
