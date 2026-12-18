import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, Globe, LifeBuoy, MessageCircle, Pencil, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { siglas } from '@/lib/retencion/marca'
import { haceCuanto, ORDEN_SALUD, SALUD_LABEL, textoUltimaConsulta, type ResumenProyecto, type Salud, type UltimaViva } from '@/lib/retencion/resumen'

export type ProyectoCaja = {
  id: string
  /** La empresa: así se reconoce al cliente */
  titulo: string
  proyecto: string
  servicio: string
  dominio: string | null
  /** Solo administradores */
  precio: string | null
  resumen: ResumenProyecto
  /** Lo que dice su MCP ahora mismo; sin definir mientras se le pregunta */
  ultima: UltimaViva | null | undefined
}

export const TONO: Record<Salud, { punto: string; pastilla: string }> = {
  bien: { punto: 'bg-emerald-500', pastilla: 'bg-emerald-50 text-emerald-700' },
  mejorar: { punto: 'bg-amber-500', pastilla: 'bg-amber-50 text-amber-700' },
  hoy: { punto: 'bg-red-500', pastilla: 'bg-red-50 text-red-700' },
  sin_datos: { punto: 'bg-gray-400', pastilla: 'bg-gray-100 text-gray-600' },
}

function Logo({ p }: { p: ProyectoCaja }) {
  const [lado, setLado] = useState(0)
  const [falla, setFalla] = useState(false)
  return (
    <span className="relative h-16 w-16 shrink-0">
      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/10">
        {/* Las siglas están hasta que llega el logo, y se quedan si la web no tiene */}
        {!lado && <span className="text-lg font-semibold tracking-tight text-gray-700">{siglas(p.titulo)}</span>}
        {p.dominio && !falla && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/retencion/proyectos/${p.id}/marca?d=${encodeURIComponent(p.dominio)}`}
            alt=""
            className={cn('object-contain', !lado && 'absolute opacity-0')}
            // Un icono pequeño no se estira: se vería borroso
            style={{ width: lado || 1, height: lado || 1 }}
            onLoad={(e) => setLado(Math.max(28, Math.min(48, e.currentTarget.naturalWidth || 48)))}
            onError={() => setFalla(true)}
          />
        )}
      </span>
      <span className={cn('absolute -bottom-1 -right-1 h-4 w-4 rounded-full ring-[3px] ring-white', TONO[p.resumen.salud].punto)} />
    </span>
  )
}

function Dato({ icono: Icono, nombre, valor, extra, href, alerta, ayuda, suave }: { icono: typeof Globe; nombre: string; valor: string; extra?: string; href?: string; alerta?: string; ayuda?: string; suave?: boolean }) {
  const dentro = (
    <>
      <Icono className={cn('h-4 w-4 shrink-0', alerta || 'text-gray-400')} />
      <span className="shrink-0 text-gray-500">{nombre}</span>
      <span className="ml-auto min-w-0 text-right leading-tight">
        <span className={cn(suave ? 'text-gray-400' : 'font-medium', !suave && (alerta || 'text-gray-900'))}>{valor}</span>
        {extra && <span className="text-gray-400"> · {extra}</span>}
      </span>
    </>
  )
  const clase = 'flex min-h-[38px] items-center gap-2 rounded-xl px-2.5 py-1 text-[13px]'
  return href ? (
    <Link href={href} title={ayuda} className={cn(clase, 'relative z-10 transition-colors hover:bg-gray-100')}>
      {dentro}
    </Link>
  ) : (
    <div className={clase}>{dentro}</div>
  )
}

function Caja({ p, onEditarWeb }: { p: ProyectoCaja; onEditarWeb?: (p: ProyectoCaja) => void }) {
  const r = p.resumen
  const url = `/retencion/proyectos/${p.id}`
  const resto = r.motivos.length - 1
  const ultima = textoUltimaConsulta(r.ultima_consulta, p.ultima)
  return (
    <article className="group relative flex h-full min-w-0 flex-col rounded-3xl bg-white p-4 pb-3 shadow-sm ring-1 ring-black/5 transition-shadow duration-200 hover:shadow-lg">
      <div className="flex items-start gap-3.5">
        {/* Con otra web se empieza de cero: logo nuevo */}
        <Logo key={p.dominio} p={p} />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[16px] font-semibold leading-snug text-gray-900">
            {/* El enlace cubre toda la caja: se pulse donde se pulse, abre el proyecto */}
            <Link href={url} className="after:absolute after:inset-0 after:rounded-3xl focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-emerald-500">
              {p.titulo}
            </Link>
          </h2>
          {p.proyecto !== p.titulo && <p className="mt-0.5 truncate text-[13px] text-gray-500" title={p.proyecto}>{p.proyecto}</p>}
          <div className="-ml-2 flex min-h-[32px] items-center text-[13px]">
            {p.dominio && (
              <a
                href={`https://${p.dominio}`}
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-10 inline-flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{p.dominio}</span>
              </a>
            )}
            {onEditarWeb && (
              <button
                type="button"
                onClick={() => onEditarWeb(p)}
                aria-label={p.dominio ? `Cambiar la web de ${p.titulo}` : `Añadir la web de ${p.titulo}`}
                className="relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                {p.dominio ? <Pencil className="h-3 w-3" /> : <><Globe className="h-3.5 w-3.5" /> Añadir web</>}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={cn('mt-3 rounded-2xl px-3.5 py-2.5', TONO[r.salud].pastilla)}>
        <p className="text-sm font-semibold">{SALUD_LABEL[r.salud]}</p>
        <p className="mt-0.5 text-[13px] leading-snug opacity-90">
          {r.motivos[0]}
          {resto > 0 && ` y ${resto} ${resto === 1 ? 'cosa' : 'cosas'} más`}
        </p>
      </div>

      <div className="mt-2">
        <Dato icono={MessageCircle} nombre="Última consulta" valor={ultima} suave={!r.ultima_consulta && !p.ultima?.at} />
        <Dato
          icono={ShieldCheck}
          nombre="Última revisión"
          valor={r.revision ? haceCuanto(r.revision.at) : 'ninguna'}
          extra={!r.revision ? undefined : r.revision.motivo ? 'no pudo contar' : r.revision.total != null ? `${r.revision.revisadas ?? 0} de ${r.revision.total}` : undefined}
          ayuda={r.revision?.motivo ?? undefined}
          href={`${url}?tab=sistema`}
        />
        <Dato icono={AlertTriangle} nombre="Incidencias abiertas" valor={String(r.incidencias ?? '—')} href={`${url}?tab=incidencias`} alerta={r.incidencias ? 'text-red-600' : undefined} />
        <Dato icono={LifeBuoy} nombre="Tickets sin resolver" valor={String(r.tickets ?? '—')} href={`${url}?tab=tickets`} alerta={r.tickets ? 'text-amber-600' : undefined} />
      </div>

      <div className="mt-auto flex items-center gap-2 border-t border-gray-100 px-2.5 pt-3 text-xs text-gray-500">
        <span className="min-w-0 truncate">{p.servicio}</span>
        {p.precio && <span className="ml-auto shrink-0 tabular-nums">{p.precio}</span>}
        <ChevronRight className={cn('h-4 w-4 shrink-0 text-gray-300 transition-transform group-hover:translate-x-0.5', !p.precio && 'ml-auto')} />
      </div>
    </article>
  )
}

/** Una caja por proyecto en producción, con su logo y cómo va hoy. Primero, los que necesitan algo. */
export default function CajasProyectos({ proyectos, onEditarWeb }: { proyectos: ProyectoCaja[]; onEditarWeb?: (p: ProyectoCaja) => void }) {
  const orden = [...proyectos].sort((a, b) => ORDEN_SALUD.indexOf(a.resumen.salud) - ORDEN_SALUD.indexOf(b.resumen.salud))
  return (
    <div className="grid gap-5 grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))]">
      {orden.map((p) => (
        <Caja key={p.id} p={p} onEditarWeb={onEditarWeb} />
      ))}
    </div>
  )
}
