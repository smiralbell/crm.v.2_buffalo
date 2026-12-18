import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, Globe, LifeBuoy, MessageCircle, Pencil, ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { siglas } from '@/lib/retencion/marca'
import { haceCuanto, ORDEN_SALUD, saludGeneral, SALUD_LABEL, type ResumenProyecto, type Salud } from '@/lib/retencion/resumen'
import css from './NubeProyectos.module.css'

export type ProyectoNube = {
  id: string
  /** La empresa: así se reconoce al cliente */
  titulo: string
  proyecto: string
  servicio: string
  dominio: string | null
  /** Solo administradores */
  precio: string | null
  resumen: ResumenProyecto
}

const TONO: Record<Salud, { trazo: string; punto: string; pastilla: string; aro: string }> = {
  bien: { trazo: '#10b981', punto: 'bg-emerald-500', pastilla: 'bg-emerald-50 text-emerald-700', aro: 'ring-emerald-200' },
  mejorar: { trazo: '#f59e0b', punto: 'bg-amber-500', pastilla: 'bg-amber-50 text-amber-700', aro: 'ring-amber-200' },
  hoy: { trazo: '#ef4444', punto: 'bg-red-500', pastilla: 'bg-red-50 text-red-700', aro: 'ring-red-200' },
  sin_datos: { trazo: '#9ca3af', punto: 'bg-gray-400', pastilla: 'bg-gray-100 text-gray-600', aro: 'ring-gray-200' },
}

const ALTO_CABLES = 84
const HUECO = 20

/** La nube con los servidores dentro; las luces llevan el color de cómo va todo. */
function Nube({ salud }: { salud: Salud }) {
  const color = TONO[salud].trazo
  return (
    <svg viewBox="0 0 300 176" className={cn('h-auto w-[230px] sm:w-[290px]', css.nube)} aria-hidden>
      <defs>
        <linearGradient id="nube-relleno" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e8f7f0" />
        </linearGradient>
        <filter id="nube-sombra" x="-20%" y="-20%" width="140%" height="160%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#064e3b" floodOpacity="0.14" />
        </filter>
      </defs>
      <path
        d="M76 150a44 44 0 0 1-6-87.6 62 62 0 0 1 117-19.2 48 48 0 0 1 61 43.4A32.500 32.500 0 0 1 240 150Z"
        fill="url(#nube-relleno)"
        stroke="#a7dcc5"
        strokeWidth="1.5"
        filter="url(#nube-sombra)"
      />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(98 ${62 + i * 25})`}>
          <rect width="104" height="20" rx="7" fill="#0f2e25" />
          <circle cx="13" cy="10" r="3.2" fill={color} className={css.luz} style={{ animationDelay: `${i * 0.5}s` }} />
          <circle cx="24" cy="10" r="3.2" fill="#6ee7b7" className={css.luz} style={{ animationDelay: `${0.8 + i * 0.4}s` }} />
          <rect x="48" y="8.500" width="44" height="3" rx="1.5" fill="#ffffff" opacity="0.28" />
        </g>
      ))}
    </svg>
  )
}

function Logo({ p }: { p: ProyectoNube }) {
  const [lado, setLado] = useState(0)
  const [falla, setFalla] = useState(false)
  const tono = TONO[p.resumen.salud]
  return (
    <span className="relative flex h-[92px] w-[92px] shrink-0 items-center justify-center">
      {p.resumen.salud === 'hoy' && <span className={cn('absolute inset-0 rounded-full bg-red-400', css.pulso)} />}
      <span className={cn('relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white shadow-lg shadow-gray-900/5 ring-4 transition-transform duration-200 group-hover:scale-105', tono.aro)}>
        {/* Las siglas están hasta que llega el logo, y se quedan si la web no tiene */}
        {!lado && <span className="text-2xl font-semibold tracking-tight text-gray-700">{siglas(p.titulo)}</span>}
        {p.dominio && !falla && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/retencion/proyectos/${p.id}/marca?d=${encodeURIComponent(p.dominio)}`}
            alt=""
            className={cn('object-contain', !lado && 'absolute opacity-0')}
            // Un icono pequeño no se estira: se vería borroso
            style={{ width: lado || 1, height: lado || 1 }}
            onLoad={(e) => setLado(Math.max(28, Math.min(56, e.currentTarget.naturalWidth || 56)))}
            onError={() => setFalla(true)}
          />
        )}
      </span>
      <span className={cn('absolute bottom-1 right-1 h-5 w-5 rounded-full ring-4 ring-white', tono.punto)} />
    </span>
  )
}

