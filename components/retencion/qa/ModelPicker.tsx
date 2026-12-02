import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, Loader2, Search } from 'lucide-react'
import { readJson } from './http'

type Modelo = { id: string; name: string; prompt: number; completion: number; context: number }

const POPULARES = ['anthropic/', 'openai/', 'google/', 'x-ai/', 'deepseek/', 'mistralai/', 'qwen/', 'meta-llama/']

/** Dólares por millón de tokens, con pocos decimales. */
export const perM = (v: number) => {
  const n = v * 1_000_000
  return n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(3)
}

/** Nombre corto para mostrar un id de OpenRouter («anthropic/claude-haiku-5.5» → «claude-haiku-5.5»). */
export const shortModel = (id: string) => id.replace(/^~/, '').split('/').slice(1).join('/') || id

/**
 * Selector de modelo de IA (OpenRouter): busca entre todos los modelos y enseña cuánto cuesta cada
 * millón de tokens, para ir comparando cuál revisa mejor. También admite escribir un id a mano.
 */
export default function ModelPicker({
  api,
  value,
  onChange,
  disabled,
}: {
  api: string
  /** null = el modelo por defecto del sistema */
  value: string | null
  onChange: (model: string | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [modelos, setModelos] = useState<Modelo[] | null>(null)
  const [porDefecto, setPorDefecto] = useState('')
  const [q, setQ] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!open || modelos) return
    let cancelled = false
    fetch(`${api}?modelos=1`)
      .then((r) => readJson<any>(r))
      .then((d) => {
        if (cancelled) return
        setModelos((d.modelos as Modelo[]) || [])
        setPorDefecto(String(d.por_defecto || ''))
      })
      .catch((e) => !cancelled && setErr(e instanceof Error ? e.message : 'No se pudo cargar la lista'))
    return () => {
      cancelled = true
    }
  }, [open, modelos, api])

  const shown = useMemo(() => {
    const list = modelos || []
    const t = q.trim().toLowerCase()
    const pool = t ? list.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(t)) : list.filter((m) => POPULARES.some((p) => m.id.startsWith(p)))
    return pool.slice(0, 60)
  }, [modelos, q])

  const current = value || porDefecto
  const custom = /^~?[\w.-]+\/[\w.:-]+$/.test(q.trim()) && !(modelos || []).some((m) => m.id === q.trim())

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-xl bg-white px-3 text-left text-sm text-gray-900 ring-1 ring-black/10 hover:ring-black/20 disabled:opacity-50"
      >
        <span className="truncate">
          {value ? shortModel(value) : current ? `${shortModel(current)} (por defecto)` : 'Modelo por defecto'}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-2 ring-1 ring-black/10">
          <label className="flex h-9 items-center gap-2 rounded-full bg-gray-50 px-3 text-sm text-gray-500">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca: claude, gpt, gemini, deepseek…"
              className="w-full bg-transparent text-gray-900 outline-none placeholder:text-gray-400"
            />
          </label>
          <div className="max-h-64 overflow-y-auto">
            {!modelos && !err && (
              <p className="flex items-center gap-2 px-2 py-3 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Cargando modelos…
              </p>
            )}
            {err && <p className="px-2 py-3 text-sm text-red-700">{err}. Puedes escribir el id a mano (proveedor/modelo).</p>}
            {value !== null && (
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left text-sm text-gray-600 hover:bg-gray-50"
                onClick={() => {
                  onChange(null)
                  setOpen(false)
                }}
              >
                Volver al modelo por defecto{porDefecto ? ` (${shortModel(porDefecto)})` : ''}
              </button>
            )}
            {custom && (
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-xl px-2 py-2 text-left text-sm text-gray-900 hover:bg-gray-50"
                onClick={() => {
                  onChange(q.trim())
                  setOpen(false)
                  setQ('')
                }}
              >
                Usar «{q.trim()}»
              </button>
            )}
            {shown.map((m) => (
              <button
                key={m.id}
                type="button"
                className="flex w-full items-start justify-between gap-3 rounded-xl px-2 py-2 text-left hover:bg-gray-50"
                onClick={() => {
                  onChange(m.id)
                  setOpen(false)
                  setQ('')
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-gray-900">{m.name}</span>
                  <span className="block truncate text-[12px] text-gray-400">{m.id}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-[12px] tabular-nums text-gray-500">
                  {perM(m.prompt)} / {perM(m.completion)} $
                  {m.id === value && <Check className="h-4 w-4 text-emerald-600" />}
                </span>
              </button>
            ))}
            {modelos && !shown.length && !custom && <p className="px-2 py-3 text-sm text-gray-500">Ningún modelo con ese nombre.</p>}
          </div>
          <p className="px-2 text-[11px] text-gray-400">Precio por millón de tokens: entrada / salida (dólares). Sin buscar se ven los de los proveedores habituales.</p>
        </div>
      )}
    </div>
  )
}
