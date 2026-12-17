import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronDown, Copy, ExternalLink, Flame, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { call } from '@/components/marketing/shared'
import type { WarmblyWebhookInfo } from '@/pages/api/marketing/warmbly-webhook'
import type { WebhookResultado } from '@/lib/marketing/warmbly-webhook'

const RESULT: Record<WebhookResultado, { label: string; dot: string; pill: string }> = {
  ok: { label: 'Lead guardado', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-800' },
  duplicado: { label: 'Repetido', dot: 'bg-gray-400', pill: 'bg-gray-100 text-gray-600' },
  ignorado: { label: 'Ignorado', dot: 'bg-gray-400', pill: 'bg-gray-100 text-gray-600' },
  firma_mala: { label: 'Firma mala', dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-800' },
  error: { label: 'Error', dot: 'bg-red-500', pill: 'bg-red-50 text-red-700' },
}

const INTENT: Record<string, string> = {
  positive: 'positiva',
  negative: 'negativa',
  neutral: 'neutra',
  not_now: 'ahora no',
  out_of_office: 'fuera de oficina',
  unsubscribe: 'baja',
}

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (m < 1) return 'ahora'
  if (m < 60) return `hace ${m} min`
  if (m < 1440) return `hace ${Math.round(m / 60)} h`
  return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })
}

/** Marketing → Email outreach: el webhook por el que Warmbly manda las respuestas positivas como leads. */
export default function WarmblyWebhookCard() {
  const [info, setInfo] = useState<WarmblyWebhookInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [help, setHelp] = useState(false)
  const [all, setAll] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    return call<WarmblyWebhookInfo>('/api/marketing/warmbly-webhook')
      .then(setInfo)
      .catch((e) => setError(e instanceof Error ? e.message : 'No se pudo cargar'))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const copy = async () => {
    if (!info) return
    try {
      await navigator.clipboard.writeText(info.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('No se pudo copiar: selecciona la dirección y cópiala a mano.')
    }
  }

  const calls = info?.calls ?? []
  const shown = all ? calls : calls.slice(0, 5)

  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-5" aria-labelledby="warmbly-webhook-title">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-orange-50 text-orange-500 ring-1 ring-orange-100">
          <Flame className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 id="warmbly-webhook-title" className="text-sm font-semibold text-gray-900">
              Respuestas positivas (webhook)
            </h3>
            {info && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
                  info.secret_configured ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-600'
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', info.secret_configured ? 'bg-emerald-500' : 'bg-gray-400')} />
                {info.secret_configured ? (
                  'Secreto configurado'
                ) : (
                  <span title="Falta la variable WARMBLY_SIGNING_SECRET en el servidor">
                    <span className="sm:hidden">Falta el secreto</span>
                    <span className="hidden sm:inline">Falta WARMBLY_SIGNING_SECRET</span>
                  </span>
                )}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-gray-500">Cada respuesta positiva de Warmbly entra como lead caliente y os llega un correo.</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-8 rounded-xl p-0 text-gray-500"
          onClick={() => void load()}
          disabled={loading}
          title="Actualizar"
          aria-label="Actualizar llamadas"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
        </Button>
      </div>

      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!info && !error && <div className="mt-3 h-20 animate-pulse rounded-2xl bg-gray-100" />}

      {info && (
        <>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-xl bg-[#f4f5f7] px-3 py-2 font-mono text-xs text-gray-700" title={info.url}>
              {info.url}
            </code>
            <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 rounded-xl" onClick={copy}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Copiada' : 'Copiar'}</span>
            </Button>
          </div>

          <button
            type="button"
            onClick={() => setHelp((v) => !v)}
            className="mt-3 inline-flex items-center gap-1 rounded-full px-1 text-xs font-medium text-gray-600 hover:text-gray-900"
            aria-expanded={help}
          >
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', help && 'rotate-180')} />
            Cómo configurarlo en Warmbly
          </button>
          {help && (
            <ol className="mt-2 list-decimal space-y-1.5 rounded-2xl bg-[#f4f5f7] py-3 pl-8 pr-4 text-xs leading-relaxed text-gray-600">
              <li>
                En Warmbly, abre <b>Integraciones → Webhooks</b> y crea uno nuevo con la dirección de arriba.
              </li>
              <li>
                Suscríbelo al evento <code className="rounded bg-white px-1">{info.event}</code> (o úsalo como destino de vuestra automatización de respuestas
                positivas).
              </li>
              <li>
                Copia el <b>secreto de firma</b> que te da Warmbly y ponlo en el servidor (EasyPanel → Environment) como{' '}
                <code className="rounded bg-white px-1">WARMBLY_SIGNING_SECRET</code>. Pulsa <b>Deploy</b>.
              </li>
              <li>Manda un evento de prueba desde Warmbly: debe salir aquí abajo como «Lead guardado» o «Ignorado».</li>
              <li>Si sale «Firma mala», el secreto del servidor no es el de Warmbly: vuelve a copiarlo.</li>
            </ol>
          )}

          <div className="mt-4">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">Últimas llamadas</p>
            {info.calls_error && <p className="text-sm text-amber-700">{info.calls_error}</p>}
            {!info.calls_error && calls.length === 0 && (
              <p className="rounded-2xl border border-dashed border-gray-200 px-3 py-3 text-sm text-gray-400">
                Todavía no ha llegado ninguna llamada de Warmbly.
              </p>
            )}
            {shown.length > 0 && (
              <ul className="divide-y divide-gray-100">
                {shown.map((c) => {
                  const r = RESULT[c.resultado] ?? RESULT.error
                  return (
                    <li key={c.id} className="flex items-center gap-2 py-2 text-sm" title={c.detalle || undefined}>
                      <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium', r.pill)}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', r.dot)} />
                        {r.label}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-gray-700">
                        {c.contact_email || <span className="text-gray-400">{c.detalle || 'sin email'}</span>}
                      </span>
                      <span className="hidden shrink-0 text-xs text-gray-400 sm:inline">{c.intent ? INTENT[c.intent] ?? c.intent : ''}</span>
                      <span className="shrink-0 text-xs tabular-nums text-gray-400">{ago(c.received_at)}</span>
                      {c.lead_id ? (
                        <Link
                          href={`/leads/${c.lead_id}`}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                        >
                          Lead <ExternalLink className="h-3 w-3" />
                        </Link>
                      ) : (
                        <span className="w-[52px] shrink-0" />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {calls.length > 5 && (
              <button type="button" className="mt-1 text-xs font-medium text-gray-500 hover:text-gray-900" onClick={() => setAll((v) => !v)}>
                {all ? 'Ver menos' : `Ver las ${calls.length}`}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
