import { useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, Mail, RefreshCw } from 'lucide-react'
import { API_LABEL, CAMPOS_API, vigente, VIABILIDAD, type ApiGuardada, type CorreoFabricante, type Enlace, type OperacionApi } from '@/lib/auditoria/apis'
import type { Viabilidad } from '@/lib/auditoria/ficha'
import { mensajeDe, pedir } from '../pedir'

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' })
const boton = 'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-700 ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-50 sm:h-9'

export function EtiquetaViabilidad({ v }: { v: Viabilidad | null }) {
  const x = v ? VIABILIDAD[v] : null
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium text-gray-700" title={x?.que ?? 'Todavía sin investigar'}>
      <span className={`h-2.5 w-2.5 rounded-full ${x?.punto ?? 'bg-gray-300'}`} /> {x?.nombre ?? 'Sin investigar'}
    </span>
  )
}

function Fuente({ url }: { url: string | null }) {
  if (!url) return null
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-emerald-700 hover:underline">
      fuente <ExternalLink className="h-3 w-3" />
    </a>
  )
}

function Enlaces({ xs }: { xs: Enlace[] }) {
  return (
    <ul className="space-y-1">
      {xs.map((e) => (
        <li key={e.url} className="text-sm">
          <a href={e.url} target="_blank" rel="noopener noreferrer" className="break-words text-emerald-700 hover:underline">
            {e.titulo}
          </a>
          {e.estado === 'sin_comprobar' && <span className="ml-1.5 text-xs text-gray-400">sin comprobar: ábrelo antes de fiarte</span>}
        </li>
      ))}
    </ul>
  )
}

