import { useState } from 'react'
import { Check, Copy, Mail, Pencil, Plus, X } from 'lucide-react'
import { seguimientoEnTexto, type AccionCierre, type Cierre, type Duda, type Pedido } from '@/lib/auditoria/cierre'
import type { Reunion } from '@/lib/auditoria/types'
import EditarTexto from '../EditarTexto'

const boton = 'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-700 ring-1 ring-black/10 hover:bg-gray-50 sm:h-9'
const icono = 'shrink-0 p-2 text-gray-400 hover:text-gray-800'

/** El único sitio con todo lo que falta: lo que da el cliente y lo que resolvemos nosotros. */
export default function Seguimiento({ c, r, email, ocupado, onAccion }: { c: Cierre; r: Reunion; email: string | null; ocupado: boolean; onAccion: (a: AccionCierre) => void }) {
  const [nuevo, setNuevo] = useState<'pedido' | 'duda' | null>(null)
  const [copiado, setCopiado] = useState(false)
  const pedir = c.pedir.filter((p) => !p.quitado).sort((a, b) => Number(a.hecho) - Number(b.hecho) || Number(b.imprescindible) - Number(a.imprescindible))
  const dudas = c.dudas.filter((d) => !d.quitada).sort((a, b) => Number(a.resuelta) - Number(b.resuelta))
  const texto = seguimientoEnTexto(c, r)
  return (
    <section className="space-y-5 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-900">Pedir al cliente</h2>
          <button className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-sm text-gray-600 hover:bg-gray-100" onClick={() => setNuevo('pedido')}>
            <Plus className="h-4 w-4" /> Añadir
          </button>
        </div>
        {nuevo === 'pedido' && (
          <EditarTexto
            inicial=""
            etiqueta="Qué hay que pedirle"
            onCancelar={() => setNuevo(null)}
            onGuardar={(t) => {
              onAccion({ que: 'pedido_crear', texto: t })
              setNuevo(null)
            }}
          />
        )}
        {!pedir.length && <p className="text-sm text-gray-500">No hay que pedirle nada.</p>}
        <ul className="space-y-1">
          {pedir.map((p) => (
            <FilaPedido key={p.id} p={p} ocupado={ocupado} onAccion={onAccion} />
          ))}
        </ul>
        {pedir.some((p) => !p.hecho) && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              className={boton}
              onClick={() =>
                void navigator.clipboard.writeText(texto.cuerpo).then(() => {
                  setCopiado(true)
                  window.setTimeout(() => setCopiado(false), 2000)
                })
              }
            >
              {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copiado ? 'Copiado' : 'Copiar para el cliente'}
            </button>
            <a className={boton} href={`mailto:${encodeURIComponent(email ?? '')}?subject=${encodeURIComponent(texto.asunto)}&body=${encodeURIComponent(texto.cuerpo)}`}>
              <Mail className="h-4 w-4" /> Abrir en mi correo
            </a>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-900">Dudas técnicas</h2>
          <button className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-sm text-gray-600 hover:bg-gray-100" onClick={() => setNuevo('duda')}>
            <Plus className="h-4 w-4" /> Añadir
          </button>
        </div>
        {nuevo === 'duda' && (
          <EditarDuda
            onCancelar={() => setNuevo(null)}
            onGuardar={(d) => {
              onAccion({ que: 'duda_crear', ...d })
              setNuevo(null)
            }}
          />
        )}
        {!dudas.length && <p className="text-sm text-gray-500">Ninguna abierta.</p>}
        <ul className="space-y-2">
          {dudas.map((d) => (
            <FilaDuda key={d.id} d={d} ocupado={ocupado} onAccion={onAccion} />
          ))}
        </ul>
      </div>
    </section>
  )
}

function Casilla({ marcada, etiqueta, ocupado, onCambio }: { marcada: boolean; etiqueta: string; ocupado: boolean; onCambio: () => void }) {
  return (
    <button role="checkbox" aria-checked={marcada} aria-label={etiqueta} disabled={ocupado} onClick={onCambio} className="-m-2 shrink-0 p-2">
      <span className={`flex h-5 w-5 items-center justify-center rounded-md ring-1 ${marcada ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white ring-black/20'}`}>{marcada && <Check className="h-3.5 w-3.5" />}</span>
    </button>
  )
}

function FilaPedido({ p, ocupado, onAccion }: { p: Pedido; ocupado: boolean; onAccion: (a: AccionCierre) => void }) {
  const [edita, setEdita] = useState(false)
  if (edita)
    return (
      <li>
        <EditarTexto
          inicial={p.texto}
          etiqueta="Qué hay que pedirle"
          onCancelar={() => setEdita(false)}
          onGuardar={(texto) => {
            onAccion({ que: 'pedido', id: p.id, texto })
            setEdita(false)
          }}
        />
      </li>
    )
  return (
    <li className="flex items-start gap-3 py-1 text-sm">
      <Casilla marcada={p.hecho} etiqueta={`Recibido: ${p.texto}`} ocupado={ocupado} onCambio={() => onAccion({ que: 'pedido', id: p.id, hecho: !p.hecho })} />
      <span className={`min-w-0 flex-1 ${p.hecho ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
        {p.texto}
        {!p.hecho && (
          <button
            className={`ml-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${p.imprescindible ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-500'}`}
            title={p.imprescindible ? 'Sin esto no se puede presupuestar. Toca para quitarlo' : 'Toca si sin esto no se puede presupuestar'}
            disabled={ocupado}
            onClick={() => onAccion({ que: 'pedido', id: p.id, imprescindible: !p.imprescindible })}
          >
            {p.imprescindible ? 'Imprescindible' : 'Puede esperar'}
          </button>
        )}
      </span>
      <span className="-my-1.5 flex">
        <button className={icono} aria-label="Editar" onClick={() => setEdita(true)}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button className={icono} aria-label="Quitar" disabled={ocupado} onClick={() => onAccion({ que: 'pedido', id: p.id, quitado: true })}>
          <X className="h-4 w-4" />
        </button>
      </span>
    </li>
  )
}

function FilaDuda({ d, ocupado, onAccion }: { d: Duda; ocupado: boolean; onAccion: (a: AccionCierre) => void }) {
  const [edita, setEdita] = useState(false)
  if (edita)
    return (
      <li>
        <EditarDuda
          d={d}
          onCancelar={() => setEdita(false)}
          onGuardar={(x) => {
            onAccion({ que: 'duda', id: d.id, ...x })
            setEdita(false)
          }}
        />
      </li>
    )
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-gray-50 p-3 text-sm">
      <Casilla marcada={d.resuelta} etiqueta={`Resuelta: ${d.texto}`} ocupado={ocupado} onCambio={() => onAccion({ que: 'duda', id: d.id, resuelta: !d.resuelta })} />
      <span className="min-w-0 flex-1">
        <span className={`block font-medium ${d.resuelta ? 'text-gray-400 line-through' : 'text-gray-900'}`}>{d.texto}</span>
        {!d.resuelta && (
          <span className="mt-0.5 block text-gray-600">
            <span className="font-medium text-gray-800">{d.responsable}:</span> {d.accion}
          </span>
        )}
      </span>
      <span className="-my-1.5 flex">
        <button className={icono} aria-label="Editar" onClick={() => setEdita(true)}>
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button className={icono} aria-label="Quitar" disabled={ocupado} onClick={() => onAccion({ que: 'duda', id: d.id, quitada: true })}>
          <X className="h-4 w-4" />
        </button>
      </span>
    </li>
  )
}

