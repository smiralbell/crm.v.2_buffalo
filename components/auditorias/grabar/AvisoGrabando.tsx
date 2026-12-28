import Link from 'next/link'
import { useRouter } from 'next/router'
import { reloj, useGrabador } from './useGrabador'

/** Al irse a otra página del CRM se sigue grabando: esta pastilla lo recuerda y lleva de vuelta a la sala. */
export default function AvisoGrabando() {
  const g = useGrabador()
  const { asPath } = useRouter()
  const ruta = `/leads/auditorias/${g.reunionId}`
  if (g.fase === 'parado' || g.fase === 'preparando' || asPath.startsWith(ruta)) return null
  return (
    <Link
      href={ruta}
      className="fixed bottom-24 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full bg-gray-900 px-4 py-2 text-sm text-white shadow-lg md:bottom-6"
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${g.fase === 'grabando' ? 'animate-pulse bg-red-500' : 'bg-amber-400'}`} />
      <span className="truncate">
        {g.fase === 'pausado' ? 'En pausa' : 'Grabando'}: {g.titulo}
      </span>
      <span className="tabular-nums">{reloj(g.ms)}</span>
    </Link>
  )
}
