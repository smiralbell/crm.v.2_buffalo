import { useState } from 'react'
import { Check, Copy, Loader2, Repeat2, X } from 'lucide-react'
import s from './qa.module.css'
import { usd } from './BrainPanel'
import type { Accion, Analisis, ConvReview, DayMetrics, ExamenRevisor, Promesa, Repetido, Tarea } from '@/lib/retencion/vigilancia/types'

/** Lo que se ve de la segunda mirada: qué hacer hoy, lo de cada conversación y el examen del revisor. */

const VISIBLES = 4

function Bloque({ titulo, punto, tareas, quien }: { titulo: string; punto: string; tareas: Tarea[]; quien: (t: Tarea) => string | null }) {
  const [todas, setTodas] = useState(false)
  const lista = todas ? tareas : tareas.slice(0, VISIBLES)
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="inline-flex items-center gap-2 text-sm font-semibold text-gray-900">
        <span className={`h-2.5 w-2.5 rounded-full ${punto}`} />
        {titulo} · {tareas.length}
      </p>
      <ul className="flex flex-col gap-1.5">
        {lista.map((t, i) => (
          <li key={i} className="break-words rounded-xl bg-gray-50 px-3 py-2 text-[13px] leading-relaxed text-gray-700">
            {quien(t) && <b className="text-gray-900">{quien(t)}: </b>}
            {t.texto}
          </li>
        ))}
      </ul>
      {tareas.length > VISIBLES && (
        <button type="button" className="self-start text-[12px] font-medium text-gray-500 underline underline-offset-2" onClick={() => setTodas(!todas)}>
          {todas ? 'Ver menos' : `Ver las ${tareas.length}`}
        </button>
      )}
    </div>
  )
}

function Cambio({ r }: { r: Repetido }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-gray-50 px-3 py-2 text-[13px] leading-relaxed text-gray-700">
      <span className="break-words">
        <b className="text-gray-900">{r.veces} veces:</b> {r.titulo}
      </span>
      {r.cambio && (
        <>
          <span className="text-[12px] font-medium text-gray-500">Para pegar en su prompt</span>
          <span className="whitespace-pre-wrap break-words rounded-xl bg-white px-3 py-2 ring-1 ring-black/5">{r.cambio}</span>
          <button
            type="button"
            className={`${s.btn} self-start`}
            onClick={() => {
              void navigator.clipboard.writeText(r.cambio || '').then(() => {
                setCopiado(true)
                setTimeout(() => setCopiado(false), 2000)
              })
            }}
          >
            {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </>
      )}
    </div>
  )
}

/** Lo primero que se mira por la mañana: qué hay que hacer hoy, qué se puede mejorar y qué se repite. */
export function ParaHacer({ m, convs }: { m: DayMetrics | null | undefined; convs: ConvReview[] | null }) {
  if (!m) return null
  const hoy = (m.hacer || []).filter((t) => t.nivel === 'hoy')
  const mejorar = (m.hacer || []).filter((t) => t.nivel === 'mejorar')
  // El nombre solo les llega a los administradores: a los demás no se les enseña
  const quien = (t: Tarea) => convs?.find((c) => c.fuente === t.fuente && c.conv_id === t.conv_id)?.contacto?.nombre || null
  return (
    <>
      {hoy.length > 0 && <Bloque titulo="Hacer hoy" punto="bg-red-500" tareas={hoy} quien={quien} />}
      {mejorar.length > 0 && <Bloque titulo="Mejorar cuando podáis" punto="bg-amber-500" tareas={mejorar} quien={quien} />}
      {!!m.repetidos?.length && (
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
          <p className="inline-flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Repeat2 className="h-4 w-4 text-gray-500" />
            Se repite esta semana
          </p>
          {m.repetidos.map((r, i) => (
            <Cambio key={i} r={r} />
          ))}
        </div>
      )}
    </>
  )
}

const ACCION: Record<Accion['estado'], { t: string; punto: string }> = {
  hecho: { t: 'Pasó', punto: 'bg-emerald-500' },
  no_hecho: { t: 'No pasó', punto: 'bg-red-500' },
  no_se_sabe: { t: 'No se puede comprobar', punto: 'bg-gray-300' },
}

const PROMESA: Record<Promesa['estado'], string> = {
  pendiente: 'se comprobará cuando toque',
  cumplida: 'cumplida',
  incumplida: 'sin cumplir',
  no_se_sabe: 'no se puede comprobar en su sistema',
}

const caja = 'flex flex-col gap-1 rounded-xl bg-gray-50 px-3 py-2 text-[12.5px] leading-relaxed text-gray-700'

