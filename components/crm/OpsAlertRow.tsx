'use client'

import { Bell, Mail, Send } from 'lucide-react'
import type { OpsAlertMessage } from '@/lib/ops-alerts-store'

function stripCrmPrefix(subject: string) {
  return subject.replace(/^\[CRM\]\s*/i, '').trim() || 'Aviso CRM'
}

function preview(text: string, n = 180) {
  const t = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > n ? `${t.slice(0, n)}…` : t
}

function formatWhen(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const diff = Date.now() - d.getTime()
  const min = Math.round(diff / 60000)
  if (min < 1) return 'Ahora'
  if (min < 60) return `Hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `Hace ${h} h`
  return d.toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function OpsAlertRow({ item }: { item: OpsAlertMessage }) {
  const channels = item.channels.filter((c) => c !== 'none')
  return (
    <li className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/40 px-3.5 py-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-100 bg-white text-amber-700">
        <Bell className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-foreground leading-snug">
            {stripCrmPrefix(item.subject)}
          </p>
          <span className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">
            {formatWhen(item.created_at)}
          </span>
        </div>
        {item.body && (
          <p className="text-xs text-foreground/80 mt-0.5 leading-snug whitespace-pre-wrap">
            {preview(item.body)}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {channels.includes('email') && (
            <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-medium text-gray-600">
              <Mail className="h-3 w-3" /> Mail
            </span>
          )}
          {channels.includes('telegram') && (
            <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-medium text-gray-600">
              <Send className="h-3 w-3" /> Telegram
            </span>
          )}
        </div>
      </div>
    </li>
  )
}
