import { useState } from 'react'
import { AlertTriangle, Check, ChevronDown, HelpCircle, Loader2, Minus, Sparkles } from 'lucide-react'
import s from './qa.module.css'
import ProbarNorma, { SaludLinea, type useNormasSalud } from './NormaSalud'
import { esPuntoDeActiva } from '@/lib/retencion/vigilancia/normas-choques'
import { grupoDe, porQueNo, puntosParaJuez, type Grupo } from '@/lib/retencion/vigilancia/normas-juez'
import type { Eleccion, UnifItem, UnifRun } from '@/lib/retencion/vigilancia/normas-filtro'

type Post = (key: string, body: Record<string, unknown>) => Promise<boolean>

/**
 * El resultado del filtro, en sencillo: qué ha guardado como norma, qué no y (solo si hace falta) lo que te
 * pregunta. Todo se puede cambiar con un botón.
 */
export default function FiltroResultado({
  proyectoId,
  unif,
  titulos,
  salud,
  isAdmin,
  busy,
  post,
  onConfirmar,
}: {
  proyectoId: string
  unif: UnifRun
  /** Título de cada fuente, para decir de dónde sale cada punto */
  titulos: Map<string, string>
  salud: ReturnType<typeof useNormasSalud>
  isAdmin: boolean
  busy: string | null
  post: Post
  /** Pasar la segunda revisión a lo que quedó sin confirmar */
  onConfirmar: () => void
}) {
  const [abierto, setAbierto] = useState<Grupo | null>(null)
  const [punto, setPunto] = useState<string | null>(null)
  const items = unif.items
  const de = (g: Grupo) => items.filter((i) => grupoDe(i) === g)
  const preguntas = de('preguntar')
  const normas = de('norma')
  const no = de('no')
  const igual = de('igual')
  // Resultados de antes de que el filtro decidiera solo (o sin respuesta del segundo revisor)
  const sinConfirmar = puntosParaJuez(items, []).length

  const cambiar = (i: UnifItem, esNorma: boolean) => post(`c-${i.id}`, { action: 'cambiar', unif_id: unif.id, item_id: i.id, es_norma: esNorma })
  const decidir = (i: UnifItem, decision: 'retirada' | 'descartada') => post(`c-${i.id}`, { action: 'decidir', unif_id: unif.id, item_id: i.id, decision })

  const detalle = (i: UnifItem) => (
    <>
      {i.original && (
        <span className={s.liSub}>
          <b className="font-medium text-gray-600">Antes decía: </b>
          {i.original}
        </span>
      )}
      {i.contexto && (
        <span className={s.liSub}>
          <b className="font-medium text-gray-600">Por qué existe: </b>
          {i.contexto}
        </span>
      )}
      {i.como_comprobar && (
        <span className={s.liSub}>
          <b className="font-medium text-gray-600">Cómo se comprueba: </b>
          {i.como_comprobar}
        </span>
      )}
      {i.norma && salud.data && i.accion !== 'nueva' && <SaludLinea salud={salud.data.normas[i.norma]} revisadas={salud.data.revisadas} dias={salud.data.dias} />}
      {i.fuentes.length > 0 && <span className={s.src}>Sale de: {i.fuentes.map((f) => titulos.get(f) || f).join(' · ')}</span>}
    </>
  )

  const fila = (i: UnifItem, g: 'norma' | 'no') => (
    <div key={i.id} className="rounded-2xl bg-white px-3 py-2.5 ring-1 ring-black/5">
      <div className="flex items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPunto(punto === i.id ? null : i.id)} aria-expanded={punto === i.id}>
          <span className="block text-[13px] text-gray-900">{i.regla}</span>
          {g === 'no' && <span className="mt-0.5 block text-[12px] text-gray-500">{porQueNo(i)}</span>}
          {g === 'norma' && (i.creada || i.sustituida) && (
            <span className="mt-0.5 block text-[12px] text-gray-400">
              {i.creada}
              {i.sustituida && i.sustituida !== i.creada ? ` · sustituye a ${i.sustituida}` : ''}
            </span>
          )}
        </button>
        {isAdmin && (
          <button
            type="button"
            className="shrink-0 rounded-full bg-gray-100 px-3 py-1.5 text-[12px] font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"
            disabled={busy === `c-${i.id}`}
            onClick={() => {
              if (g === 'no') void cambiar(i, true)
              else if (window.confirm('¿Quitar esta norma? No se borra: puedes recuperarla aquí mismo.')) void cambiar(i, false)
            }}
          >
            {busy === `c-${i.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : g === 'norma' ? 'No es norma' : 'Sí es norma'}
          </button>
        )}
      </div>
      {punto === i.id && <div className="mt-2 flex flex-col gap-1 border-t border-gray-100 pt-2">{detalle(i)}</div>}
    </div>
  )

  const caja = (g: 'norma' | 'no', titulo: string, lista: UnifItem[]) => (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        className="flex items-center gap-2.5 rounded-2xl bg-gray-50 px-3 py-3 text-left disabled:opacity-60"
        disabled={!lista.length}
        onClick={() => setAbierto(abierto === g ? null : g)}
        aria-expanded={abierto === g}
      >
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${g === 'norma' ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'}`}>
          {g === 'norma' ? <Check className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
        </span>
        <span className="flex-1 text-sm font-medium text-gray-900">{titulo}</span>
        <span className="text-lg font-semibold tabular-nums text-gray-900">{lista.length}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${abierto === g ? 'rotate-180' : ''}`} />
      </button>
      {abierto === g && lista.map((i) => fila(i, g))}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      {preguntas.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-2xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
          <Check className="h-4 w-4 shrink-0 text-emerald-700" />
          <p className="text-[13px] text-emerald-900">
            <b>No tienes que hacer nada.</b> El filtro lo ha decidido y guardado solo.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <HelpCircle className="h-4 w-4 text-amber-600" />
            Te toca decidir · {preguntas.length}
          </p>
          {isAdmin && sinConfirmar > 1 && (
            <button type="button" className={`${s.btn} justify-center`} onClick={onConfirmar}>
              <Sparkles className="h-3.5 w-3.5" />
              Que decida la IA estas {sinConfirmar}
            </button>
          )}
          {preguntas.map((i) => (
            <div key={i.id} className="flex flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-amber-200">
              {i.choques?.length ? (
                <Contradiccion item={i} isAdmin={isAdmin} busy={busy === `r-${i.id}`} onElegir={(eleccion) => void post(`r-${i.id}`, { action: 'resolver', unif_id: unif.id, item_id: i.id, eleccion })} />
              ) : (
                <>
                  <p className="text-[14px] font-medium text-gray-900">{i.regla}</p>
                  <p className="text-[13px] text-amber-800">
                    {i.accion === 'retirar' ? `La IA cree que ${i.norma} sobra. ${i.motivo}` : i.duda || 'Todavía sin confirmar.'}
                  </p>
                  {i.accion !== 'retirar' && (
                    <ProbarNorma proyectoId={proyectoId} isAdmin={isAdmin} norma={{ regla: i.regla, contexto: i.contexto, como_comprobar: i.como_comprobar, gravedad: i.gravedad, code: i.norma }} />
                  )}
                  {isAdmin && (
                    <span className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className={`${s.btn} ${s.btnDark}`}
                        disabled={busy === `c-${i.id}`}
                        onClick={() => void (i.accion === 'retirar' ? decidir(i, 'retirada') : cambiar(i, true))}
                      >
                        {busy === `c-${i.id}` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {i.accion === 'retirar' ? 'Quitar la norma' : 'Sí, es norma'}
                      </button>
                      <button type="button" className={s.btn} disabled={busy === `c-${i.id}`} onClick={() => void (i.accion === 'retirar' ? decidir(i, 'descartada') : cambiar(i, false))}>
                        {i.accion === 'retirar' ? 'Dejarla' : 'No es norma'}
                      </button>
                    </span>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {caja('norma', 'Son normas', normas)}
      {caja('no', 'No son normas', no)}
      {igual.length > 0 && (
        <p className="px-1 text-[13px] text-gray-500">
          {igual.length === 1 ? '1 norma que ya tenías sigue igual.' : `${igual.length} normas que ya tenías siguen igual.`}
        </p>
      )}
    </div>
  )
}

/**
 * La alerta de un punto que no se puede cumplir a la vez que otra cosa. Se enseñan las dos versiones y
 * decide una persona.
 */
function Contradiccion({ item, isAdmin, busy, onElegir }: { item: UnifItem; isAdmin: boolean; busy: boolean; onElegir: (e: Eleccion) => void }) {
  const choques = item.choques || []
  const activa = esPuntoDeActiva(item.id)
  const otras = choques.map((c) => c.norma || 'la otra').join(', ')
  const contraNorma = choques.some((c) => c.norma)
  return (
    <span className="flex flex-col gap-2 rounded-2xl bg-red-50 p-3 ring-1 ring-red-200">
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-red-800">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        Contradicción: decide cuál vale
      </span>
      {choques.map((c) => (
        <span key={c.norma || c.punto} className="flex flex-col gap-1">
          <span className="text-[13px] text-red-900">{c.explicacion}</span>
          <span className="rounded-xl bg-white px-3 py-2 text-[13px] text-gray-800 ring-1 ring-black/5">
            <b className="font-semibold">{c.norma ? `Ya tienes (${c.norma}): ` : 'Otro punto nuevo: '}</b>
            {c.texto}
          </span>
        </span>
      ))}
      <span className="rounded-xl bg-white px-3 py-2 text-[13px] text-gray-800 ring-1 ring-black/5">
        <b className="font-semibold">{activa ? `Y también (${item.norma}): ` : `Lo nuevo${item.fecha ? ` (${item.fecha})` : ''}: `}</b>
        {item.regla}
      </span>
      {isAdmin && (
        <span className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={busy} onClick={() => onElegir('nueva')}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {activa ? `Vale ${item.norma}` : contraNorma ? 'Vale lo nuevo' : 'Vale esta'}
          </button>
          <button type="button" className={s.btn} disabled={busy} onClick={() => onElegir('anterior')}>
            {activa ? `Vale ${otras}` : contraNorma ? 'Vale lo de antes' : 'Vale la otra'}
          </button>
          <button type="button" className={s.btn} disabled={busy} onClick={() => onElegir('las_dos')}>
            No se contradicen
          </button>
        </span>
      )}
    </span>
  )
}