/** Todo lo que se sabe de la API de un programa, con sus pruebas. */
export default function ApiDetalle({ a, onCambio }: { a: ApiGuardada; onCambio: (a: ApiGuardada) => void }) {
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState('')
  const d = a.datos

  const hacer = async (que: string, ruta: string, method: string, body?: unknown) => {
    setOcupado(que)
    setError('')
    try {
      onCambio((await pedir<{ api: ApiGuardada }>(`/api/apis/${a.id}${ruta}`, { method, body })).api)
      return true
    } catch (e) {
      setError(mensajeDe(e))
      return false
    } finally {
      setOcupado('')
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      {a.estado === 'en_marcha' && (
        <p className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-800">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> {d ? 'Comprobando si sigue vigente. Mientras, esto es lo que se sabía.' : 'Buscando la documentación oficial. Suele tardar entre 1 y 5 minutos.'}
        </p>
      )}
      {a.error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">No se ha podido investigar: {a.error}</p>}
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {d && (
        <>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-gray-900">{API_LABEL[d.api]}</p>
            {d.api === 'no_localizada' && <p className="rounded-xl bg-orange-50 px-3 py-2 text-sm text-orange-900">No se ha encontrado, que no es lo mismo que no exista: algunas solo se dan a clientes o partners. Pregunta al fabricante.</p>}
            {d.resumen && <p className="text-sm leading-relaxed text-gray-700">{d.resumen}</p>}
            {d.cambios && <p className="text-sm text-gray-500">Respecto a la vez anterior: {d.cambios}</p>}
          </div>

          <dl className="divide-y divide-gray-100 text-sm">
            <Dato t="Programa">
              {a.programa}
              {d.fabricante && `, de ${d.fabricante}`}
              {d.web && <Fuente url={d.web} />}
            </Dato>
            {d.version && <Dato t="Versión">{d.version}</Dato>}
            <Dato t="Documentación">{d.documentacion.length ? <Enlaces xs={d.documentacion} /> : 'No localizada'}</Dato>
            {CAMPOS_API.map(([k, nombre]) => {
              const c = d.campos[k]
              return c ? (
                <Dato key={k} t={nombre}>
                  {c.texto} <Fuente url={c.url} />
                </Dato>
              ) : null
            })}
            {d.conectores.length > 0 && (
              <Dato t="Conectores">
                <Puntos xs={d.conectores} />
              </Dato>
            )}
            {d.alternativas.length > 0 && (
              <Dato t="Alternativas">
                <Puntos xs={d.alternativas} />
              </Dato>
            )}
            {d.siguiente_paso && <Dato t="Siguiente paso">{d.siguiente_paso}</Dato>}
          </dl>

          {d.operaciones.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">Operaciones</h3>
              <ul className="space-y-2">
                {d.operaciones.map((o) => (
                  <Operacion key={o.operacion} o={o} ocupado={Boolean(ocupado)} onProbar={(probada, nota) => void hacer('probar', '', 'PATCH', { operacion: o.operacion, probada, nota })} />
                ))}
              </ul>
            </div>
          )}

          {d.fuentes.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-gray-500">Más fuentes consultadas ({d.fuentes.length})</summary>
              <div className="mt-2">
                <Enlaces xs={d.fuentes} />
              </div>
            </details>
          )}
        </>
      )}

      {a.correo && <Correo key={`${a.correo.asunto}${a.correo.enviado_at}`} c={a.correo} ocupado={Boolean(ocupado)} onGuardar={(c, enviado) => hacer('correo', '/correo', 'PATCH', { para: c.para, asunto: c.asunto, cuerpo: c.cuerpo, enviado })} />}

      {a.usos.length > 0 && (
        <p className="text-xs text-gray-500">
          Ha salido en:{' '}
          {a.usos.map((u, i) => (
            <span key={u.reunion_id}>
              {i > 0 && ', '}
              <a className="text-emerald-700 hover:underline" href={`/leads/auditorias/${u.reunion_id}`}>
                {u.nombre}
              </a>
            </span>
          ))}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {d && !a.correo && (
          <button className={boton} disabled={Boolean(ocupado)} onClick={() => void hacer('redactar', '/correo', 'POST')}>
            {ocupado === 'redactar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Preparar correo al fabricante
          </button>
        )}
        {a.estado !== 'en_marcha' && (
          <button className={boton} disabled={Boolean(ocupado)} onClick={() => void hacer('revisar', '', 'POST')}>
            <RefreshCw className="h-4 w-4" /> {d ? 'Volver a comprobar' : 'Reintentar'}
          </button>
        )}
        {a.investigada_at && (
          <span className={`text-xs ${vigente(a) ? 'text-gray-400' : 'text-amber-700'}`}>
            Investigada el {fecha(a.investigada_at)}
            {!vigente(a) && ': hace más de 3 meses, conviene comprobarla'}
          </span>
        )}
      </div>
    </div>
  )
}

const Dato = ({ t, children }: { t: string; children: React.ReactNode }) => (
  <div className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[10rem_1fr]">
    <dt className="text-gray-500">{t}</dt>
    <dd className="min-w-0 break-words text-gray-800">{children}</dd>
  </div>
)

const Puntos = ({ xs }: { xs: { texto: string; url: string | null }[] }) => (
  <ul className="space-y-1">
    {xs.map((x) => (
      <li key={x.texto}>
        {x.texto} <Fuente url={x.url} />
      </li>
    ))}
  </ul>
)

function Operacion({ o, ocupado, onProbar }: { o: OperacionApi; ocupado: boolean; onProbar: (probada: boolean, nota: string) => void }) {
  const [abierta, setAbierta] = useState(false)
  const [nota, setNota] = useState('')
  return (
    <li className="space-y-1.5 rounded-2xl bg-gray-50 p-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-medium text-gray-900">{o.operacion}</span>
        <EtiquetaViabilidad v={o.viabilidad} />
      </div>
      {o.explicacion && (
        <p className="text-gray-700">
          {o.explicacion} <Fuente url={o.url} />
        </p>
      )}
      {o.probada ? (
        <p className="text-xs text-gray-500">
          Lo probó {o.probada.por} el {fecha(o.probada.en)}
          {o.probada.nota && `: ${o.probada.nota}`}.{' '}
          <button className="underline" disabled={ocupado} onClick={() => onProbar(false, '')}>
            Quitar
          </button>
        </p>
      ) : abierta ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onProbar(true, nota)
            setAbierta(false)
          }}
        >
          <input autoFocus aria-label="Cómo se ha probado" placeholder="Cómo se ha probado (opcional)" value={nota} maxLength={500} onChange={(e) => setNota(e.target.value)} className="h-10 min-w-0 flex-1 basis-48 rounded-xl bg-white px-3 text-base ring-1 ring-black/10 sm:h-9 sm:text-sm" />
          <button disabled={ocupado} className="h-10 rounded-xl bg-emerald-600 px-3 text-white sm:h-9">
            Marcar como probado
          </button>
        </form>
      ) : (
        <button className="py-1 text-xs font-medium text-emerald-700" onClick={() => setAbierta(true)}>
          Ya lo hemos probado
        </button>
      )}
    </li>
  )
}

