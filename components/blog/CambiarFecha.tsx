import { useState } from 'react'
import { CalendarClock, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Post } from '@/lib/blog/types'
import { api, Field, inputCls, Modal, Notice } from './shared'

/** Día (AAAA-MM-DD) y hora (HH:MM) en Madrid de un instante. */
const madrid = (d: Date) => ({
  date: d.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }),
  time: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }),
})

/**
 * Botón + ventana para elegir qué día y a qué hora sale un artículo.
 * Si todavía no está aprobado y ya tiene texto, se puede aprobar a la vez.
 */
export default function CambiarFecha({
  post,
  hasText,
  disabled,
  onDone,
}: {
  post: Pick<Post, 'id' | 'status' | 'scheduledAt'>
  hasText: boolean
  disabled?: boolean
  onDone: (r: { post: Post; message: string }) => void
}) {
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const canApprove = hasText && post.status !== 'aprobado'

  const show = () => {
    // Su fecha actual si aún no ha pasado; si no, mañana a las 10:00
    const current = post.scheduledAt && new Date(post.scheduledAt) > new Date() ? madrid(new Date(post.scheduledAt)) : null
    setDate(current?.date || madrid(new Date(Date.now() + 24 * 3600 * 1000)).date)
    setTime(current?.time || '10:00')
    setErr('')
    setOpen(true)
  }

  const save = async (approve: boolean) => {
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ post: Post; message: string }>(`post/${post.id}/reschedule`, { body: { date, time, approve } })
      setOpen(false)
      onDone(r)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo cambiar la fecha')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5 rounded-xl" disabled={disabled} onClick={show}>
        <CalendarClock className="h-4 w-4" /> Cambiar fecha
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="¿Cuándo se publica?">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Día"><input type="date" className={inputCls} value={date} min={madrid(new Date()).date} onChange={(e) => setDate(e.target.value)} /></Field>
            <Field label="Hora (España)"><input type="time" className={inputCls} value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          </div>
          <p className="text-xs text-gray-500">
            {post.status === 'aprobado'
              ? 'Ya está aprobado: saldrá solo ese día, a esa hora (puede tardar unos 10 minutos).'
              : canApprove
                ? 'Para que salga solo tiene que estar aprobado. Puedes aprobarlo ahora o solo cambiar la fecha.'
                : 'Todavía no tiene texto: de momento solo se cambia la fecha.'}
          </p>
          {err && <Notice tone="error">{err}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            {canApprove && (
              <Button size="sm" variant="outline" className="rounded-xl" disabled={busy || !date || !time} onClick={() => save(false)}>Solo cambiar la fecha</Button>
            )}
            <Button size="sm" className="gap-1.5 rounded-xl" disabled={busy || !date || !time} onClick={() => save(canApprove)}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {canApprove ? 'Aprobar y programar' : 'Guardar fecha'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
