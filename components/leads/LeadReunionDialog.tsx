import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, Loader2, Mic, Pause, Play, RotateCcw, Square, Trash2, Upload, Users } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { duracion, type Reunion } from '@/lib/leads/reunion'
import { useGrabadoraReunion, type TrozoAudio } from './useGrabadoraReunion'

/** El transcriptor acepta hasta ~25 MB por archivo. */
const MAX_AUDIO_BYTES = 24 * 1024 * 1024

type Envio = TrozoAudio & { nombre?: string; archivo: string }

function local(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...Array.from(buf.subarray(i, i + 0x8000)))
  return btoa(bin)
}

/**
 * Una reunión del lead, de ahora o pasada: notas y todas las grabaciones que hagan falta.
 * Cada grabación se guarda en cuanto se finaliza, aunque luego no se pulse «Guardar».
 */
export default function LeadReunionDialog({
  leadId,
  open,
  onOpenChange,
  onSaved,
  existente,
}: {
  leadId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
  /** Para abrir una ya guardada: corregirla o añadirle grabaciones */
  existente?: { id: string; reunion: Reunion } | null
}) {
  const [titulo, setTitulo] = useState('')
  const [fecha, setFecha] = useState(local())
  const [presencial, setPresencial] = useState(true)
  const [notas, setNotas] = useState('')
  const [reunion, setReunion] = useState<Reunion | null>(null)
  const [cola, setCola] = useState<Envio[]>([])
  const [fallo, setFallo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const id = useRef<string | null>(null)
  const tocado = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const vivo = useRef(true)
  const g = useGrabadoraReunion((t) => {
    const e = { ...t, archivo: t.blob.type.includes('mp4') ? 'reunion.mp4' : 'reunion.webm' }
    if (vivo.current) setCola((c) => [...c, e])
    // Si se ha salido de la ficha con la grabación en marcha, se guarda igual
    else void mandar(e).catch(() => undefined)
  })
  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const r = existente?.reunion ?? null
    id.current = existente?.id ?? null
    tocado.current = false
    setTitulo(r?.titulo ?? '')
    setFecha(local(r?.fecha))
    setPresencial(r?.presencial ?? true)
    setNotas(r?.notas ?? '')
    setReunion(r)
    setCola([])
    setFallo('')
    setAbierta(null)
    setError('')
    setAviso('')
    // Solo al abrir: lo que se está escribiendo no se pisa si la ficha se refresca
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, existente?.id])

  const enviar = async (body: Record<string, unknown>): Promise<Reunion | null> => {
    const res = await fetch(`/api/leads/${leadId}/reunion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, reunion: id.current }),
    })
    const d = (await res.json().catch(() => ({}))) as { error?: string; id?: string | null; reunion?: Reunion | null }
    if (!res.ok) throw new Error(d.error || 'No se pudo guardar. Comprueba la conexión y vuelve a intentarlo.')
    if (d.id) id.current = d.id
    return d.reunion ?? null
  }
  const campos = () => ({ titulo: titulo.trim() || undefined, fecha: fecha ? new Date(fecha).toISOString() : undefined, presencial })

  const mandar = async ({ blob, archivo, nombre, grabacion, inicio, n, segundos, ultimo }: Envio) =>
    enviar({
      ...(id.current ? {} : campos()),
      trozo: { grabacion, nombre, inicio, n, segundos, ultimo, audio: blob.size ? { base64: await toBase64(blob), mime: blob.type, name: archivo } : null },
    })

  // Los trozos van de uno en uno y en orden; si uno falla se para ahí y no se pierde nada
  const primero = cola[0]
  useEffect(() => {
    if (!primero || enviando || fallo) return
    setEnviando(true)
    void (async () => {
      try {
        const { grabacion, ultimo } = primero
        const r = await mandar(primero)
        if (r) {
          setReunion(r)
          onSaved()
        }
        if (ultimo && !r?.grabaciones.some((x) => x.id === grabacion)) setAviso('En esa grabación no se oye a nadie, así que no se ha guardado.')
        setCola((c) => c.slice(1))
      } catch (e) {
        setFallo(e instanceof Error ? e.message : 'No se ha podido transcribir')
      } finally {
        setEnviando(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primero, enviando, fallo])

  useEffect(() => {
    if (!cola.length) return
    const avisa = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisa)
    return () => window.removeEventListener('beforeunload', avisa)
  }, [cola.length])

  const elegirArchivo = (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_AUDIO_BYTES) return setError('El audio pasa de 24 MB. Recórtalo o expórtalo en mp3 a menor calidad.')
    setError('')
    setAviso('')
    setCola((c) => [...c, { grabacion: crypto.randomUUID(), inicio: new Date(fecha || Date.now()).toISOString(), n: 1, segundos: 0, ultimo: true, blob: file, archivo: file.name, nombre: file.name.replace(/\.[^.]+$/, '') }])
  }

  const quitar = async (x: Reunion['grabaciones'][number]) => {
    if (!window.confirm(`¿Quitar «${x.nombre}» y su transcripción? No se puede recuperar.`)) return
    setSaving(true)
    try {
      setReunion(await enviar({ quitar: x.id }))
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo quitar')
    } finally {
      setSaving(false)
    }
  }

  const descartar = () => {
    if (!window.confirm('¿Descartar el audio que no se ha podido transcribir?')) return
    setCola([])
    setFallo('')
  }
  const descargar = () => {
    if (!primero) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(primero.blob)
    a.download = primero.archivo
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  const guardar = async () => {
    if (!notas.trim() && !reunion?.grabaciones.length) return setError('Escribe lo que se habló o graba la reunión')
    setSaving(true)
    setError('')
    try {
      await enviar({ ...campos(), notas: notas.trim() })
      onSaved()
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setSaving(false)
    }
  }

  const grabando = g.estado !== 'parada'
  const ocupado = saving || grabando || cola.length > 0
  const cerrar = () => {
    if (ocupado) return
    if (tocado.current && !window.confirm('¿Cerrar sin guardar los cambios? Las grabaciones ya están guardadas.')) return
    onOpenChange(false)
  }
  const cambia = <T,>(set: (v: T) => void) => (v: T) => {
    tocado.current = true
    set(v)
  }
  const grabaciones = reunion?.grabaciones ?? []
  const campo = 'h-10 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-base outline-none focus:border-gray-400 sm:text-sm'

  return (
    <Dialog open={open} onOpenChange={(v) => !v && cerrar()}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="max-h-[92dvh] overflow-y-auto rounded-2xl sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-4 w-4" /> {existente ? 'Reunión' : 'Añadir una reunión'}
          </DialogTitle>
          <DialogDescription>De ahora o de otro día. Queda en el historial del lead.</DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4">
          <input value={titulo} onChange={(e) => cambia(setTitulo)(e.target.value)} maxLength={200} aria-label="Título" placeholder="Título (p. ej. Visita a la oficina)" className={campo} />
          <div className="grid gap-3 sm:grid-cols-2">
            <input type="datetime-local" aria-label="Cuándo fue" value={fecha} onChange={(e) => cambia(setFecha)(e.target.value)} className={campo} />
            <select aria-label="Tipo de reunión" value={presencial ? 'presencial' : 'otra'} onChange={(e) => cambia(setPresencial)(e.target.value === 'presencial')} className={campo}>
              <option value="presencial">Presencial</option>
              <option value="otra">Videollamada o teléfono</option>
            </select>
          </div>

          <section className="space-y-3 rounded-2xl bg-gray-50 p-3 sm:p-4" aria-label="Grabaciones">
            {grabando ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className={`flex items-center gap-2 text-sm font-medium tabular-nums ${g.estado === 'grabando' ? 'text-red-600' : 'text-amber-700'}`}>
                  <span className={`h-2.5 w-2.5 rounded-full ${g.estado === 'grabando' ? 'animate-pulse bg-red-500' : 'bg-amber-500'}`} />
                  {g.estado === 'grabando' ? 'Grabando' : 'En pausa'} · {mmss(g.segundos)}
                </span>
                <span className="flex gap-2">
                  {g.estado === 'grabando' ? (
                    <Button type="button" variant="outline" onClick={g.pausar} className="gap-1.5 rounded-xl">
                      <Pause className="h-4 w-4" /> Pausar
                    </Button>
                  ) : (
                    <Button type="button" variant="outline" onClick={g.reanudar} className="gap-1.5 rounded-xl">
                      <Play className="h-4 w-4" /> Reanudar
                    </Button>
                  )}
                  <Button type="button" onClick={g.finalizar} className="gap-1.5 rounded-xl">
                    <Square className="h-3.5 w-3.5" /> Finalizar
                  </Button>
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={Boolean(fallo)}
                  onClick={() => {
                    setAviso('')
                    void g.empezar()
                  }}
                  className="gap-1.5 rounded-xl"
                >
                  <Mic className="h-4 w-4" /> {grabaciones.length || cola.length ? 'Grabar otra' : 'Grabar'}
                </Button>
                <Button type="button" variant="outline" disabled={Boolean(fallo)} onClick={() => fileRef.current?.click()} className="gap-1.5 rounded-xl">
                  <Upload className="h-4 w-4" /> Subir audio
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
                  className="hidden"
                  onChange={(e) => {
                    elegirArchivo(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </div>
            )}

            {grabaciones.length > 0 && (
              <ul className="space-y-2">
                {grabaciones.map((x) => (
                  <li key={x.id} className="rounded-xl bg-white p-3 text-sm ring-1 ring-black/5">
                    <div className="flex items-center gap-1">
                      <button type="button" aria-expanded={abierta === x.id} onClick={() => setAbierta(abierta === x.id ? null : x.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${abierta === x.id ? 'rotate-180' : ''}`} />
                        <span className="min-w-0 truncate font-medium text-gray-900">{x.nombre}</span>
                        <span className="shrink-0 text-xs text-gray-500">
                          {hora(x.inicio)}
                          {x.segundos > 0 && ` · ${duracion(x.segundos)}`}
                        </span>
                      </button>
                      <button type="button" aria-label={`Quitar ${x.nombre}`} disabled={ocupado} onClick={() => void quitar(x)} className="-my-1 shrink-0 rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600 disabled:opacity-40">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className={`mt-1.5 whitespace-pre-wrap break-words text-gray-600 ${abierta === x.id ? 'max-h-72 overflow-y-auto' : 'line-clamp-2'}`}>{x.texto}</p>
                  </li>
                ))}
              </ul>
            )}

            {fallo ? (
              <div className="space-y-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                <p>{fallo}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl" onClick={() => setFallo('')}>
                    <RotateCcw className="h-3.5 w-3.5" /> Reintentar
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl" onClick={descargar}>
                    <Download className="h-3.5 w-3.5" /> Descargar el audio
                  </Button>
                  {!grabando && (
                    <Button type="button" size="sm" variant="ghost" className="rounded-xl" onClick={descartar}>
                      Descartar
                    </Button>
                  )}
                </div>
              </div>
            ) : cola.length > 0 ? (
              <p className="flex items-center gap-2 text-sm text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" /> Transcribiendo…
              </p>
            ) : (
              !grabando && !grabaciones.length && <p className="text-xs text-gray-500">Se transcribe y se resume solo. Puedes pausar y hacer varias grabaciones. Avisa al cliente de que se graba.</p>
            )}
            {(g.error || aviso) && <p className="text-sm text-amber-800">{g.error || aviso}</p>}
          </section>

          <textarea
            value={notas}
            onChange={(e) => cambia(setNotas)(e.target.value)}
            rows={5}
            maxLength={50000}
            aria-label="Notas"
            placeholder="Qué se habló, qué se acordó y próximos pasos"
            className="w-full rounded-xl border border-gray-200 p-3 text-base outline-none focus:border-gray-400 sm:text-sm"
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <DialogFooter className="gap-2">
          {!grabaciones.length && (
            <Button type="button" variant="outline" className="rounded-xl" onClick={cerrar} disabled={ocupado}>
              Cancelar
            </Button>
          )}
          <Button type="button" className="rounded-xl" onClick={() => void guardar()} disabled={ocupado}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
