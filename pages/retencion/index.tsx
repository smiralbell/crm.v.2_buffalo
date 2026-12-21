import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, LayoutGrid, RefreshCw, Table2 } from 'lucide-react'
import Layout from '@/components/Layout'
import { useAuth } from '@/components/AuthContext'
import TutorialButton, { type TutorialStep } from '@/components/marketing/TutorialButton'
import CajasProyectos, { TONO, type ProyectoCaja } from '@/components/retencion/CajasProyectos'
import McpUnificado from '@/components/retencion/McpUnificado'
import TablaProyectos from '@/components/retencion/TablaProyectos'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { saludGeneral, type ResumenProyecto, type UltimaViva } from '@/lib/retencion/resumen'
import { cn } from '@/lib/utils'

interface RetencionRow {
  id: string
  name: string
  empresa: string | null
  config_ref: string | null
  status: string
  service_type: string
  setup_fee_eur: number | null
  monthly_fee_eur: number | null
  contact: { nombre: string | null; empresa: string | null; email: string | null } | null
  dominio: string | null
  resumen: ResumenProyecto
}

const fmt = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)

const serviceLabel: Record<string, string> = {
  voice_agent: 'Agente de voz',
  text_agent: 'Agente de chat',
  dashboard_app: 'Dashboard',
  automation: 'Automatización',
  lead_gen: 'Captación de leads',
  geo_seo: 'SEO y GEO',
}

const statusLabel: Record<string, string> = {
  development: 'En desarrollo',
  active: 'Activo',
  paused: 'Pausado',
  churned: 'Baja',
}

type Vista = 'cajas' | 'tabla'
const VISTAS = [
  { id: 'cajas', nombre: 'Cajas', icono: LayoutGrid },
  { id: 'tabla', nombre: 'Tabla', icono: Table2 },
] as const
const VISTA_GUARDADA = 'retencion:vista'

function frase(lista: ResumenProyecto[]): string {
  const cuantos = (s: ResumenProyecto['salud']) => lista.filter((r) => r.salud === s).length
  const hoy = cuantos('hoy')
  if (hoy) return `${hoy} ${hoy === 1 ? 'necesita' : 'necesitan'} algo hoy`
  if (cuantos('mejorar')) return `${cuantos('mejorar')} por mejorar`
  if (cuantos('sin_datos')) return `${cuantos('sin_datos')} sin revisar`
  return 'todo bien'
}

const TUTORIAL: TutorialStep[] = [
  {
    title: 'Cajas o tabla',
    body: (
      <>
        <p>Cada caja es un proyecto en producción, con su logo y cómo va hoy. Salen primero los que necesitan algo.</p>
        <p>Con los botones de arriba cambias a <b>Tabla</b>: una lista con el contacto, el proyecto y el estado. Se recuerda la última que elegiste en este navegador.</p>
      </>
    ),
  },
  {
    title: 'Qué significa cada color',
    body: (
      <>
        <p><b>Hacer hoy</b> (rojo): hay una incidencia abierta, un ticket urgente, o la última revisión encontró algo grave.</p>
        <p><b>Por mejorar</b> (ámbar): tickets sin resolver, conversaciones mejorables, una conexión MCP con fallo o sin iniciar sesión, o más de dos días sin revisar.</p>
        <p><b>Todo bien</b> (verde): nada abierto y la última revisión salió bien. <b>Sin revisar</b> (gris): no hay nada abierto, pero Vigilancia no ha podido comprobar las conversaciones.</p>
      </>
    ),
  },
  {
    title: 'Los datos de la caja',
    body: (
      <>
        <p><b>Última consulta</b>: cuándo habló con el sistema la última persona. Se le pregunta a su MCP al abrir la pantalla. Si no se sabe, pone por qué. Algunos sistemas solo dan el día, sin la hora.</p>
        <p><b>Última revisión</b>: cuándo se revisó y cuántos contactos se leyeron del total. Si pone «no pudo contar», la revisión no supo listar las conversaciones: entra en Sistema y pulsa «Volver a detectar».</p>
        <p><b>Incidencias</b> y <b>tickets</b> se cuentan en este momento. Pulsa una de esas filas para ir directo a ella.</p>
      </>
    ),
  },
  {
    title: 'Abrir un proyecto',
    body: <p>Pulsa en cualquier parte de la caja y se abre el proyecto entero: incidencias, tickets, sistema y MCP.</p>,
  },
  {
    title: 'MCP único (solo administradores)',
    body: (
      <>
        <p>El botón <b>MCP único</b> da un enlace que reúne el MCP de todos los clientes. Lo pegas una vez en ChatGPT o Claude y preguntas por cualquiera: «¿cuántas llamadas tuvo PrestaPro ayer?».</p>
        <p>Cada herramienta lleva delante el cliente (por ejemplo <code>preico__listar_leads</code>). Solo entran los MCP conectados y nunca se escribe nada: todo es de lectura.</p>
        <p>El enlace es la contraseña. Si se filtra, pulsa <b>Cambiar enlace</b> y el anterior deja de funcionar al momento.</p>
      </>
    ),
  },
  {
    title: 'El logo y la web',
    body: (
      <>
        <p>La web sale del correo de empresa del contacto y el logo, de esa misma web. Si no hay logo, se ven las siglas.</p>
        <p>Si la web no es la correcta o falta, un administrador la cambia con el lápiz o con «Añadir web».</p>
      </>
    ),
  },
]

