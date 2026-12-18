import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'
import Layout from '@/components/Layout'
import { useAuth } from '@/components/AuthContext'
import TutorialButton, { type TutorialStep } from '@/components/marketing/TutorialButton'
import NubeProyectos, { type ProyectoNube } from '@/components/retencion/NubeProyectos'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { ResumenProyecto } from '@/lib/retencion/resumen'

interface RetencionRow {
  id: string
  name: string
  empresa: string | null
  service_type: string
  setup_fee_eur: number | null
  monthly_fee_eur: number | null
  contact: { nombre: string | null; empresa: string | null } | null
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

const TUTORIAL: TutorialStep[] = [
  {
    title: 'La nube y los cables',
    body: (
      <>
        <p>La nube son los sistemas de Buffalo y de ella cuelga cada proyecto en producción. Debajo de la nube se lee cómo va todo.</p>
        <p>Cada cable lleva el color de su proyecto. La nube coge el color del que peor está.</p>
      </>
    ),
  },
  {
    title: 'Qué significa cada color',
    body: (
      <>
        <p><b>Hacer hoy</b> (rojo): hay una incidencia abierta, un ticket urgente, o la última revisión encontró algo grave.</p>
        <p><b>Por mejorar</b> (ámbar): tickets sin resolver, conversaciones mejorables, una conexión MCP con fallo o más de dos días sin revisar.</p>
        <p><b>Todo bien</b> (verde): nada abierto y la última revisión salió bien. <b>Sin revisar</b> (gris): no hay nada abierto, pero Vigilancia no ha podido comprobar las conversaciones.</p>
      </>
    ),
  },
  {
    title: 'Los datos de la caja',
    body: (
      <>
        <p><b>Última consulta</b>: cuándo habló con el sistema la última persona, según la última revisión de Vigilancia.</p>
        <p><b>Última revisión</b>: cuándo se revisó y cuántos contactos se leyeron del total.</p>
        <p><b>Incidencias</b> y <b>tickets</b> se cuentan en este momento. Pulsa una de esas filas para ir directo a ella.</p>
      </>
    ),
  },
  {
    title: 'Abrir un proyecto',
    body: <p>Pulsa en cualquier parte de la caja y se abre el proyecto entero: incidencias, tickets, sistema y MCP.</p>,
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
  const [editando, setEditando] = useState<ProyectoNube | null>(null)
  const [web, setWeb] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [errorWeb, setErrorWeb] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/retencion/proyectos')
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'No se han podido cargar los proyectos.')
      setRows(d.proyectos || [])
      setError('')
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

  const proyectos: ProyectoNube[] = rows.map((r) => ({
    id: r.id,
    titulo: r.empresa || r.contact?.empresa || r.contact?.nombre || r.name,
    proyecto: r.name,
    servicio: serviceLabel[r.service_type] || r.service_type,
    dominio: r.dominio,
    precio: isAdmin
      ? [r.setup_fee_eur != null && `${fmt(r.setup_fee_eur)} alta`, r.monthly_fee_eur != null && `${fmt(r.monthly_fee_eur)}/mes`].filter(Boolean).join(' · ') || null
      : null,
    resumen: r.resumen,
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
          <div className="flex flex-col items-center gap-16 pt-6" aria-label="Cargando proyectos">
            <div className="h-36 w-64 animate-pulse rounded-full bg-gray-200/70" />
            <div className="grid w-full gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-80 animate-pulse rounded-3xl bg-gray-200/60" />
              ))}
            </div>
          </div>
        ) : proyectos.length > 0 ? (
          <NubeProyectos
            proyectos={proyectos}
            acciones={tutorial}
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
