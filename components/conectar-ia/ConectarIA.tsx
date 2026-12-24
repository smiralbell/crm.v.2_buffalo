import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, Eye, EyeOff, Loader2, Plug, Power, RefreshCw, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import TutorialButton from '@/components/marketing/TutorialButton'
import { cn } from '@/lib/utils'

/**
 * «Conectar IA»: el enlace del MCP de todo el CRM (y de los clientes) para ChatGPT, Claude o Cursor.
 * Cada administrador tiene el suyo. Aquí también se aprueba lo que no se puede deshacer.
 */

export type EstadoConectar = {
  url: string | null
  ultimo_uso: string | null
  usos: number
  herramientas: number
  clientes: { id: number; nombre: string; conectado: boolean }[]
  pendientes: { id: string; que: string; detalle: string; caduca: string }[]
  cambios: { id: number; herramienta: string; ok: boolean; cuando: string }[]
}

const fecha = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(iso))

/** El token se enseña tapado hasta que se pide verlo. */
const tapada = (url: string) => url.replace(/(\/api\/mcp\/crm\/)(.{4}).+$/, '$1$2••••••••••••')

const EJEMPLOS: { area: string; frases: string[] }[] = [
  { area: 'Preguntar', frases: ['¿Cómo vamos este mes? Facturado, cobrado y MRR.', 'Cuéntame todo lo que sabemos de PREICO.'] },
  { area: 'Hacer', frases: ['Pasa a Juan Pérez a «propuesta» y apunta que le llamo el lunes.', 'Crea una tarea para revisar el agente de voz, para el viernes.'] },
  { area: 'Clientes', frases: ['¿Cuántas llamadas tuvo M7 ayer y cuántas acabaron en lead?', 'Compara los leads de esta semana de todos los clientes.'] },
  { area: 'Botones del CRM', frases: ['Prepara la factura de octubre de este cliente y enséñamela antes de crearla.', 'Dame el PDF de la última factura.'] },
]

const PASOS = [
  { title: '1. Qué es', body: 'Un enlace que da a ChatGPT, Claude o Cursor las manos para trabajar en el CRM: preguntar, crear, cambiar y borrar. También llega a los sistemas de los clientes conectados en Retención, solo para consultarlos.' },
  { title: '2. Crea tu enlace', body: 'Pulsa «Crear mi enlace» y cópialo. Es solo tuyo: así queda apuntado quién hizo cada cosa. Trátalo como una contraseña y no lo mandes por chat.' },
  { title: '3. Pégalo en tu IA', body: 'En ChatGPT o en Claude, añade un conector con ese enlace y sin autenticación. Tienes los pasos en «Cómo conectarlo». Solo se hace una vez.' },
  { title: '4. Pide lo que necesites', body: 'Habla normal. Si la IA no sabe cómo funciona algo del CRM, tiene una guía dentro y la consulta sola. Antes de mandar un correo o borrar algo, te lo enseña y espera tu sí.' },
  { title: '5. Borrar y deshacer', body: 'Lo que borre por filas se puede recuperar durante 7 días: dile «deshaz lo último». Lo que no se puede deshacer no lo hace la IA: aparece aquí, en «Por aprobar», 15 minutos, y decides tú.' },
  { title: '6. Lo que no puede hacer', body: 'No ve ni cambia contraseñas, claves ni usuarios. Tampoco toca las conexiones con otros servicios ni su propio registro. Eso se hace en el CRM.' },
  { title: '7. Si algo va mal', body: 'Pulsa «Desactivar» y el enlace deja de funcionar al momento. En «Últimos cambios» ves lo que se ha hecho con él; las consultas no se apuntan.' },
]