export default function RetencionPage() {
  const { user, loading: authLoading } = useAuth()
  const isAdmin = !authLoading && user?.role === 'admin'
  const [rows, setRows] = useState<RetencionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState<ProyectoCaja | null>(null)
  const [vista, setVista] = useState<Vista>('cajas')
  const [ultimas, setUltimas] = useState<Record<string, UltimaViva | null>>({})
  const [web, setWeb] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [errorWeb, setErrorWeb] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/retencion/proyectos')
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se han podido cargar los proyectos.')
      const lista: RetencionRow[] = d.proyectos || []
      setRows(lista)
      setError('')
      // Aparte y sin esperar: hay MCP que tardan en contestar
      for (const p of lista) {
        void fetch(`/api/retencion/proyectos/${p.id}/ultima-consulta`)
          .then(async (x) => (x.ok ? ((await x.json()).ultima as UltimaViva | null) : null))
          .catch(() => null)
          // Si esta vez no contesta, se queda lo último que se supo
          .then((u) => setUltimas((l) => ({ ...l, [p.id]: u ?? l[p.id] ?? null })))
      }
    } catch (e) {
      // Si ya había proyectos en pantalla, se quedan: solo se avisa
      setError(e instanceof Error ? e.message : 'No se han podido cargar los proyectos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 60_000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    try {
      if (localStorage.getItem(VISTA_GUARDADA) === 'tabla') setVista('tabla')
    } catch {
      /* sin almacenamiento: cajas */
    }
  }, [])

  const elegirVista = (v: Vista) => {
    setVista(v)
    try {
      localStorage.setItem(VISTA_GUARDADA, v)
    } catch {
      /* no se recuerda, pero se cambia */
    }
  }

  const guardarWeb = async (e: FormEvent) => {
    e.preventDefault()
    if (!editando) return
    setGuardando(true)
    setErrorWeb('')
    try {
      const r = await fetch(`/api/retencion/proyectos/${editando.id}/marca`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dominio: web }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se ha podido guardar la web.')
      setRows((l) => l.map((x) => (x.id === editando.id ? { ...x, dominio: d.dominio } : x)))
      setEditando(null)
    } catch (err) {
      setErrorWeb(err instanceof Error ? err.message : 'No se ha podido guardar la web.')
    } finally {
      setGuardando(false)
    }
  }

  const proyectos: ProyectoCaja[] = rows.map((r) => ({
    id: r.id,
    titulo: r.empresa || r.contact?.empresa || r.contact?.nombre || r.name,
    proyecto: r.name,
    servicio: serviceLabel[r.service_type] || r.service_type,
    dominio: r.dominio,
    precio: isAdmin
      ? [r.setup_fee_eur != null && `${fmt(r.setup_fee_eur)} alta`, r.monthly_fee_eur != null && `${fmt(r.monthly_fee_eur)}/mes`].filter(Boolean).join(' · ') || null
      : null,
    resumen: r.resumen,
    ultima: ultimas[r.id],
  }))

  const tutorial = <TutorialButton title="Cómo funciona Retención" intro="Todos los proyectos en producción, de un vistazo." steps={TUTORIAL} />

  return (
    <Layout>
      <div className="w-full pb-6">
        {error && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <p className="min-w-0 flex-1 font-medium">{error}</p>
            <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5 rounded-xl" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Reintentar
            </Button>
          </div>
        )}

        {loading ? (
          <div className="grid gap-5 pt-14 sm:grid-cols-2 xl:grid-cols-3" aria-label="Cargando proyectos">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-3xl bg-gray-200/60" />
            ))}
          </div>
        ) : proyectos.length > 0 ? (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <p className="mr-auto flex items-center gap-2 text-sm text-gray-500">
                <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', TONO[saludGeneral(rows.map((r) => r.resumen.salud))].punto)} />
                <span>
                  <span className="font-medium text-gray-900">
                    {rows.length} {rows.length === 1 ? 'proyecto' : 'proyectos'} en marcha
                  </span>{' '}
                  · {frase(rows.map((r) => r.resumen))}
                </span>
              </p>
              <div className="flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-black/5" role="group" aria-label="Cómo ver los proyectos">
                {VISTAS.map(({ id, nombre, icono: Icono }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={vista === id}
                    onClick={() => elegirVista(id)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors',
                      vista === id ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-900'
                    )}
                  >
                    <Icono className="h-4 w-4" />
                    {nombre}
                  </button>
                ))}
              </div>
              {isAdmin && <McpUnificado />}
              {tutorial}
            </div>
            {vista === 'tabla' ? (
              <TablaProyectos
                conPrecios={isAdmin}
                filas={rows.map((r, i) => {
                  const { titulo, servicio } = proyectos[i]
                  return {
                    id: r.id,
                    empresa: titulo,
                    persona: r.contact?.nombre && r.contact.nombre !== titulo ? r.contact.nombre : null,
                    email: r.contact?.email ?? null,
                    proyecto: r.name,
                    referencia: r.config_ref,
                    servicio,
                    estado: statusLabel[r.status] || r.status,
                    alta: r.setup_fee_eur != null ? fmt(r.setup_fee_eur) : null,
                    mensualidad: r.monthly_fee_eur != null ? fmt(r.monthly_fee_eur) : null,
                  }
                })}
              />
            ) : (
              <CajasProyectos
                proyectos={proyectos}
                onEditarWeb={
                  isAdmin
                    ? (p) => {
                        setWeb(p.dominio || '')
                        setErrorWeb('')
                        setEditando(p)
                      }
                    : undefined
                }
              />
            )}
          </>
        ) : (
          !error && (
            <div className="relative rounded-3xl bg-white px-6 py-20 text-center shadow-sm ring-1 ring-black/5">
              <div className="absolute right-4 top-4">{tutorial}</div>
              <p className="text-sm font-medium text-gray-700">
                {isAdmin ? 'No hay proyectos en producción.' : 'No tienes proyectos asignados en retención.'}
              </p>
              {isAdmin && <p className="mt-1 text-sm text-gray-400">Entran los proyectos que pasas a Producción desde Proyectos.</p>}
            </div>
          )
        )}
      </div>

      <Dialog open={Boolean(editando)} onOpenChange={(v) => !v && setEditando(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Web de {editando?.titulo}</DialogTitle>
            <DialogDescription>El logo se coge de esta web. Si la dejas vacía, se usa la del correo del contacto.</DialogDescription>
          </DialogHeader>
          <form onSubmit={guardarWeb} className="space-y-4">
            <Input value={web} onChange={(e) => setWeb(e.target.value)} placeholder="empresa.es" autoFocus inputMode="url" autoCapitalize="none" className="rounded-xl" aria-label="Web del cliente" />
            {errorWeb && <p className="text-sm text-red-600">{errorWeb}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setEditando(null)}>
                Cancelar
              </Button>
              <Button type="submit" className="rounded-xl" disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Layout>
  )
}
