import { useState } from 'react'
import { AlertTriangle, Check, ExternalLink, RefreshCw, Trash2 } from 'lucide-react'
import { NIVEL, riesgo, type Alternativa, type EvaluacionGuardada, type Nivel } from '@/lib/auditoria/evaluaciones'
import { EtiquetaViabilidad } from '../apis/ApiDetalle'

const boton = 'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-700 ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-50 sm:h-9'

/** Las alternativas para un problema, una al lado de otra, y cuál conviene. */
export default function EvaluacionDetalle({ e, onElegir, onRepetir, onQuitar }: { e: EvaluacionGuardada; onElegir: (nombre: string | null) => void; onRepetir: () => void; onQuitar: () => void }) {
  const d = e.datos
  const [abierta, setAbierta] = useState<string | null>(d ? (e.elegida ?? d.recomendada) : null)
  if (!d) return null
  return (
    <div className="min-w-0 space-y-5 text-sm">
      {d.problema && <p className="leading-relaxed text-gray-700">{d.problema}</p>}
      <div className="rounded-2xl bg-emerald-50 p-3">
        <p className="font-medium text-emerald-900">Conviene: {d.recomendada}</p>
        <p className="mt-1 leading-relaxed text-emerald-900/80">{d.por_que}</p>
      </div>

      <div className="grid gap-2">
        {d.alternativas.map((a) => (
          <Tarjeta key={a.nombre} a={a} abierta={abierta === a.nombre} recomendada={a.nombre === d.recomendada} elegida={a.nombre === e.elegida} onAbrir={() => setAbierta(abierta === a.nombre ? null : a.nombre)} onElegir={() => onElegir(a.nombre === e.elegida ? null : a.nombre)} />
        ))}
      </div>

      <Lista t="Ya hemos hecho algo parecido" xs={d.similares.map((s) => `${s.proyecto}: ${s.aprovecha}`)} />
      <Lista t="Descartado" xs={d.descartadas.map((x) => `${x.nombre}: ${x.por_que}`)} />
      <Lista t="Se da por hecho, sin confirmar" xs={d.supuestos} />
      {d.fuentes.length > 0 && (
        <div>
          <h4 className="mb-1 font-medium text-gray-900">Consultado en internet</h4>
          <ul className="space-y-1">
            {d.fuentes.map((f) => (
              <li key={f.url}>
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="break-words text-emerald-700 hover:underline">
                  {f.titulo} <ExternalLink className="inline h-3 w-3" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {e.estado !== 'en_marcha' && (
          <button className={boton} onClick={onRepetir}>
            <RefreshCw className="h-4 w-4" /> Repetir con lo que se sabe ahora
          </button>
        )}
        <button className={boton} onClick={onQuitar}>
          <Trash2 className="h-4 w-4" /> Quitar
        </button>
      </div>
    </div>
  )
}

const TONO: Record<'bien' | 'medio' | 'mal', string> = { bien: 'bg-emerald-500', medio: 'bg-amber-400', mal: 'bg-red-500' }
function Medida({ t, v, bueno, nombres = NIVEL }: { t: string; v: Nivel; bueno: Nivel; nombres?: Record<Nivel, string> }) {
  const tono = v === 'media' ? 'medio' : v === bueno ? 'bien' : 'mal'
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-gray-600">
      <span className={`h-2 w-2 rounded-full ${TONO[tono]}`} /> {t} {nombres[v].toLowerCase()}
    </span>
  )
}

function Tarjeta({ a, abierta, recomendada, elegida, onAbrir, onElegir }: { a: Alternativa; abierta: boolean; recomendada: boolean; elegida: boolean; onAbrir: () => void; onElegir: () => void }) {
  const r = riesgo(a)
  return (
    <article className={`rounded-2xl p-3 ${elegida ? 'bg-emerald-50/60 ring-1 ring-emerald-300' : 'bg-gray-50'}`}>
      <button className="w-full text-left" aria-expanded={abierta} onClick={onAbrir}>
        <span className="flex items-start justify-between gap-2 font-medium text-gray-900">
          {a.nombre}
          {(elegida || recomendada) && <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs text-emerald-700 ring-1 ring-emerald-200">{elegida ? 'Elegida' : 'Recomendada'}</span>}
        </span>
        <span className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
          <Medida t="Complejidad" v={a.complejidad} bueno="baja" />
          <Medida t="Fiabilidad estimada" v={a.fiabilidad} bueno="alta" />
          <Medida t="Mantenimiento" v={a.mantenimiento} bueno="baja" nombres={{ baja: 'Bajo', media: 'Medio', alta: 'Alto' }} />
        </span>
      </button>
      {r && (
        <p className={`mt-2 flex items-start gap-1.5 text-xs ${r.grave ? 'text-red-700' : 'text-amber-800'}`}>
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> {r.texto}
        </p>
      )}
      {abierta && (
        <div className="mt-3 space-y-3">
          <p className="whitespace-pre-line leading-relaxed text-gray-700">{a.como_funciona}</p>
          {a.fiabilidad_motivo && <p className="text-gray-600">Fiabilidad: {a.fiabilidad_motivo}</p>}
          {a.tecnologia.length > 0 && <p className="text-gray-600">Tecnología: {a.tecnologia.join(', ')}.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Lista t="Ventajas" xs={a.ventajas} />
            <Lista t="Limitaciones" xs={a.limitaciones} />
            <Lista t="Hay que pedir al cliente" xs={a.pedir_al_cliente} />
            <Lista t="Hay que probar" xs={a.pruebas} />
          </div>
          {a.depende_de.length > 0 && (
            <div>
              <h4 className="mb-1 font-medium text-gray-900">Depende de</h4>
              <ul className="space-y-1">
                {a.depende_de.map((x) => (
                  <li key={`${x.programa}${x.operacion}`} className="flex items-start justify-between gap-2 text-gray-700">
                    <span className="min-w-0">
                      {x.programa}: {x.operacion}
                    </span>
                    <EtiquetaViabilidad v={x.viabilidad} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button className={`${boton} bg-white`} onClick={onElegir}>
            <Check className="h-4 w-4" /> {elegida ? 'Dejar de elegirla' : 'Elegir esta'}
          </button>
        </div>
      )}
    </article>
  )
}

function Lista({ t, xs }: { t: string; xs: string[] }) {
  if (!xs.length) return null
  return (
    <div>
      <h4 className="mb-1 font-medium text-gray-900">{t}</h4>
      <ul className="list-disc space-y-1 pl-4 text-gray-700">
        {xs.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  )
}
