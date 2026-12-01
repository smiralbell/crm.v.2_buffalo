'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, PlugZap, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SyncStatus } from '@/lib/marketing/sync-status'
import { cn } from '@/lib/utils'

const when = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}

const SOURCES = {
  instagram: { name: 'Instagram', short: 'Instagram', endpoint: '/api/marketing/instagram', envVar: 'META_INSTAGRAM_TOKEN' },
  warmbly: { name: 'Warmbly', short: 'Warmbly', endpoint: '/api/marketing/warmbly', envVar: 'WARMBLY_API_KEY' },
  zernio: { name: 'YouTube y TikTok', short: 'YouTube/TikTok', endpoint: '/api/marketing/zernio', envVar: 'ZERNIO_API_KEY' },
} as const
export type SyncSource = keyof typeof SOURCES

/** Estado de una fuente de redes (Instagram ← Meta, YouTube y TikTok ← Zernio) y botón para traer los datos al momento. */
export default function SyncConnect({
  source,
  onSynced,
  compact,
  onlyIfProblem,
}: {
  source: SyncSource
  onSynced?: () => void
  compact?: boolean
  /** No enseña nada si está conectada y la última sincronización fue bien */
  onlyIfProblem?: boolean
}) {
  const src = SOURCES[source]
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(src.endpoint)
    if (res.ok) setStatus(await res.json())
  }, [src.endpoint])
  useEffect(() => {
    void load()
  }, [load])

  const sync = async () => {
    setSyncing(true)
    setError(null)
    try {
      const res = await fetch(src.endpoint, { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (json.status) setStatus(json.status)
      if (!res.ok) setError(json.error || 'No se ha podido sincronizar')
      else onSynced?.()
    } finally {
      setSyncing(false)
    }
  }

  if (!status) return null

  const failed = !!error || status.ok === false
  const tone = !status.configured ? 'off' : failed ? 'bad' : status.last_run ? 'good' : 'off'
  const text = !status.configured
    ? `${src.name} sin conectar`
    : failed
      ? `${src.name} con error`
      : status.last_run
        ? `${src.name} conectado · ${when(status.last_run)}`
        : `${src.name} listo, sin sincronizar`

  // Versión de cabecera: un solo botón del mismo alto que el resto (estado en el punto y en el texto, detalle al pasar el ratón)
  if (onlyIfProblem && status.configured && !failed) return null

  if (compact) {
    const short = !status.configured
      ? `${src.name} sin conectar`
      : syncing
        ? 'Sincronizando…'
        : failed
          ? `${src.name} con error`
          : status.last_run
            ? `${src.short} · ${when(status.last_run)}`
            : `Sincronizar ${src.name}`
    return (
      <Button
        variant="outline"
        size="sm"
        className="h-9 gap-2 rounded-xl"
        onClick={() => void sync()}
        disabled={syncing || !status.configured}
        title={`${error || status.message || text}${status.configured ? ' · Pulsa para traer los datos ahora' : ''}`}
      >
        <span
          className={cn('h-2 w-2 rounded-full', tone === 'good' && 'bg-emerald-500', tone === 'bad' && 'bg-red-500', tone === 'off' && 'bg-gray-300')}
        />
        {short}
        <RefreshCw className={cn('h-3.5 w-3.5 text-gray-400', syncing && 'animate-spin')} />
      </Button>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
            tone === 'good' && 'bg-emerald-50 text-emerald-800',
            tone === 'bad' && 'bg-red-50 text-red-700',
            tone === 'off' && 'bg-gray-100 text-gray-600'
          )}
          title={status.message || undefined}
        >
          {tone === 'good' ? <CheckCircle2 className="h-3.5 w-3.5" /> : tone === 'bad' ? <AlertTriangle className="h-3.5 w-3.5" /> : <PlugZap className="h-3.5 w-3.5" />}
          {text}
        </span>
        {status.configured && (
          <Button variant="outline" size="sm" className="h-8 rounded-xl" onClick={() => void sync()} disabled={syncing}>
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', syncing && 'animate-spin')} />
            {syncing ? `Trayendo ${src.name}…` : `Sincronizar ${src.name}`}
          </Button>
        )}
      </div>
      {!compact && !status.configured && (
        <p className="text-xs text-gray-500">Falta poner {src.envVar} en el servidor. Con eso {src.name} se actualiza solo cada 3 horas.</p>
      )}
      {!compact && failed && <p className="text-xs text-red-600">{error || status.message}</p>}
      {!compact && !failed && status.message?.includes('avisos') && <p className="text-xs text-amber-700">{status.message}</p>}
    </div>
  )
}