/** El CRM prepara el correo; lo revisa y lo envía una persona desde su correo. */
function Correo({ c, ocupado, onGuardar }: { c: CorreoFabricante; ocupado: boolean; onGuardar: (c: CorreoFabricante, enviado: boolean) => Promise<boolean> }) {
  const [x, setX] = useState(c)
  const [copiado, setCopiado] = useState(false)
  const cambiado = x.para !== c.para || x.asunto !== c.asunto || x.cuerpo !== c.cuerpo
  const campo = 'w-full rounded-xl bg-white px-3 py-2 text-base ring-1 ring-black/10 sm:text-sm'
  return (
    <section className="space-y-2 rounded-2xl bg-gray-50 p-3">
      <h3 className="text-sm font-semibold text-gray-900">Correo al fabricante</h3>
      {c.enviado_at ? (
        <p className="flex items-center gap-1.5 text-sm text-emerald-700">
          <Check className="h-4 w-4" /> Enviado el {fecha(c.enviado_at)}
          {c.enviado_por && ` por ${c.enviado_por}`}
        </p>
      ) : (
        <p className="text-xs text-gray-500">Es un borrador: revísalo y envíalo tú desde tu correo.</p>
      )}
      <input aria-label="Para" type="email" placeholder="Correo del fabricante" value={x.para} onChange={(e) => setX({ ...x, para: e.target.value })} className={campo} />
      <input aria-label="Asunto" value={x.asunto} maxLength={200} onChange={(e) => setX({ ...x, asunto: e.target.value })} className={campo} />
      <textarea aria-label="Texto del correo" rows={9} value={x.cuerpo} maxLength={5000} onChange={(e) => setX({ ...x, cuerpo: e.target.value })} className={campo} />
      <div className="flex flex-wrap gap-2">
        {cambiado && (
          <button className={boton} disabled={ocupado} onClick={() => void onGuardar(x, Boolean(c.enviado_at))}>
            Guardar cambios
          </button>
        )}
        <button
          className={boton}
          onClick={() =>
            void navigator.clipboard.writeText(`${x.asunto}\n\n${x.cuerpo}`).then(() => {
              setCopiado(true)
              window.setTimeout(() => setCopiado(false), 2000)
            })
          }
        >
          {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copiado ? 'Copiado' : 'Copiar'}
        </button>
        <a className={boton} href={`mailto:${encodeURIComponent(x.para)}?subject=${encodeURIComponent(x.asunto)}&body=${encodeURIComponent(x.cuerpo)}`}>
          <Mail className="h-4 w-4" /> Abrir en mi correo
        </a>
        <button className={boton} disabled={ocupado} onClick={() => void onGuardar(x, !c.enviado_at)}>
          {c.enviado_at ? 'No se ha enviado' : 'Ya lo he enviado'}
        </button>
      </div>
    </section>
  )
}
