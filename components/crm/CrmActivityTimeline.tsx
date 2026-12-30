'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  History,
  Loader2,
  Phone,
  StickyNote,
  FileText,
  FolderKanban,
  Calendar,
  Plus,
  Trash2,
  Sparkles,
  Bell,
  Check,
  Mail,
  Mic,
  ExternalLink,
  Video,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import TutorialButton from '@/components/marketing/TutorialButton'
import LeadReunionDialog from '@/components/leads/LeadReunionDialog'
import { esReunionPropia, leerReunion, type Reunion } from '@/lib/leads/reunion'
import EnlazarFireflies from './EnlazarFireflies'

type TimelineItem = {
  id: string
  kind: string
  title: string
  detail?: string | null
  at: string
  source?: 'stored' | 'derived'
  canDelete?: boolean
  canResolve?: boolean
  rawId?: string
  dueAt?: string | null
  resolvedAt?: string | null
  meta?: Record<string, unknown> | null
}

/** Quita el formato markdown que trae el resumen de Fireflies. */
function plain(text: string): string {
  return text.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim()
}

/**
 * Una reunión (Fireflies o presencial) partida en lo que se enseña:
 * los puntos clave, el resumen completo y la transcripción (enlace o texto).
 */
function meetingParts(item: TimelineItem): {
  title: string
  highlights: string[]
  summary: string
  transcriptUrl: string | null
  transcriptText: string | null
} {
  const body = item.detail || ''
  const cut = body.search(/\n*Transcripci[oó]n:\s*/i)
  const summary = plain(cut >= 0 ? body.slice(0, cut) : body)
  const rest = cut >= 0 ? body.slice(cut).replace(/^\n*Transcripci[oó]n:\s*/i, '').trim() : ''
  const metaUrl = typeof item.meta?.transcript_url === 'string' ? (item.meta.transcript_url as string) : null
  const restIsUrl = /^https?:\/\/\S+$/.test(rest)
  const highlights = summary
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+/.test(l))
    .map((l) => l.replace(/^[-•*]\s+/, ''))
    .slice(0, 3)
  return {
    title: item.title.replace(/^Reuni[oó]n Fireflies:\s*/i, '').trim() || item.title,
    highlights: highlights.length ? highlights : summary ? [summary.split('\n')[0]] : [],
    summary,
    transcriptUrl: metaUrl || (restIsUrl ? rest : null),
    transcriptText: rest && !restIsUrl ? rest : null,
  }
}

type Props = {
  contactId?: number | null
  leadId?: number | null
  /** Eventos derivados (origen, reuniones…) ya calculados en servidor */
  derived?: TimelineItem[]
  title?: string
  subtitle?: string
  className?: string
  compact?: boolean
  /** Cambia para volver a cargar (p. ej. tras crear algo en la ficha) */
  refreshKey?: number
  /** Avisa de que el historial ha cambiado, para refrescar el resto de la ficha */
  onChanged?: () => void
}