function Tarjeta({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-gray-900">{titulo}</h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

export default function ConectarIA() {
  const [estado, setEstado] = useState<EstadoConectar | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState<{ texto: string; ok: boolean } | null>(null)
  const [ver, setVer] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [confirmar, setConfirmar] = useState<'cambiar' | 'apagar' | null>(null)

  const pedir = useCallback(async (method: 'GET' | 'POST' | 'DELETE', body?: Record<string, string>) => {
    if (method !== 'GET') setOcupado(true)
    setError('')
    try {
      const r = await fetch('/api/conectar-ia', { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se ha podido cargar. Vuelve a probar en un momento.')
      setEstado(d)
      setConfirmar(null)
      if (method !== 'GET') setAviso(d.aviso ? { texto: d.aviso, ok: d.aviso_ok } : null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido cargar. Vuelve a probar en un momento.')
    } finally {
      setOcupado(false)
    }
  }, [])

  // Lo que hay que aprobar llega mientras se habla con la IA en otra ventana
  useEffect(() => {
    void pedir('GET')
    const mirar = () => {
      if (document.visibilityState === 'visible') void pedir('GET')
    }
    const t = setInterval(mirar, 15_000)
    document.addEventListener('visibilitychange', mirar)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', mirar)
    }
  }, [pedir])

  const copiar = async () => {
    if (!estado?.url) return
    try {
      await navigator.clipboard.writeText(estado.url)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 1800)
    } catch {
      setVer(true)
      setError('No se ha podido copiar: selecciona el enlace y cópialo a mano.')
    }
  }

  if (!estado) {
    return error ? (
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{error}</p>
    ) : (
      <div className="flex justify-center py-20">
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      </div>
    )
  }

  return (
    <div className="min-w-0 space-y-4">
      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{error}</p>}
      {aviso && (
        <p role="status" className={cn('break-words rounded-xl px-3 py-2 text-sm ring-1', aviso.ok ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}>
          {aviso.texto}
        </p>
      )}

      {estado.pendientes.length > 0 && (
        <section className="space-y-3 rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-200">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-950">
            <ShieldAlert className="h-4 w-4" /> Por aprobar · no se puede deshacer
          </h2>
          {estado.pendientes.map((p) => (
            <div key={p.id} className="min-w-0 rounded-2xl bg-white p-4 ring-1 ring-black/5">
              <p className="break-words text-sm font-medium text-gray-900">{p.que}</p>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#f4f5f7] p-3 text-xs text-gray-700">{p.detalle}</pre>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <p className="w-full text-xs text-gray-500 sm:mr-auto sm:w-auto">Caduca a las {fecha(p.caduca).split(', ').pop()}</p>
                <Button type="button" variant="outline" className="h-10 flex-1 rounded-xl sm:flex-none" disabled={ocupado} onClick={() => void pedir('POST', { accion: 'rechazar', id: p.id })}>
                  No, cancelar
                </Button>
                <Button type="button" className="h-10 flex-1 rounded-xl bg-red-600 hover:bg-red-700 sm:flex-none" disabled={ocupado} onClick={() => void pedir('POST', { accion: 'aprobar', id: p.id })}>
                  Sí, hacerlo
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      <Tarjeta
        titulo="Tu enlace"
        extra={<TutorialButton title="Conectar IA" intro="Usa ChatGPT o Claude para trabajar en el CRM." steps={PASOS} />}
      >
        {estado.url ? (
          <>
            <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-[#f4f5f7] p-2 pl-3 ring-1 ring-black/5">
              <code className="min-w-0 flex-1 select-all break-all text-xs text-gray-800">{ver ? estado.url : tapada(estado.url)}</code>
              <button type="button" onClick={() => setVer((v) => !v)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-gray-500 hover:bg-white hover:text-gray-900" aria-label={ver ? 'Tapar el enlace' : 'Ver el enlace entero'}>
                {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <Button type="button" className="h-10 shrink-0 gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={() => void copiar()}>
                {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiado ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Es una contraseña con acceso a todo el CRM: no la compartas.{' '}
              {estado.ultimo_uso ? `Último uso: ${fecha(estado.ultimo_uso)} · ${estado.usos} ${estado.usos === 1 ? 'vez' : 'veces'}.` : 'Todavía no se ha usado.'}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {confirmar ? (
                <>
                  <p className="w-full text-sm text-gray-700 sm:mr-auto sm:w-auto">
                    {confirmar === 'cambiar' ? 'El enlace actual dejará de funcionar y tendrás que pegar el nuevo.' : 'Tu IA dejará de tener acceso hasta que crees otro enlace.'}
                  </p>
                  <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={() => setConfirmar(null)}>
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    className={cn('h-10 rounded-xl', confirmar === 'apagar' ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-900')}
                    disabled={ocupado}
                    onClick={() => void (confirmar === 'cambiar' ? pedir('POST', { accion: 'crear' }) : pedir('DELETE'))}
                  >
                    {confirmar === 'cambiar' ? 'Sí, cambiar' : 'Sí, desactivar'}
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" className="h-10 gap-1.5 rounded-xl" onClick={() => setConfirmar('cambiar')}>
                    <RefreshCw className="h-3.5 w-3.5" /> Cambiar enlace
                  </Button>
                  <Button type="button" variant="outline" className="h-10 gap-1.5 rounded-xl text-red-600 hover:text-red-700" onClick={() => setConfirmar('apagar')}>
                    <Power className="h-3.5 w-3.5" /> Desactivar
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-2xl bg-[#f4f5f7] p-5 ring-1 ring-black/5">
            <p className="text-sm text-gray-600">Crea tu enlace, pégalo en ChatGPT o Claude y pídeles lo que quieras del CRM: preguntar, crear, cambiar o borrar. Incluye los sistemas de los clientes.</p>
            <Button type="button" className="mt-3 h-10 gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700" disabled={ocupado} onClick={() => void pedir('POST', { accion: 'crear' })}>
              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />} Crear mi enlace
            </Button>
          </div>
        )}
      </Tarjeta>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Cómo conectarlo">
          <div className="space-y-3 text-sm text-gray-600">
            <p>
              <b className="text-gray-900">ChatGPT:</b> Ajustes → Aplicaciones y conectores → Ajustes avanzados → activa el modo desarrollador → Crear. Pega el enlace en «URL del servidor MCP» y elige «Sin autenticación».
            </p>
            <p>
              <b className="text-gray-900">Claude:</b> Ajustes → Conectores → Añadir conector personalizado. Pega el enlace y guarda.
            </p>
            <p>Si te pregunta si puede usar una herramienta, léelo antes de decir que sí: es lo que va a hacer en el CRM.</p>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Qué le puedes pedir" extra={<span className="text-xs text-gray-400">{estado.herramientas} herramientas</span>}>
          <dl className="space-y-3 text-sm">
            {EJEMPLOS.map((e) => (
              <div key={e.area}>
                <dt className="font-medium text-gray-900">{e.area}</dt>
                {e.frases.map((f) => (
                  <dd key={f} className="text-gray-600">«{f}»</dd>
                ))}
              </div>
            ))}
          </dl>
        </Tarjeta>

        <Tarjeta titulo="Clientes incluidos">
          {estado.clientes.length ? (
            <ul className="flex flex-wrap gap-2">
              {estado.clientes.map((c) => (
                <li key={c.id} className="flex min-w-0 items-center gap-2 rounded-full bg-[#f4f5f7] px-3 py-1.5 text-sm text-gray-800">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', c.conectado ? 'bg-emerald-500' : 'bg-amber-500')} />
                  <span className="truncate">{c.nombre}</span>
                  {!c.conectado && <span className="shrink-0 text-xs text-gray-500">por revisar</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">Ningún cliente tiene su sistema conectado. Se conectan en Retención → proyecto → MCP.</p>
          )}
          <p className="mt-3 text-xs text-gray-500">Se añaden solos al conectarlos en Retención. Solo se consultan, no se cambian.</p>
        </Tarjeta>

        <Tarjeta titulo="Últimos cambios">
          {estado.cambios.length ? (
            <ul className="max-h-64 space-y-2 overflow-auto">
              {estado.cambios.map((c) => (
                <li key={c.id} className="flex min-w-0 items-center gap-2 text-sm">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', c.ok ? 'bg-emerald-500' : 'bg-amber-500')} title={c.ok ? 'Hecho' : 'No se hizo'} />
                  <code className="min-w-0 flex-1 truncate text-xs text-gray-700" title={c.herramienta}>{c.herramienta}</code>
                  <span className="shrink-0 text-xs text-gray-400">{fecha(c.cuando)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">Tu IA todavía no ha cambiado nada.</p>
          )}
        </Tarjeta>
      </div>
    </div>
  )
}
