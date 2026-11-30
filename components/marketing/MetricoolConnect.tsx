'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, PlugZap, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MetricoolStatus } from '@/lib/marketing/metricool'
import { cn } from '@/lib/utils'

const when = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}

/** Estado de la conexión Instagram ← Metricool y botón para traer los datos al momento. */
export default function MetricoolConnect({ onSynced, compact }: { onSynced?: () => void; compact?: boolean }) {
  const [status, setStatus] = useState<MetricoolStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/marketing/metricool')
    if (res.ok) setStatus(await res.json())
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const sync = async () => {
    setSyncing(true)
    setError(null)
    try {
      const res = await fetch('/api/marketing/metricool', { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (json.status) setStatus(json.status)
      if (!res.ok) setError(json.error || 'No se ha podido sincronizar')
      else onSynced?.()
    } finally {
      setSyncing(false)
    }
  }

  if (!status) return null

  const tone = !status.configured ? 'off' : status.ok === false || error ? 'bad' : status.last_run ? 'good' : 'off'
  const text = !status.configured
    ? 'Metricool sin configurar'
    : error || status.ok === false
      ? 'Metricool con error'
      : status.last_run
        ? `Metricool conectado · ${when(status.last_run)}`
        : 'Metricool listo, sin sincronizar'

  return (
    <div className={cn('space-y-2', compact && 'space-y-0')}>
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
            {syncing ? 'Trayendo de Metricool…' : 'Sincronizar Instagram'}
          </Button>
        )}
      </div>
      {!compact && !status.configured && (
        <p className="text-xs text-gray-500">
          Faltan en el servidor: {status.missing.join(', ')}. Con eso Instagram se actualiza solo cada 3 horas.
        </p>
      )}
      {!compact && (error || status.ok === false) && <p className="text-xs text-red-600">{error || status.message}</p>}
      {!compact && status.ok && status.message?.includes('avisos') && <p className="text-xs text-amber-700">{status.message}</p>}
    </div>
  )
}