function Dato({ icono: Icono, nombre, valor, extra, href, alerta }: { icono: typeof Globe; nombre: string; valor: string; extra?: string; href?: string; alerta?: string }) {
  const dentro = (
    <>
      <Icono className={cn('h-4 w-4 shrink-0', alerta || 'text-gray-400')} />
      <span className="text-gray-500">{nombre}</span>
      <span className="ml-auto min-w-0 truncate text-right">
        <span className={cn('font-medium', alerta || 'text-gray-900')}>{valor}</span>
        {extra && <span className="text-gray-400"> · {extra}</span>}
      </span>
    </>
  )
  const clase = 'flex min-h-[38px] items-center gap-2 rounded-xl px-2.5 text-[13px]'
  return href ? (
    <Link href={href} className={cn(clase, 'relative z-10 transition-colors hover:bg-gray-100')}>
      {dentro}
    </Link>
  ) : (
    <div className={clase}>{dentro}</div>
  )
}

function Proyecto({ p, onEditarWeb }: { p: ProyectoNube; onEditarWeb?: (p: ProyectoNube) => void }) {
  const r = p.resumen
  const url = `/retencion/proyectos/${p.id}`
  const resto = r.motivos.length - 1
  return (
    <article className="group relative flex h-full flex-col items-center">
      {/* Con otra web se empieza de cero: logo nuevo */}
      <Logo key={p.dominio} p={p} />
      <div className="-mt-9 flex w-full flex-1 flex-col rounded-3xl bg-white px-4 pb-3 pt-12 shadow-sm ring-1 ring-black/5 transition-shadow duration-200 group-hover:shadow-lg">
        <div className="text-center">
          <h2 className="text-[16px] font-semibold leading-snug text-gray-900">
            {/* El enlace cubre toda la caja: se pulse donde se pulse, abre el proyecto */}
            <Link href={url} title={p.proyecto} className="after:absolute after:inset-0 after:rounded-3xl focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-emerald-500">
              {p.titulo}
            </Link>
          </h2>
          <div className="mt-1 flex min-h-[32px] items-center justify-center gap-0.5 text-[13px]">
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
                className="relative z-10 inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
              >
                {p.dominio ? <Pencil className="h-3 w-3" /> : <><Globe className="h-3.5 w-3.5" /> Añadir web</>}
              </button>
            )}
          </div>
        </div>

        <div className={cn('mt-2 rounded-2xl px-3 py-2.5 text-center', TONO[r.salud].pastilla)}>
          <p className="text-sm font-semibold">{SALUD_LABEL[r.salud]}</p>
          <p className="mt-0.5 text-[13px] leading-snug opacity-90">
            {r.motivos[0]}
            {resto > 0 && ` y ${resto} ${resto === 1 ? 'cosa' : 'cosas'} más`}
          </p>
        </div>

        <div className="mt-2">
          <Dato icono={MessageCircle} nombre="Última consulta" valor={r.ultima_consulta ? haceCuanto(r.ultima_consulta) : 'sin datos'} />
          <Dato
            icono={ShieldCheck}
            nombre="Última revisión"
            valor={r.revision ? haceCuanto(r.revision.at) : 'ninguna'}
            extra={r.revision?.total != null ? `${r.revision.revisadas ?? 0} de ${r.revision.total}` : undefined}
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
      </div>
    </article>
  )
}

