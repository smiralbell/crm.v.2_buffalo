import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  Inbox,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import TutorialButton from '@/components/marketing/TutorialButton'
import { cn } from '@/lib/utils'
import { suggestPageSlug } from '@/lib/leads/paginas-html'
import { normalizeFormSlug, type PublicPageTipo } from '@/lib/onboarding/public-forms-slug'
import { publicFormUrl } from '@/lib/onboarding/public-forms-url'

type Pagina = {
  id: string
  title: string
  slug: string
  tipo: PublicPageTipo
  html: string
  is_active: boolean
  created_at: string
  updated_at: string
  submission_count?: number
}

type Respuesta = { id: string; payload: Record<string, unknown>; created_at: string }

/** HTML de partida de cada tipo (se cambia solo si aún no lo has tocado). */
const PLANTILLA: Record<PublicPageTipo, string> = {
  pagina: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Página</title>
</head>
<body>
  <!-- Pega aquí tu HTML -->
</body>
</html>`,
  formulario: `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Formulario</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 520px; margin: 40px auto; padding: 0 16px; color: #111; }
    label { display: block; margin-bottom: 14px; font-size: 14px; }
    input, textarea { width: 100%; margin-top: 6px; padding: 10px 12px; border: 1px solid #ddd; border-radius: 10px; font: inherit; box-sizing: border-box; }
    button { margin-top: 8px; padding: 12px 18px; border: 0; border-radius: 12px; background: #111; color: #fff; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <h1>Cuéntanos un poco más</h1>
  <form>
    <label>Nombre completo <input name="contacto_nombre" required /></label>
    <label>Email <input type="email" name="contacto_email" required /></label>
    <label>Teléfono <input name="contacto_tel" /></label>
    <label>Empresa <input name="empresa" /></label>
    <label>Notas <textarea name="notas" rows="4"></textarea></label>
    <button type="submit">Enviar</button>
  </form>
</body>
</html>`,
}

const TIPOS: { id: PublicPageTipo; label: string; desc: string; icon: typeof FileText }[] = [
  {
    id: 'formulario',
    label: 'Formulario',
    desc: 'El cliente lo rellena y sus respuestas se guardan en la ficha de este lead.',
    icon: ClipboardList,
  },
  {
    id: 'pagina',
    label: 'Otra página',
    desc: 'Propuesta, presentación o landing. Solo para ver: no recoge respuestas.',
    icon: FileText,
  },
]

const TIPO_LABEL: Record<PublicPageTipo, string> = { formulario: 'Formulario', pagina: 'Página' }
const TITULO_INICIAL: Record<PublicPageTipo, string> = { formulario: 'Formulario', pagina: 'Propuesta' }

const fecha = (s: string) =>
  new Date(s).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

async function readError(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}))
  return (data as { error?: string }).error || fallback
}

function valor(v: unknown): string {
  if (v == null) return ''
  if (Array.isArray(v)) return v.map(valor).join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

const TUTORIAL = [
  {
    title: 'Qué es',
    body: (
      <p>
        Pegas un HTML y el CRM te da un enlace con nuestro dominio para enviárselo a este cliente. Todo queda ligado
        a este lead. El cliente solo ve esa página: no puede entrar al CRM.
      </p>
    ),
  },
  {
    title: 'Formulario u otra página',
    body: (
      <>
        <p>
          Pulsa <b>Nueva</b> y elige qué es: <b>Formulario</b> si el cliente tiene que rellenar algo, u <b>Otra página</b>{' '}
          (propuesta, presentación, landing) si solo es para ver.
        </p>
        <p>
          Pon un título interno y el nombre del enlace (por ejemplo <code>delokos-propuesta</code>). Pega el HTML
          completo o súbelo con <b>Subir .html</b>.
        </p>
        <p>Al guardar, el enlace se copia solo. Pégalo en el correo o el WhatsApp del cliente.</p>
      </>
    ),
  },
  {
    title: 'Cómo llegan las respuestas',
    body: (
      <>
        <p>
          En un <b>Formulario</b>, lo que rellene el cliente se guarda en este lead: aparece en su <b>Historial</b> con un
          resumen y entero en <b>Respuestas</b>. Las páginas de solo ver no recogen nada.
        </p>
        <p>
          Cada campo necesita su atributo <code>name</code>. En páginas hechas con JavaScript, llama a{' '}
          <code>window.BuffaloCRM.submit({'{'} … {'}'})</code> al enviar. Lo tienes explicado en el editor.
        </p>
      </>
    ),
  },
  {
    title: 'Cambiar, pausar o borrar',
    body: (
      <>
        <p>
          <b>Editar</b> cambia el HTML sin cambiar el enlace: el cliente ve la versión nueva al recargar.
        </p>
        <p>
          <b>Pausar</b> hace que el enlace deje de abrir, sin perder nada. <b>Borrar</b> elimina la página y sus
          respuestas para siempre.
        </p>
        <p>Todo queda anotado en el Historial del lead.</p>
      </>
    ),
  },
]

/** Páginas HTML con enlace público para enviar a este lead. */
export default function LeadPaginasHtml({
  leadId,
  nombreSugerido,
  onChanged,
}: {
  leadId: number
  /** Empresa o nombre del lead, para proponer el enlace */
  nombreSugerido?: string | null
  /** Se llama al crear, pausar o borrar (refresca el historial) */
  onChanged?: () => void
}) {
  const [paginas, setPaginas] = useState<Pagina[] | null>(null)
  const [formsBase, setFormsBase] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  // Editor (crear o editar)
  const [editing, setEditing] = useState<Pagina | 'nueva' | null>(null)
  const [tipo, setTipo] = useState<PublicPageTipo>('formulario')
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [html, setHtml] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [ayuda, setAyuda] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Respuestas
  const [viendo, setViendo] = useState<Pagina | null>(null)
  const [respuestas, setRespuestas] = useState<Respuesta[] | null>(null)

  const api = `/api/leads/${leadId}/paginas-html`

  const load = useCallback(() => {
    fetch(api)
      .then(async (r) => {
        if (!r.ok) throw new Error(await readError(r, 'No se pudieron cargar las páginas HTML'))
        return r.json() as Promise<{ paginas: Pagina[]; formsBaseUrl: string }>
      })
      .then((d) => {
        setPaginas(d.paginas)
        setFormsBase(d.formsBaseUrl || '')
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [api])

  useEffect(() => {
    load()
  }, [load])

  const base = formsBase || (typeof window !== 'undefined' ? window.location.origin : '')
  const usaDominioCrm = typeof window !== 'undefined' && (!formsBase || formsBase === window.location.origin)
  const urlDe = (s: string) => publicFormUrl(s, base)
  const slugLimpio = normalizeFormSlug(slug)
  const vistaPrevia = useMemo(() => publicFormUrl(slugLimpio || '…', base), [slugLimpio, base])

  const flash = (msg: string) => {
    setNotice(msg)
    window.setTimeout(() => setNotice(''), 3000)
  }

  /** Copia el enlace. Si el navegador no deja (o tarda), devuelve false sin bloquear. */
  const copiarSinPreguntar = async (p: Pick<Pagina, 'id' | 'slug'>): Promise<boolean> => {
    try {
      const ok = await Promise.race([
        navigator.clipboard.writeText(urlDe(p.slug)).then(() => true),
        new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 1500)),
      ])
      if (ok) {
        setCopied(p.id)
        window.setTimeout(() => setCopied((c) => (c === p.id ? null : c)), 2000)
      }
      return ok
    } catch {
      return false
    }
  }

  const copiar = async (p: Pick<Pagina, 'id' | 'slug'>) => {
    if (!(await copiarSinPreguntar(p))) window.prompt('Copia el enlace:', urlDe(p.slug))
  }

  const slugSugerido = (t: PublicPageTipo) => {
    const usados = new Set((paginas || []).map((p) => p.slug))
    const base = t === 'formulario' ? 'formulario' : 'propuesta'
    let n = 1
    let s = suggestPageSlug(nombreSugerido, base)
    while (usados.has(s)) s = suggestPageSlug(nombreSugerido, `${base}-${++n}`)
    return s
  }

  const abrirNueva = () => {
    setEditing('nueva')
    setTipo('formulario')
    setTitle(TITULO_INICIAL.formulario)
    setSlug(slugSugerido('formulario'))
    setHtml(PLANTILLA.formulario)
    setFormError('')
    setAyuda(false)
  }

  /** Cambia el tipo; si el título, el enlace o el HTML siguen como venían, se adaptan al nuevo tipo. */
  const elegirTipo = (t: PublicPageTipo) => {
    if (t === tipo) return
    if (editing === 'nueva') {
      if (title === TITULO_INICIAL[tipo]) setTitle(TITULO_INICIAL[t])
      if (slug === slugSugerido(tipo)) setSlug(slugSugerido(t))
      if (html === PLANTILLA[tipo]) setHtml(PLANTILLA[t])
    }
    setTipo(t)
  }

  const abrirEditar = (p: Pagina) => {
    setEditing(p)
    setTipo(p.tipo)
    setTitle(p.title)
    setSlug(p.slug)
    setHtml(p.html)
    setFormError('')
    setAyuda(false)
  }

  const subirArchivo = async (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    try {
      setHtml(await f.text())
      if (!title.trim() || title === TITULO_INICIAL[tipo]) setTitle(f.name.replace(/\.html?$/i, ''))
    } catch {
      setFormError('No se pudo leer el archivo. Prueba a abrirlo y pegar el HTML.')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const guardar = async () => {
    if (!editing) return
    setSaving(true)
    setFormError('')
    try {
      const nueva = editing === 'nueva'
      const res = await fetch(api, {
        method: nueva ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nueva ? { tipo, title, slug, html } : { id: editing.id, tipo, title, slug, html }),
      })
      if (!res.ok) throw new Error(await readError(res, 'No se pudo guardar la página'))
      const data = (await res.json()) as { pagina: Pagina; url: string }
      setEditing(null)
      load()
      onChanged?.()
      if (nueva) {
        flash('Página creada')
        if (await copiarSinPreguntar(data.pagina)) flash('Página creada y enlace copiado')
      } else {
        flash('Página guardada')
      }
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar la página')
    } finally {
      setSaving(false)
    }
  }

  const pausar = async (p: Pagina) => {
    setBusy(`pausa-${p.id}`)
    setError('')
    try {
      const res = await fetch(api, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, is_active: !p.is_active }),
      })
      if (!res.ok) throw new Error(await readError(res, 'No se pudo cambiar la página'))
      flash(p.is_active ? 'Página pausada: el enlace ya no abre' : 'Página activa de nuevo')
      load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar la página')
    } finally {
      setBusy(null)
    }
  }

  const borrar = async (p: Pagina) => {
    const n = p.submission_count ?? 0
    const ok = window.confirm(
      `¿Borrar ${p.tipo === 'formulario' ? 'el formulario' : 'la página'} «${p.title}»?\n\nEl enlace dejará de abrir` +
        (n ? ` y se borrarán sus ${n} respuesta${n === 1 ? '' : 's'}` : '') +
        '. No se puede deshacer.\n\nSi solo quieres que deje de abrir, usa Pausar.'
    )
    if (!ok) return
    setBusy(`borrar-${p.id}`)
    setError('')
    try {
      const res = await fetch(`${api}?pagina=${encodeURIComponent(p.id)}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await readError(res, 'No se pudo borrar la página'))
      flash('Página borrada')
      load()
      onChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar la página')
    } finally {
      setBusy(null)
    }
  }

  const verRespuestas = async (p: Pagina) => {
    setViendo(p)
    setRespuestas(null)
    try {
      const res = await fetch(`${api}?pagina=${encodeURIComponent(p.id)}`)
      if (!res.ok) throw new Error(await readError(res, 'No se pudieron cargar las respuestas'))
      const data = (await res.json()) as { respuestas: Respuesta[] }
      setRespuestas(data.respuestas || [])
    } catch (e) {
      setViendo(null)
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las respuestas')
    }
  }

  const accion =
    'inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-40'

  return (
    <Card className="border-gray-200 shadow-sm">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-700">
            <Globe className="h-4 w-4" />
            Páginas HTML
          </CardTitle>
          <div className="flex items-center gap-1.5">
            <TutorialButton
              title="Páginas HTML del lead"
              intro="Crea una página con nuestro dominio para enviársela a este cliente."
              steps={TUTORIAL}
            />
            <Button type="button" size="sm" className="h-9 rounded-xl" onClick={abrirNueva}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              Nueva
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {usaDominioCrm && paginas && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Los enlaces usan el dominio del CRM. Define <code>FORMS_PUBLIC_HOST</code> (por ejemplo{' '}
            <code>forms.agenciabuffalo.es</code>) para que el cliente no vea la entrada al CRM.
          </p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{notice}</p>}

        {!paginas ? (
          !error && <p className="text-xs text-gray-400">Cargando…</p>
        ) : paginas.length === 0 ? (
          <p className="text-xs text-gray-400">
            Sin páginas. Crea un formulario u otra página con su HTML y te damos un enlace con nuestro dominio para este
            cliente.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {paginas.map((p) => {
              const n = p.submission_count ?? 0
              return (
                <li key={p.id} className="space-y-1.5 py-2.5">
                  <div className="flex items-start gap-2">
                    <span
                      className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', p.is_active ? 'bg-emerald-500' : 'bg-gray-300')}
                      title={p.is_active ? 'Activa: el enlace abre' : 'Pausada: el enlace no abre'}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="truncate text-sm font-medium text-gray-900">{p.title}</p>
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                            p.tipo === 'formulario' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'
                          )}
                        >
                          {TIPO_LABEL[p.tipo]}
                        </span>
                      </div>
                      <a
                        href={urlDe(p.slug)}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate font-mono text-[11px] text-gray-500 hover:text-gray-800 hover:underline"
                      >
                        {urlDe(p.slug).replace(/^https?:\/\//, '')}
                      </a>
                      <p className="text-[11px] text-gray-400">
                        {p.is_active ? 'Activa' : 'Pausada'}
                        {p.tipo === 'formulario' && ` · ${n} respuesta${n === 1 ? '' : 's'}`} · {fecha(p.updated_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copiar(p)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-gray-900 px-3 text-xs font-medium text-white hover:bg-gray-800"
                    >
                      {copied === p.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied === p.id ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                  <div className="-ml-2 flex flex-wrap items-center pl-4">
                    <a href={urlDe(p.slug)} target="_blank" rel="noreferrer" className={accion}>
                      <ExternalLink className="h-3.5 w-3.5" /> Abrir
                    </a>
                    <button type="button" onClick={() => abrirEditar(p)} className={accion}>
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </button>
                    {(p.tipo === 'formulario' || n > 0) && (
                      <button type="button" onClick={() => void verRespuestas(p)} className={accion}>
                        <Inbox className="h-3.5 w-3.5" /> Respuestas
                      </button>
                    )}
                    <button type="button" onClick={() => void pausar(p)} disabled={busy === `pausa-${p.id}`} className={accion}>
                      {p.is_active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {p.is_active ? 'Pausar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void borrar(p)}
                      disabled={busy === `borrar-${p.id}`}
                      className={cn(accion, 'text-red-600 hover:bg-red-50')}
                      title={p.tipo === 'formulario' ? 'Borrar el formulario y sus respuestas' : 'Borrar la página'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>

      {/* Crear / editar */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && !saving && setEditing(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing === 'nueva' ? 'Nueva página HTML' : `Editar ${TIPO_LABEL[tipo].toLowerCase()}`}</DialogTitle>
            <DialogDescription>
              {editing === 'nueva'
                ? 'Elige qué es, pega el HTML y el enlace que enviarás a este cliente.'
                : 'Si cambias el nombre del enlace, el anterior deja de abrir.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Qué es">
              {TIPOS.map((t) => {
                const Icon = t.icon
                const active = tipo === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => elegirTipo(t.id)}
                    className={cn(
                      'flex items-start gap-3 rounded-2xl px-3.5 py-3 text-left transition',
                      active ? 'bg-emerald-50 ring-2 ring-emerald-500' : 'bg-white ring-1 ring-black/10 hover:ring-black/20'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                        active ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-500'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-900">{t.label}</span>
                      <span className="block text-xs leading-snug text-gray-500">{t.desc}</span>
                    </span>
                  </button>
                )
              })}
            </div>
            {editing !== 'nueva' && editing && editing.tipo === 'formulario' && tipo === 'pagina' && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Como página de solo ver ya no recogerá respuestas. Las que ya llegaron se quedan guardadas.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-gray-600">Título (solo lo ves tú)</span>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Propuesta" className="rounded-xl" />
              </label>
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-gray-600">Nombre del enlace</span>
                <Input
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="empresa-propuesta"
                  className="rounded-xl font-mono"
                />
              </label>
            </div>
            <p className="break-all rounded-xl bg-gray-50 px-3 py-2 font-mono text-xs text-gray-600">{vistaPrevia}</p>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-gray-600">HTML</span>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50"
                >
                  <FileUp className="h-3.5 w-3.5" /> Subir .html
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  className="hidden"
                  onChange={(e) => void subirArchivo(e.target.files)}
                />
              </div>
              <Textarea
                value={html}
                onChange={(e) => setHtml(e.target.value)}
                rows={14}
                spellCheck={false}
                className="min-h-[260px] rounded-xl font-mono text-xs"
                placeholder="Pega aquí el HTML completo…"
              />
            </div>

            {tipo === 'formulario' && (
            <div className="rounded-xl ring-1 ring-black/5">
              <button
                type="button"
                onClick={() => setAyuda((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-gray-700"
              >
                Cómo hacer que se guarden las respuestas
                <ChevronDown className={cn('h-4 w-4 transition-transform', ayuda && 'rotate-180')} />
              </button>
              {ayuda && (
                <div className="space-y-2 border-t border-gray-100 px-3 py-3 text-xs leading-relaxed text-gray-600">
                  <p>
                    <b>Formulario normal:</b> cada campo con su <code>name</code>. No hace falta <code>action</code>: el
                    CRM captura el envío solo.
                  </p>
                  <pre className="overflow-x-auto rounded-lg bg-gray-50 p-2 font-mono text-[11px]">{`<form>
  <input name="contacto_nombre" required>
  <input type="email" name="contacto_email">
  <textarea name="notas"></textarea>
  <button type="submit">Enviar</button>
</form>`}</pre>
                  <p>
                    <b>Página con JavaScript:</b> al pulsar enviar, llama a esta función que el CRM añade a la página:
                  </p>
                  <pre className="overflow-x-auto rounded-lg bg-gray-50 p-2 font-mono text-[11px]">{`window.BuffaloCRM.submit({ nombre: "…", respuesta: "…" })
  .then(function (ok) { if (ok) { /* gracias */ } })`}</pre>
                  <p>
                    No funciona si solo muestras «¡Enviado!» sin enviar, ni si abres el .html en tu ordenador en vez del
                    enlace. Las respuestas salen en el Historial del lead.
                  </p>
                </div>
              )}
            </div>
            )}

            {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="rounded-xl" onClick={() => setEditing(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button className="rounded-xl" onClick={() => void guardar()} disabled={saving || !slugLimpio || !html.trim()}>
              {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {editing === 'nueva' ? 'Crear y copiar enlace' : 'Guardar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Respuestas */}
      <Dialog open={!!viendo} onOpenChange={(o) => !o && setViendo(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Respuestas · {viendo?.title}</DialogTitle>
            <DialogDescription>Lo que ha rellenado el cliente en la página, de más reciente a más antigua.</DialogDescription>
          </DialogHeader>
          {!respuestas ? (
            <div className="flex justify-center py-10 text-gray-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : respuestas.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">
              Todavía no hay respuestas. Si la página no tiene formulario, es normal.
            </p>
          ) : (
            <ul className="space-y-3">
              {respuestas.map((r) => (
                <li key={r.id} className="rounded-2xl bg-gray-50 px-4 py-3 ring-1 ring-black/5">
                  <p className="mb-2 text-[11px] text-gray-400">{new Date(r.created_at).toLocaleString('es-ES')}</p>
                  <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
                    {Object.entries(r.payload).map(([k, v]) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-[11px] font-medium text-gray-400">{k}</dt>
                        <dd className="break-words text-gray-900">{valor(v) || '—'}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