function formatWhen(iso: string) {
  try {
    return new Date(iso).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function kindIcon(kind: string) {
  switch (kind) {
    case 'email':
      return Mail
    case 'alert':
      return Bell
    case 'call':
      return Phone
    case 'note':
      return StickyNote
    case 'document':
      return FileText
    case 'onboarding':
    case 'project':
      return FolderKanban
    case 'meeting':
    case 'meeting_booked':
    case 'meeting_done':
      return Calendar
    case 'origin':
    case 'channel':
      return Sparkles
    default:
      return History
  }
}

function toIsoFromLocalInput(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

export default function CrmActivityTimeline({
  contactId,
  leadId,
  derived = [],
  title = 'Historial',
  subtitle = 'Entrada, reuniones, correos, documentos y notas manuales',
  className,
  compact,
  refreshKey,
  onChanged,
}: Props) {
  const [stored, setStored] = useState<TimelineItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [kind, setKind] = useState<'note' | 'call' | 'meeting' | 'alert'>('note')
  const [body, setBody] = useState('')
  const [dueAtLocal, setDueAtLocal] = useState('')
  const [cuandoFue, setCuandoFue] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [reunion, setReunion] = useState<{ id: string; reunion: Reunion } | null>(null)
  const [reunionOpen, setReunionOpen] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const load = useCallback(async () => {
    if (!contactId && !leadId) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const q = new URLSearchParams()
      if (contactId) q.set('contact_id', String(contactId))
      else if (leadId) q.set('lead_id', String(leadId))
      const res = await fetch(`/api/crm/activities?${q}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Error cargando historial')
      const items: TimelineItem[] = (data.items || []).map(
        (it: {
          id: string
          kind: string
          title: string
          body?: string | null
          created_at: string
          due_at?: string | null
          resolved_at?: string | null
          meta?: Record<string, unknown> | null
        }) => ({
          id: `stored-${it.id}`,
          kind: it.kind,
          title: it.title,
          detail: it.body,
          // La fecha en que pasó, si se apuntó después
          at: it.due_at || (typeof it.meta?.fecha === 'string' ? it.meta.fecha : null) || it.created_at,
          source: 'stored' as const,
          canDelete: true,
          canResolve: it.kind === 'alert' && !it.resolved_at,
          rawId: it.id,
          dueAt: it.due_at ?? null,
          resolvedAt: it.resolved_at ?? null,
          meta: it.meta ?? null,
        })
      )
      setStored(items)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    } finally {
      setLoading(false)
    }
  }, [contactId, leadId])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const merged = useMemo(() => {
    const map = new Map<string, TimelineItem>()
    const derivedById = new Map(derived.map((d) => [d.id, d]))
    const covered = new Set<string>()
    for (const s of stored) {
      const rec = s.meta?.meeting_recording_id
      if (typeof rec === 'string' && derivedById.has(`ff-${rec}`)) covered.add(`ff-${rec}`)
    }
    for (const d of derived) if (!covered.has(d.id)) map.set(d.id, { ...d, source: d.source || 'derived' })
    for (const s of stored) {
      const rec = s.meta?.meeting_recording_id
      const twin = typeof rec === 'string' ? derivedById.get(`ff-${rec}`) : undefined
      // Con la hora real de la reunión, no la de cuando llegó el resumen
      map.set(s.id, twin ? { ...s, at: twin.at } : s)
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()
    )
  }, [derived, stored])

  const cambiado = async () => {
    await load()
    onChanged?.()
  }

  const submit = async () => {
    const text = body.trim()
    if (!text || saving) return
    setSaving(true)
    setError('')
    try {
      const titleText =
        kind === 'alert'
          ? text.length > 80
            ? `Alerta · ${text.slice(0, 77)}…`
            : `Alerta · ${text}`
          : kind === 'call'
            ? text.length > 80
              ? `Llamada · ${text.slice(0, 77)}…`
              : `Llamada · ${text}`
            : text.length > 80
              ? `Nota · ${text.slice(0, 77)}…`
              : `Nota · ${text}`
      const res = await fetch('/api/crm/activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contact_id: contactId || undefined,
          lead_id: leadId || undefined,
          kind,
          title: titleText,
          body: text,
          due_at: kind === 'alert' ? toIsoFromLocalInput(dueAtLocal) : undefined,
          meta: kind !== 'alert' && cuandoFue ? { fecha: toIsoFromLocalInput(cuandoFue) } : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar')
      setBody('')
      setDueAtLocal('')
      setCuandoFue('')
      setShowForm(false)
      await cambiado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (item: TimelineItem) => {
    const rawId = item.rawId || item.id.replace(/^stored-/, '')
    if (!rawId || !item.canDelete) return
    if (!window.confirm('¿Borrar esta entrada del historial?')) return
    const res = await fetch(`/api/crm/activities?id=${encodeURIComponent(rawId)}`, {
      method: 'DELETE',
    })
    if (res.ok) await cambiado()
    else setError('No se pudo borrar. Vuelve a intentarlo.')
  }

  const resolve = async (item: TimelineItem) => {
    const rawId = item.rawId || item.id.replace(/^stored-/, '')
    if (!rawId || !item.canResolve) return
    setResolvingId(rawId)
    try {
      const res = await fetch('/api/crm/activities?action=resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rawId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo resolver')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al resolver')
    } finally {
      setResolvingId(null)
    }
  }

  return (
    <div
      className={cn(
        'rounded-2xl border border-gray-200 bg-white shadow-sm',
        compact ? 'p-3' : 'p-4',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <History className="h-4 w-4" />
            {title}
          </h3>
          {!compact && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
        {!compact && leadId && <TutorialHistorial />}
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-gray-200 px-3 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <Plus className="h-3.5 w-3.5" />
          Añadir
        </button>
        </div>
      </div>

      {showForm && (
        <div className="mb-4 rounded-xl border border-gray-100 bg-gray-50/80 p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['note', 'Nota'],
                ['call', 'Llamada'],
                ['meeting', 'Reunión'],
                ['alert', 'Alerta'],
              ] as const
            ).filter(([k]) => k !== 'meeting' || leadId).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-medium',
                  kind === k
                    ? 'bg-zinc-900 text-white'
                    : 'bg-white border border-gray-200 text-gray-600'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {kind === 'meeting' && leadId ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => {
                  setReunion(null)
                  setReunionOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white"
              >
                <Mic className="h-3.5 w-3.5" /> Escribirla, grabarla o subir el audio
              </button>
              <EnlazarFireflies
                leadId={leadId}
                onEnlazada={() => {
                  setShowForm(false)
                  void cambiado()
                }}
              />
            </div>
          ) : (
          <>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder={
              kind === 'alert'
                ? 'Pendiente de llamar, follow-up, esperar respuesta…'
                : kind === 'call'
                  ? 'Hoy he tenido una llamada y me ha dicho…'
                  : 'Cualquier cosa que quieras dejar registrada…'
            }
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-zinc-200"
          />
          {kind !== 'alert' && (
            <label className="block text-[11px] font-medium text-gray-500">
              Cuándo fue (vacío: ahora)
              <input
                type="datetime-local"
                value={cuandoFue}
                onChange={(e) => setCuandoFue(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-base sm:w-64 sm:text-sm"
              />
            </label>
          )}
          {kind === 'alert' && (
            <div>
              <label className="block text-[11px] font-medium text-gray-500 mb-1">
                Avisar a partir de (opcional)
              </label>
              <input
                type="datetime-local"
                value={dueAtLocal}
                onChange={(e) => setDueAtLocal(e.target.value)}
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-200"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                Si lo dejas vacío, la alerta aparece ya en el dashboard hasta marcarla como hecha.
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-full px-3 py-1.5 text-xs text-gray-500 hover:bg-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || !body.trim()}
              onClick={() => void submit()}
              className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {kind === 'alert' ? 'Crear alerta' : 'Guardar en historial'}
            </button>
          </div>
          </>
          )}
        </div>
      )}

      {error && (
        <p className="mb-2 text-xs text-red-600 rounded-lg bg-red-50 px-3 py-2">{error}</p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-400 py-6 justify-center">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando historial…
        </div>
      ) : merged.length === 0 ? (
        <p className="text-sm text-gray-400 py-6 text-center">
          Aún no hay eventos. Añade una nota, llamada o alerta.
        </p>
      ) : (
        <ol className="max-h-[480px] overflow-y-auto pl-2 pr-1">
          {merged.map((item) => {
            const Icon = kindIcon(item.kind)
            const isOpenAlert = item.kind === 'alert' && item.canResolve
            const isResolvedAlert = item.kind === 'alert' && item.resolvedAt
            return (
              <li key={item.id} className="group relative border-l border-gray-200 pb-4 pl-5 last:pb-0">
                <span
                  className={cn(
                    'absolute -left-1.5 top-1 flex h-3 w-3 items-center justify-center rounded-full bg-white ring-2',
                    isOpenAlert ? 'ring-amber-400' : 'ring-gray-200'
                  )}
                >
                  <Icon
                    className={cn(
                      'h-2.5 w-2.5',
                      isOpenAlert ? 'text-amber-600' : 'text-gray-500'
                    )}
                  />
                </span>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.kind === 'meeting' && item.source === 'stored' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700">
                          <Video className="h-3 w-3" /> {item.meta?.presencial ? 'Presencial' : 'Reunión'}
                        </span>
                      )}
                      <p className="text-sm font-medium text-gray-900 leading-snug">
                        {item.kind === 'meeting' && item.source === 'stored' ? meetingParts(item).title : item.title}
                      </p>
                      {isOpenAlert && (
                        <span className="rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                          Alerta
                        </span>
                      )}
                      {isResolvedAlert && (
                        <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                          Hecha
                        </span>
                      )}
                    </div>
                    {item.kind === 'meeting' && item.source === 'stored' && item.detail ? (
                      (() => {
                        const m = meetingParts(item)
                        const open = expanded.has(item.id)
                        const showT = expanded.has(`${item.id}:t`)
                        return (
                          <div className="mt-1.5 rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                            {m.highlights.length > 0 && !open && (
                              <ul className="space-y-0.5">
                                {m.highlights.map((h) => (
                                  <li key={h} className="line-clamp-1 text-xs text-gray-600">
                                    {h}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {open && (
                              <p className="whitespace-pre-wrap text-xs leading-relaxed text-gray-700">{m.summary}</p>
                            )}
                            {showT && m.transcriptText && (
                              <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-gray-100 pt-2 text-xs leading-relaxed text-gray-600">
                                {m.transcriptText}
                              </p>
                            )}
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleExpanded(item.id)}
                                className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                              >
                                {open ? 'Ocultar resumen' : 'Ver resumen'}
                              </button>
                              {leadId && item.rawId && esReunionPropia(item.kind, item.meta) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReunion({ id: item.rawId!, reunion: leerReunion({ title: item.title, body: item.detail, meta: item.meta, created_at: item.at }) })
                                    setReunionOpen(true)
                                  }}
                                  className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                                >
                                  Editar o grabar más
                                </button>
                              )}
                              {m.transcriptUrl && (
                                <a
                                  href={m.transcriptUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                                >
                                  Transcripción <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                              {m.transcriptText && (
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(`${item.id}:t`)}
                                  className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                                >
                                  {showT ? 'Ocultar transcripción' : 'Ver transcripción'}
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })()
                    ) : item.detail && (
                      <p
                        className={cn(
                          'text-xs text-gray-600 mt-0.5 leading-snug whitespace-pre-wrap',
                          item.kind === 'email' && !expanded.has(item.id) && 'line-clamp-3'
                        )}
                      >
                        {item.detail}
                      </p>
                    )}
                    {item.kind === 'email' && item.detail && item.detail.length > 180 && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(item.id)}
                        className="mt-0.5 text-[11px] font-medium text-gray-500 hover:text-gray-800"
                      >
                        {expanded.has(item.id) ? 'Ocultar correo' : 'Ver correo completo'}
                      </button>
                    )}
                    <p className="text-[11px] text-gray-400 mt-1">{formatWhen(item.at)}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.canResolve && (
                      <button
                        type="button"
                        onClick={() => void resolve(item)}
                        disabled={resolvingId === item.rawId}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        title="Marcar como hecha"
                      >
                        {resolvingId === item.rawId ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        Hecho
                      </button>
                    )}
                    {item.canDelete && (
                      <button
                        type="button"
                        onClick={() => void remove(item)}
                        className="sm:opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                        title="Borrar"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {leadId && (
        <LeadReunionDialog
          leadId={leadId}
          open={reunionOpen}
          existente={reunion}
          onOpenChange={(v) => {
            setReunionOpen(v)
            if (!v) setShowForm(false)
          }}
          onSaved={() => void cambiado()}
        />
      )}
    </div>
  )
}

function TutorialHistorial() {
  return (
    <TutorialButton
      title="El historial del lead"
      intro="Todo lo que ha pasado con esta persona, de lo más nuevo a lo más antiguo."
      steps={[
        { title: 'Qué entra solo', body: <p>La entrada al CRM, los correos de Gmail, las reuniones de Fireflies, las auditorías y los documentos.</p> },
        { title: 'Añadir', body: <p>Una nota, una llamada, una reunión o una alerta. Si ya ha pasado, pon «Cuándo fue» y se coloca en su sitio.</p> },
        { title: 'Una reunión que no se apuntó', body: <p>«Añadir» → «Reunión». Escribe lo que se habló, grábala o sube el audio. Si se grabó con Fireflies y no tiene lead, sale en la lista: pulsa «Enlazar».</p> },
        { title: 'Grabar', body: <p>Puedes pausar y reanudar. Al finalizar, la transcripción se guarda sola y puedes grabar otra parte de la misma reunión. No hay límite de duración. En el móvil, deja la pantalla encendida.</p> },
        { title: 'Volver a una reunión', body: <p>«Editar o grabar más» abre la reunión guardada con todas sus grabaciones. El resumen se rehace con lo nuevo.</p> },
      ]}
    />
  )
}
