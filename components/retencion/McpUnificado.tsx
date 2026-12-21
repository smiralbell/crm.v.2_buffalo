import { useCallback, useState } from 'react'
import { Check, Copy, Eye, EyeOff, Loader2, Plug, RefreshCw, Power } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * «MCP único»: un enlace que reúne los MCP de todos los clientes de Retención para conectarlo
 * una vez en ChatGPT, Claude o Cursor y preguntar por cualquiera de ellos. Solo admin.
 */

type Cliente = { id: number; cliente: string; conector: string; prefijo: string; estado: 'pendiente' | 'conectado' | 'bloqueado' | 'error'; herramientas: number }
type Estado = {
  activo: boolean
  url: string | null
  creado_en: string | null
  ultimo_uso: string | null
  ultima_herramienta: string | null
  usos: number
  clientes: Cliente[]
}

const PUNTO: Record<Cliente['estado'], { punto: string; texto: string }> = {
  conectado: { punto: 'bg-emerald-500', texto: 'conectado' },
  pendiente: { punto: 'bg-amber-500', texto: 'falta iniciar sesión' },
  bloqueado: { punto: 'bg-red-500', texto: 'bloqueado' },
  error: { punto: 'bg-amber-500', texto: 'con error' },
}

const fecha = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(iso))

/** El token se enseña tapado hasta que se pide verlo. */
const tapada = (url: string) => url.replace(/(\/api\/mcp\/clientes\/)(.{4}).+$/, '$1$2••••••••••••')

export default function McpUnificado() {
  const [abierto, setAbierto] = useState(false)
  const [estado, setEstado] = useState<Estado | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [ver, setVer] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [confirmar, setConfirmar] = useState<'cambiar' | 'apagar' | null>(null)

  const pedir = useCallback(async (method: 'GET' | 'POST' | 'DELETE') => {
    setCargando(true)
    setError('')
    try {
      const r = await fetch('/api/retencion/mcp-unificado', { method })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se ha podido leer el MCP único.')
      setEstado(d)
      setConfirmar(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido leer el MCP único.')
    } finally {
      setCargando(false)
    }
  }, [])

  const abrir = () => {
    setAbierto(true)
    setVer(false)
    setConfirmar(null)
    void pedir('GET')
  }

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

  const conectados = estado?.clientes.filter((c) => c.estado === 'conectado').length ?? 0

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl" onClick={abrir} title="Un solo MCP con todos los clientes, para ChatGPT o Claude">
        <Plug className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">MCP único</span>
      </Button>

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-xl rounded-3xl">
          <DialogHeader>
            <DialogTitle>MCP único de clientes</DialogTitle>
            <DialogDescription>Un solo enlace con el MCP de todos los clientes. Lo conectas una vez en ChatGPT o Claude y preguntas por cualquiera. Solo lectura.</DialogDescription>
          </DialogHeader>

          {!estado && cargando && (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
            </div>
          )}

          {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">{error}</p>}

          {estado && (
            <div className="min-w-0 space-y-5">
              {estado.activo && estado.url ? (
                <div className="space-y-2">
                  <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-[#f4f5f7] p-2 pl-3 ring-1 ring-black/5">
                    <code className="min-w-0 flex-1 select-all break-all text-xs text-gray-800">{ver ? estado.url : tapada(estado.url)}</code>
                    <button type="button" onClick={() => setVer((v) => !v)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-gray-500 hover:bg-white hover:text-gray-900" aria-label={ver ? 'Tapar el enlace' : 'Ver el enlace entero'}>
                      {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <Button type="button" size="sm" className="h-9 shrink-0 gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={() => void copiar()}>
                      {copiado ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiado ? 'Copiado' : 'Copiar'}
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500">
                    El enlace es la contraseña: quien lo tenga puede leer los datos de todos los clientes. No lo compartas fuera del equipo.
                    {estado.ultimo_uso ? ` Último uso: ${fecha(estado.ultimo_uso)}${estado.ultima_herramienta ? ` (${estado.ultima_herramienta})` : ''} · ${estado.usos} consultas.` : ' Todavía no se ha usado.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#f4f5f7] p-4 text-sm text-gray-600 ring-1 ring-black/5">
                  <p>Todavía no hay enlace. Créalo y pégalo en ChatGPT o Claude.</p>
                  <Button type="button" className="mt-3 gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700" disabled={cargando} onClick={() => void pedir('POST')}>
                    {cargando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                    Crear enlace
                  </Button>
                </div>
              )}

              <div>
                <p className="mb-2 text-sm font-medium text-gray-900">
                  Clientes incluidos <span className="font-normal text-gray-400">· {conectados} de {estado.clientes.length} conectados</span>
                </p>
                {estado.clientes.length ? (
                  <ul className="divide-y divide-gray-100 rounded-2xl bg-white ring-1 ring-black/5">
                    {estado.clientes.map((c) => (
                      <li key={c.id} className="flex min-w-0 items-center gap-3 px-3 py-2.5">
                        <span className={cn('h-2 w-2 shrink-0 rounded-full', PUNTO[c.estado].punto)} title={PUNTO[c.estado].texto} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-gray-900">{c.cliente}</p>
                          <p className="truncate text-xs text-gray-500">
                            <code>{c.prefijo}__…</code> · {c.estado === 'conectado' ? `${c.herramientas} herramientas` : PUNTO[c.estado].texto}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-gray-500">Ningún proyecto en producción tiene MCP. Se añaden en cada proyecto → MCP.</p>
                )}
                {estado.clientes.some((c) => c.estado !== 'conectado') && (
                  <p className="mt-2 text-xs text-gray-500">Los que no están conectados no salen hasta que se arreglen en su proyecto → MCP.</p>
                )}
              </div>

              <div className="space-y-2 rounded-2xl bg-[#f4f5f7] p-4 text-sm text-gray-600 ring-1 ring-black/5">
                <p className="font-medium text-gray-900">Cómo conectarlo</p>
                <p>
                  <b>ChatGPT:</b> Ajustes → Aplicaciones y conectores → Ajustes avanzados → activa el modo desarrollador → Crear. Pega el enlace en «URL del servidor MCP» y en autenticación elige «Sin autenticación».
                </p>
                <p>
                  <b>Claude:</b> Ajustes → Conectores → Añadir conector personalizado. Pega el enlace y guarda.
                </p>
                <p>Luego pregunta normal: «¿cuántas llamadas tuvo PrestaPro ayer?» o «compara los leads de PREICO y Elías y Muñoz esta semana».</p>
              </div>

              {estado.activo && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {confirmar ? (
                    <>
                      <p className="mr-auto text-sm text-gray-700">
                        {confirmar === 'cambiar' ? 'El enlace actual dejará de funcionar. Tendrás que pegar el nuevo.' : 'Nadie podrá usar el MCP único hasta que crees otro enlace.'}
                      </p>
                      <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={() => setConfirmar(null)}>
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className={cn('rounded-xl', confirmar === 'apagar' ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-900')}
                        disabled={cargando}
                        onClick={() => void pedir(confirmar === 'cambiar' ? 'POST' : 'DELETE')}
                      >
                        {cargando && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                        {confirmar === 'cambiar' ? 'Sí, cambiar enlace' : 'Sí, desactivar'}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl" onClick={() => setConfirmar('cambiar')}>
                        <RefreshCw className="h-3.5 w-3.5" />
                        Cambiar enlace
                      </Button>
                      <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl text-red-600 hover:text-red-700" onClick={() => setConfirmar('apagar')}>
                        <Power className="h-3.5 w-3.5" />
                        Desactivar
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