function EditarDuda({ d, onGuardar, onCancelar }: { d?: Duda; onGuardar: (x: { texto: string; responsable: string; accion: string }) => void; onCancelar: () => void }) {
  const [x, setX] = useState({ texto: d?.texto ?? '', responsable: d?.responsable ?? '', accion: d?.accion ?? '' })
  const campo = 'w-full rounded-xl bg-white px-3 py-2 text-base ring-1 ring-black/10 sm:text-sm'
  const falta = !x.texto.trim() || !x.responsable.trim() || !x.accion.trim()
  return (
    <form
      className="space-y-2 rounded-2xl bg-gray-50 p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        if (!falta) onGuardar({ texto: x.texto.trim(), responsable: x.responsable.trim(), accion: x.accion.trim() })
      }}
    >
      <input autoFocus aria-label="Duda" placeholder="Qué hay que aclarar" maxLength={400} value={x.texto} onChange={(e) => setX({ ...x, texto: e.target.value })} className={campo} />
      <input aria-label="Responsable" placeholder="Quién se encarga" maxLength={80} value={x.responsable} onChange={(e) => setX({ ...x, responsable: e.target.value })} className={campo} />
      <input aria-label="Acción" placeholder="Qué tiene que hacer" maxLength={400} value={x.accion} onChange={(e) => setX({ ...x, accion: e.target.value })} className={campo} />
      <div className="flex gap-2">
        <button disabled={falta} className="rounded-xl bg-emerald-600 px-3 py-2 text-white disabled:opacity-50">
          Guardar
        </button>
        <button type="button" onClick={onCancelar} className="rounded-xl px-3 py-2 text-gray-600">
          Cancelar
        </button>
      </div>
    </form>
  )
}
