import { useState } from 'react'
import { Pencil, Plus, Quote, Undo2, X } from 'lucide-react'
import { TIPOS_DATO, type Accion, type Dato, type Ficha, type TipoDato } from '@/lib/auditoria/ficha'
import EditarTexto from './EditarTexto'

const icono = 'p-2 sm:p-1.5 text-gray-400 hover:text-gray-800'

/** Lo que se va sabiendo. Cada dato enseña dónde se dijo y se puede corregir. */
export default function FichaViva({ ficha, hablantes, onAccion, onVer }: { ficha: Ficha; hablantes: string[]; onAccion: (a: Accion) => void; onVer: (segs: number[]) => void }) {
  const [creando, setCreando] = useState(false)
  const [tipo, setTipo] = useState<TipoDato>('explicacion')
  const [quitados, setQuitados] = useState(false)
  const nombres = Object.fromEntries(ficha.personas.map((p) => [p.hablante, p.nombre]))
  const vivos = ficha.datos.filter((d) => !d.quitado)
  const fuera = ficha.datos.filter((d) => d.quitado)
  // Lo que no cuadra y lo que falta, arriba: es lo que hay que resolver antes de irse
  const orden: TipoDato[] = ['contradiccion', 'falta', ...TIPOS_DATO.map((t) => t.clave).filter((t) => t !== 'contradiccion' && t !== 'falta')]

  return (
    <section className="space-y-4 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">Ficha</h2>
        <button className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-600 hover:bg-gray-100 sm:h-8" onClick={() => setCreando(true)}>
          <Plus className="h-4 w-4" /> Apuntar un dato
        </button>
      </div>
      {creando && (
        <div className="space-y-2">
          <select aria-label="Tipo de dato" value={tipo} onChange={(e) => setTipo(e.target.value as TipoDato)} className="h-9 rounded-full bg-gray-100 px-3 text-sm text-gray-700">
            {TIPOS_DATO.map((t) => (
              <option key={t.clave} value={t.clave}>
                {t.nombre}
              </option>
            ))}
          </select>
          <EditarTexto
            inicial=""
            etiqueta="Qué hay que recordar"
            onCancelar={() => setCreando(false)}
            onGuardar={(texto) => {
              onAccion({ que: 'dato_crear', tipo, texto })
              setCreando(false)
            }}
          />
        </div>
      )}

      {hablantes.length > 0 && <Personas ficha={ficha} hablantes={hablantes} onAccion={onAccion} />}

      {!vivos.length && !creando && <p className="text-sm text-gray-500">Se irá rellenando sola con lo que se diga.</p>}
      <div className="gap-6 space-y-4 xl:columns-2 xl:space-y-0">
        {orden.map((clave) => {
          const datos = vivos.filter((d) => d.tipo === clave)
          if (!datos.length) return null
          return (
            <div key={clave} className="break-inside-avoid xl:pb-4">
              <h3 className={`mb-1 text-xs font-semibold ${clave === 'contradiccion' ? 'text-red-700' : clave === 'falta' ? 'text-amber-700' : 'text-gray-500'}`}>{TIPOS_DATO.find((t) => t.clave === clave)!.nombre}</h3>
              <ul className="space-y-1">
                {datos.map((d) => (
                  <Fila key={d.id} d={d} quien={d.quien ? nombres[d.quien] || d.quien : null} onAccion={onAccion} onVer={onVer} />
                ))}
              </ul>
            </div>
          )
        })}
      </div>

      {fuera.length > 0 && (
        <div className="text-xs text-gray-500">
          <button className="underline-offset-2 hover:underline" aria-expanded={quitados} onClick={() => setQuitados(!quitados)}>
            {fuera.length} {fuera.length === 1 ? 'dato quitado' : 'datos quitados'}
          </button>
          {quitados && (
            <ul className="mt-2 space-y-1">
              {fuera.map((d) => (
                <li key={d.id} className="flex items-center gap-2 text-sm text-gray-400">
                  <span className="min-w-0 flex-1 line-through">{d.texto}</span>
                  <button className={icono} aria-label="Recuperar este dato" title="Recuperar" onClick={() => onAccion({ que: 'dato_recuperar', id: d.id })}>
                    <Undo2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function Fila({ d, quien, onAccion, onVer }: { d: Dato; quien: string | null; onAccion: (a: Accion) => void; onVer: (segs: number[]) => void }) {
  const [editando, setEditando] = useState(false)
  if (editando) {
    return (
      <li>
        <EditarTexto
          inicial={d.texto}
          etiqueta="Dato"
          onCancelar={() => setEditando(false)}
          onGuardar={(texto) => {
            onAccion({ que: 'dato_editar', id: d.id, texto })
            setEditando(false)
          }}
        />
      </li>
    )
  }
  return (
    <li className="group flex items-start gap-1 text-sm text-gray-800">
      <span className="min-w-0 flex-1 py-1 leading-snug">
        {d.texto}
        {quien && <span className="text-xs text-gray-400"> · {quien}</span>}
      </span>
      {d.segs.length > 0 && (
        <button className={icono} aria-label="Ver dónde se dice" title="Ver dónde se dice" onClick={() => onVer(d.segs)}>
          <Quote className="h-4 w-4" />
        </button>
      )}
      <button className={icono} aria-label="Corregir" title="Corregir" onClick={() => setEditando(true)}>
        <Pencil className="h-4 w-4" />
      </button>
      <button className={icono} aria-label="Quitar" title="Quitar" onClick={() => onAccion({ que: 'dato_quitar', id: d.id })}>
        <X className="h-4 w-4" />
      </button>
    </li>
  )
}

/** Quién es cada voz: al poner el nombre, cambia en toda la transcripción. */
function Personas({ ficha, hablantes, onAccion }: { ficha: Ficha; hablantes: string[]; onAccion: (a: Accion) => void }) {
  const [editando, setEditando] = useState<string | null>(null)
  const [nombre, setNombre] = useState('')
  const [papel, setPapel] = useState<'cliente' | 'buffalo' | ''>('')
  const abrir = (h: string) => {
    const p = ficha.personas.find((x) => x.hablante === h)
    setNombre(p && p.nombre !== h ? p.nombre : '')
    setPapel(p?.papel ?? '')
    setEditando(h)
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {hablantes.map((h) => {
          const p = ficha.personas.find((x) => x.hablante === h)
          return (
            <button key={h} onClick={() => abrir(h)} title="Poner nombre" className="min-h-[2.25rem] rounded-full bg-gray-100 px-3 text-xs text-gray-700 hover:bg-gray-200">
              {p?.nombre || h}
              {p?.papel && <span className="text-gray-400"> · {p.papel === 'buffalo' ? 'Buffalo' : p.cargo || 'cliente'}</span>}
            </button>
          )
        })}
      </div>
      {editando && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-gray-50 p-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (nombre.trim()) onAccion({ que: 'persona', hablante: editando, nombre: nombre.trim(), papel: papel || null })
            setEditando(null)
          }}
        >
          <input autoFocus aria-label={`Nombre de ${editando}`} placeholder={`¿Quién es ${editando}?`} value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} className="h-10 min-w-0 flex-1 basis-40 rounded-xl bg-white px-3 text-base ring-1 ring-black/10 sm:h-9 sm:text-sm" />
          <select aria-label="De qué parte viene" value={papel} onChange={(e) => setPapel(e.target.value as typeof papel)} className="h-10 rounded-full bg-white px-3 text-sm ring-1 ring-black/10 sm:h-9">
            <option value="">Sin indicar</option>
            <option value="cliente">Cliente</option>
            <option value="buffalo">Buffalo</option>
          </select>
          <button className="h-10 rounded-xl bg-emerald-600 px-3 text-sm text-white sm:h-9">Guardar</button>
          <button type="button" onClick={() => setEditando(null)} className="h-10 px-2 text-sm text-gray-600 sm:h-9">
            Cancelar
          </button>
        </form>
      )}
    </div>
  )
}