/** La segunda mirada de una conversación. Las instrucciones saltadas de peso ya salen arriba como fallos. */
export function AFondo({ a }: { a: Analisis }) {
  const detalles = a.manual.filter((f) => f.gravedad === 'baja')
  return (
    <span className="mt-1 flex flex-col gap-1.5">
      {a.urgente && (
        <span className="block rounded-xl bg-red-50 px-3 py-2 text-[12.5px] leading-relaxed text-red-800">
          <b>Hacer hoy:</b> {a.urgente}
        </span>
      )}
      {a.sistema.length > 0 && (
        <span className={caja}>
          <b className="text-gray-900">Por detrás tenía que pasar</b>
          {a.sistema.map((x, i) => (
            <span key={i} className="flex items-start gap-2">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${ACCION[x.estado].punto}`} />
              <span className="min-w-0 break-words">
                {x.que} · <b>{ACCION[x.estado].t}</b>
                {x.detalle && <span className="block text-gray-500">{x.detalle}</span>}
              </span>
            </span>
          ))}
        </span>
      )}
      {a.humano.length > 0 && (
        <span className={caja}>
          <b className="text-gray-900">Esto no lo diría una persona</b>
          {a.humano.map((f, i) => (
            <span key={i} className="block">
              <span className="block italic text-gray-500">«{f.cita}»</span>
              <span className="block">{f.porque}</span>
              <span className="block text-emerald-800">Mejor: «{f.mejor}»</span>
            </span>
          ))}
        </span>
      )}
      {a.mejorable && <span className="block text-[12.5px] text-gray-600">Se podía atender mejor: {a.mejorable}</span>}
      {detalles.map((f, i) => (
        <span key={i} className="block text-[12.5px] text-gray-500">
          Detalle de su prompt: {f.porque}
        </span>
      ))}
      {a.promesas.map((p, i) => (
        <span key={i} className="block text-[12.5px] text-gray-500">
          Prometió: {p.que} ({PROMESA[p.estado]})
        </span>
      ))}
    </span>
  )
}

/** ¿Se puede uno fiar del revisor? Diez conversaciones inventadas, y tiene que acertar las diez. */
export function ExamenRevisorCard({ e, isAdmin, busy, onLanzar }: { e: ExamenRevisor | null | undefined; isAdmin: boolean; busy: boolean; onLanzar: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const enMarcha = e?.estado === 'en_marcha'
  const listo = e?.estado === 'hecho' && e.aciertos === e.total
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-white p-4 ring-1 ring-black/5">
      <p className="text-sm font-semibold text-gray-900">¿Se puede uno fiar del revisor?</p>
      <p className="text-[12.5px] leading-relaxed text-gray-500">
        Se inventan 10 conversaciones con el prompt de este cliente: 5 bien hechas y 5 con un fallo escondido. El revisor está listo cuando acierta las 10.
      </p>
      {enMarcha ? (
        <p className="inline-flex items-center gap-2 text-[13px] text-gray-700">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {e.casos.length ? `Corrigiendo: ${e.hechos} de ${e.total}` : 'Inventando las conversaciones…'}
        </p>
      ) : e?.estado === 'error' ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] text-red-800">No se pudo hacer el examen: {e.error}</p>
      ) : e ? (
        <p className="flex items-start gap-2 text-[13px] text-gray-800">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${listo ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <span>
            <b>
              {listo ? 'Listo' : 'Todavía no'}: acierta {e.aciertos} de {e.total}.
            </b>{' '}
            {listo ? '' : 'Mira en cuáles falla y ajusta las normas o el prompt.'}
            <span className="block text-[12px] text-gray-400">
              {new Date(e.at).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}
              {e.coste_usd != null ? ` · coste ${usd(e.coste_usd)}` : ''}
            </span>
          </span>
        </p>
      ) : (
        <p className="inline-flex items-center gap-2 text-[13px] text-gray-500">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
          Todavía no se ha examinado.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {isAdmin && (
          <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={busy || enMarcha} onClick={onLanzar}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {e ? 'Volver a examinar' : 'Examinar al revisor'}
          </button>
        )}
        {!!e?.casos.length && (
          <button type="button" className={s.btn} onClick={() => setAbierto(!abierto)}>
            {abierto ? 'Ocultar' : 'Ver las conversaciones'}
          </button>
        )}
      </div>
      {abierto &&
        e?.casos.map((c, i) => (
          <details key={i} className="rounded-xl bg-gray-50 px-3 py-2 text-[12.5px] text-gray-700">
            <summary className="flex cursor-pointer items-start gap-2">
              {c.ok == null ? (
                <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-gray-400" />
              ) : c.ok ? (
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              )}
              <span className="min-w-0 break-words">
                <b className="text-gray-900">{c.titulo}</b>
                <span className="block text-gray-500">{c.fallo ? `Tenía un fallo: ${c.fallo}` : 'Estaba bien hecha'}</span>
              </span>
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed">{c.conversacion}</p>
            {c.dijo && <p className="mt-2 text-gray-500">El revisor dijo: {c.dijo}</p>}
          </details>
        ))}
    </div>
  )
}