function frase(lista: ProyectoNube[]): string {
  const hoy = lista.filter((p) => p.resumen.salud === 'hoy').length
  const mejorar = lista.filter((p) => p.resumen.salud === 'mejorar').length
  const sin = lista.filter((p) => p.resumen.salud === 'sin_datos').length
  if (hoy) return `${hoy} ${hoy === 1 ? 'necesita' : 'necesitan'} algo hoy`
  if (mejorar) return `${mejorar} por mejorar`
  if (sin) return `${sin} sin revisar`
  return 'todo bien'
}

/** La nube de Buffalo arriba y, colgando de ella, cada proyecto en producción con su resumen. */
export default function NubeProyectos({ proyectos: sinOrden, acciones, onEditarWeb }: { proyectos: ProyectoNube[]; acciones?: ReactNode; onEditarWeb?: (p: ProyectoNube) => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [ancho, setAncho] = useState(0)
  useEffect(() => {
    const el = caja.current
    if (!el) return
    const medir = () => setAncho(el.clientWidth)
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Primero, los que necesitan algo
  const proyectos = [...sinOrden].sort((a, b) => ORDEN_SALUD.indexOf(a.resumen.salud) - ORDEN_SALUD.indexOf(b.resumen.salud))
  const n = proyectos.length
  const columnas = Math.max(1, Math.min(n, Math.floor((ancho + HUECO) / (290 + HUECO))))
  // En pantallas muy anchas las cajas no se estiran sin fin: se quedan centradas
  const anchoCol = Math.min(460, (ancho - HUECO * (columnas - 1)) / columnas)
  const anchoRejilla = anchoCol * columnas + HUECO * (columnas - 1)
  const centro = (i: number) => (ancho - anchoRejilla) / 2 + anchoCol / 2 + i * (anchoCol + HUECO)
  const general = saludGeneral(proyectos.map((p) => p.resumen.salud))

  return (
    <div className="relative">
      {acciones && <div className="absolute right-0 top-0 z-10">{acciones}</div>}
      <div className="flex flex-col items-center pt-2">
        <Nube salud={general} />
        <p className="relative -mt-2 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-gray-900 shadow-sm ring-1 ring-black/5">
          <span className={cn('h-2.5 w-2.5 rounded-full', TONO[general].punto)} />
          {n} {n === 1 ? 'proyecto' : 'proyectos'} en marcha
          <span className="font-normal text-gray-500">· {frase(proyectos)}</span>
        </p>
      </div>

      <div ref={caja}>
        {ancho > 0 && (
          <>
            <svg width={ancho} height={ALTO_CABLES} className="block" aria-hidden>
              {proyectos.slice(0, columnas).map((p, i) => {
                const x = centro(i)
                const d = `M${ancho / 2} 0C${ancho / 2} ${ALTO_CABLES * 0.7} ${x} ${ALTO_CABLES * 0.25} ${x} ${ALTO_CABLES}`
                return (
                  <g key={p.id} fill="none">
                    <path d={d} stroke={TONO[p.resumen.salud].trazo} strokeOpacity="0.18" strokeWidth="6" strokeLinecap="round" />
                    <path d={d} stroke={TONO[p.resumen.salud].trazo} strokeWidth="2.5" className={css.cable} />
                  </g>
                )
              })}
            </svg>
            <div className="mx-auto grid" style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))`, columnGap: HUECO, width: anchoRejilla }}>
              {proyectos.map((p, i) => (
                <div key={p.id} className="flex min-w-0 flex-col">
                  {i >= columnas && (
                    <svg width="8" height="40" className="mx-auto block shrink-0" aria-hidden>
                      <path d="M4 0V40" stroke={TONO[p.resumen.salud].trazo} strokeWidth="2.5" className={css.cable} />
                    </svg>
                  )}
                  <Proyecto p={p} onEditarWeb={onEditarWeb} />
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
