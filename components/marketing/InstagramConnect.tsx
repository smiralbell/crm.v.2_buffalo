'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, PlugZap, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { InstagramStatus } from '@/lib/marketing/instagram'
import { cn } from '@/lib/utils'

const when = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}

/** Estado de Instagram ← API oficial de Meta y botón para traer los datos al momento. */
export default function InstagramConnect({ onSynced, compact }: { onSynced?: () => void; compact?: boolean }) {
  const [status, setStatus] = useState<InstagramStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/marketing/instagram')
    if (res.ok) setStatus(await res.json())
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const sync = async () => {
    setSyncing(true)
    setError(null)
    try {
      const res = await fetch('/api/marketing/instagram', { method: 'POST' })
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
    ? 'Instagram sin conectar'
    : failed
      ? 'Instagram con error'
      : status.last_run
        ? `Instagram conectado · ${when(status.last_run)}`
        : 'Instagram listo, sin sincronizar'

  // Versión de cabecera: un solo botón del mismo alto que el resto (estado en el punto y en el texto, detalle al pasar el ratón)
  if (compact) {
    const short = !status.configured
      ? 'Instagram sin conectar'
      : syncing
        ? 'Sincronizando…'
        : failed
          ? 'Instagram con error'
          : status.last_run
            ? `Instagram · ${when(status.last_run)}`
            : 'Sincronizar Instagram'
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
            {syncing ? 'Trayendo de Instagram…' : 'Sincronizar Instagram'}
          </Button>
        )}
      </div>
      {!compact && !status.configured && (
        <p className="text-xs text-gray-500">Falta poner META_INSTAGRAM_TOKEN en el servidor. Con eso Instagram se actualiza solo cada 3 horas.</p>
      )}
      {!compact && failed && <p className="text-xs text-red-600">{error || status.message}</p>}
      {!compact && !failed && status.message?.includes('avisos') && <p className="text-xs text-amber-700">{status.message}</p>}
    </div>
  )
}
