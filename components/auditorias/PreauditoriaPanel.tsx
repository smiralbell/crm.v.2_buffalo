import { useState } from 'react'
import { ExternalLink, Loader2, RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { AREAS_PREAUDITORIA, type Reunion } from '@/lib/auditoria/types'
import { cn } from '@/lib/utils'
import { fechaHora, mensajeDe, pedir } from './pedir'

const NOMBRE = Object.fromEntries(AREAS_PREAUDITORIA.map((a) => [a.clave, a.nombre]))

/** Lo que se ha averiguado antes de la reunión: resumen, detalle por áreas, fuentes y lo que falta. */
export default function PreauditoriaPanel({ r, onCambio }: { r: Reunion; onCambio: (r: Reunion) => void }) {
  const [error, setError] = useState('')
  const [linkedin, setLinkedin] = useState(r.linkedin_texto || '')
  const [guardando, setGuardando] = useState(false)
  const p = r.preauditoria
  const trabajando = r.preauditoria_estado === 'investigando' || (r.preauditoria_estado === 'pendiente' && Date.parse(r.inicio) > Date.now())

  const investigar = async () => {
    setError('')
    setGuardando(true)
    try {
      if (linkedin.trim() !== (r.linkedin_texto || '')) {
        await pedir(`/api/auditorias/${r.id}`, { method: 'PATCH', body: { linkedin_texto: linkedin.trim() || null } })
      }
      await pedir(`/api/auditorias/${r.id}/investigar`, { method: 'POST' })
      onCambio({ ...r, linkedin_texto: linkedin.trim() || null, preauditoria_estado: 'investigando', preauditoria_error: null })
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="min-w-0 space-y-5 lg:col-span-2">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-gray-900">{r.nombre}{r.empresa && r.empresa !== r.nombre ? ` · ${r.empresa}` : ''}</h2>
            <Button variant="outline" size="sm" className="rounded-xl" disabled={trabajando || guardando} onClick={() => void investigar()}>
              {trabajando || guardando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : p ? <RefreshCw className="mr-2 h-4 w-4" /> : <Search className="mr-2 h-4 w-4" />}
              {trabajando ? 'Investigando…' : p ? 'Volver a investigar' : 'Investigar ahora'}
            </Button>
          </div>
          {(error || r.preauditoria_error) && !trabajando && (
            <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {error || `La investigación ha fallado${p ? ' y se conserva la anterior' : ''}. Vuelve a intentarlo.`}
            </p>
          )}
          {p ? (
            <div className="space-y-3 text-[15px] leading-relaxed text-gray-800">
              {p.parrafos.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
              {!p.con_internet && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  No se pudo buscar en internet: esto sale de lo que hay en el CRM y en su web.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm leading-relaxed text-gray-500">
              {trabajando
                ? 'Se está mirando lo que hay en el CRM, su web e internet. Tarda uno o dos minutos y aparece aquí solo.'
                : 'Todavía no se ha investigado a este contacto. Se hace sola antes de la primera reunión, o cuando tú quieras.'}
            </p>
          )}
        </section>

        {p && p.areas.length > 0 && (
          <section className="grid gap-x-8 gap-y-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-6 md:grid-cols-2">
            {AREAS_PREAUDITORIA.map((a) => {
              const puntos = p.areas.find((x) => x.clave === a.clave)?.puntos
              if (!puntos?.length) return null
              return (
                <div key={a.clave} className="min-w-0">
                  <h3 className="mb-2 text-sm font-semibold text-gray-900">{NOMBRE[a.clave]}</h3>
                  <ul className="space-y-2">
                    {puntos.map((x, i) => (
                      <li key={i} className="flex gap-2 text-sm leading-relaxed text-gray-700">
                        <span
                          className={cn('mt-2 h-1.5 w-1.5 shrink-0 rounded-full', x.certeza === 'confirmado' ? 'bg-emerald-500' : 'bg-amber-400')}
                          title={x.certeza === 'confirmado' ? 'Confirmado por una fuente' : 'Deducido: hay que preguntarlo'}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {x.texto}
                          {x.certeza === 'deducido' && <span className="text-gray-400"> (deducido)</span>}
                          {x.url && (
                            <a href={x.url} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex align-middle text-gray-400 hover:text-gray-700" aria-label="Ver la fuente">
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </section>
        )}
      </div>

      <aside className="min-w-0 space-y-5">
        {p && p.por_preguntar.length > 0 && (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Por preguntar</h3>
            <ul className="space-y-2 text-sm leading-relaxed text-gray-700">
              {p.por_preguntar.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          </section>
        )}
        {p && (p.fuentes.length > 0 || p.web || p.linkedin) && (
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Fuentes</h3>
            <ul className="space-y-1.5 text-sm">
              {[
                ...(p.web ? [{ titulo: 'Su web', url: p.web }] : []),
                ...(p.linkedin ? [{ titulo: 'LinkedIn', url: p.linkedin }] : []),
                ...p.fuentes.filter((f) => f.url !== p.web && f.url !== p.linkedin),
              ].map((f) => (
                <li key={f.url} className="min-w-0">
                  <a href={f.url} target="_blank" rel="noopener noreferrer" className="block truncate text-gray-700 underline-offset-2 hover:underline">
                    {f.titulo}
                  </a>
                </li>
              ))}
            </ul>
            {r.preauditoria_at && <p className="mt-3 text-xs text-gray-400">Investigado el {fechaHora(r.preauditoria_at)}</p>}
          </section>
        )}
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
          <h3 className="text-sm font-semibold text-gray-900">Texto de LinkedIn</h3>
          <p className="mb-2 mt-1 text-xs leading-relaxed text-gray-500">
            LinkedIn no deja leer sus perfiles con programas. Si quieres que se tenga en cuenta, pega aquí el texto del perfil o de la empresa.
          </p>
          <Textarea value={linkedin} onChange={(e) => setLinkedin(e.target.value)} rows={4} placeholder="Pega el texto…" className="rounded-xl" />
          {linkedin.trim() !== (r.linkedin_texto || '') && (
            <Button size="sm" className="mt-2 rounded-xl" disabled={trabajando || guardando} onClick={() => void investigar()}>
              Guardar y volver a investigar
            </Button>
          )}
        </section>
      </aside>
    </div>
  )
}
