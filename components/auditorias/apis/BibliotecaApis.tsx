import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/router'
import { Loader2, Plug, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { API_LABEL, vigente, type ApiGuardada, type InvestigacionApi } from '@/lib/auditoria/apis'
import Panel from '../Panel'
import { mensajeDe, pedir } from '../pedir'
import { TutorialApis } from '../tutoriales'
import ApiDetalle from './ApiDetalle'
import InvestigarApiDialog, { type PartidaApi } from './InvestigarApiDialog'

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Todo lo investigado sobre APIs, para no buscar dos veces lo mismo. */
export default function BibliotecaApis() {
  const router = useRouter()
  const [apis, setApis] = useState<ApiGuardada[] | null>(null)
  const [error, setError] = useState('')
  const [busca, setBusca] = useState('')
  const [api, setApi] = useState<InvestigacionApi['api'] | ''>('')
  const [nueva, setNueva] = useState<PartidaApi | null>(null)
  const abierta = typeof router.query.id === 'string' ? router.query.id : null
  const abrir = (id: string | null) => void router.replace({ pathname: '/leads/apis', query: id ? { id } : {} }, undefined, { shallow: true })

  const cargar = useCallback(async () => {
    try {
      setApis((await pedir<{ apis: ApiGuardada[] }>('/api/apis')).apis)
      setError('')
    } catch (e) {
      setError(mensajeDe(e))
    }
  }, [])
  const enMarcha = Boolean(apis?.some((a) => a.estado === 'en_marcha'))
  useEffect(() => {
    void cargar()
    const t = window.setInterval(() => void cargar(), enMarcha ? 5000 : 60_000)
    return () => window.clearInterval(t)
  }, [cargar, enMarcha])

  const filas = useMemo(() => {
    const q = sinTildes(busca.trim())
    return (apis ?? []).filter((a) => (!api || a.datos?.api === api) && (!q || sinTildes(`${a.programa} ${a.datos?.fabricante ?? ''} ${a.datos?.resumen ?? ''}`).includes(q)))
  }, [apis, busca, api])
  const detalle = apis?.find((a) => a.id === abierta) ?? null

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar programa" aria-label="Buscar programa" className="h-9 rounded-full pl-9" />
        </div>
        <select aria-label="Tipo de API" value={api} onChange={(e) => setApi(e.target.value as typeof api)} className="hidden h-9 rounded-full bg-white px-3 text-sm text-gray-700 ring-1 ring-black/10 sm:block">
          <option value="">Todas</option>
          {Object.entries(API_LABEL).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
        <div className="hidden flex-1 sm:block" />
        <TutorialApis />
        <Button size="sm" className="shrink-0 rounded-xl" onClick={() => setNueva({})}>
          <Plus className="h-4 w-4 sm:mr-1.5" />
          <span className="sr-only sm:not-sr-only">Investigar API</span>
        </Button>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!apis && !error && <div className="h-40 animate-pulse rounded-2xl bg-white ring-1 ring-black/5" />}
      {apis && !filas.length && (
        <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-black/5">
          <Plug className="mx-auto h-6 w-6 text-gray-400" />
          <p className="mt-3 text-sm font-medium text-gray-900">{busca || api ? 'Nada con esos filtros' : 'Todavía no se ha investigado ninguna API'}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">Pon el nombre de un programa y qué hay que poder hacer con él. Lo que se encuentre queda aquí para la próxima vez.</p>
        </div>
      )}
      {filas.length > 0 && (
        <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          {filas.map((a) => (
            <li key={a.id}>
              <button onClick={() => abrir(a.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-gray-50 sm:px-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Plug className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-gray-900">{a.programa}</span>
                  <span className="block truncate text-xs text-gray-500">{a.datos?.resumen || a.pedidas.join(', ') || 'Sin datos todavía'}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-gray-600">
                  {a.estado === 'en_marcha' ? <Loader2 className="ml-auto h-4 w-4 animate-spin" aria-label="Investigando" /> : a.datos ? API_LABEL[a.datos.api].replace('API con acceso', 'Acceso').replace('API ', '').replace(/^./, (c) => c.toUpperCase()) : 'Ha fallado'}
                  {a.datos && !vigente(a) && <span className="block text-amber-700">Por comprobar</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Panel abierto={Boolean(detalle)} onCerrar={() => abrir(null)} titulo={detalle?.programa ?? ''} ancho="sm:max-w-2xl">
        {detalle && <ApiDetalle a={detalle} onCambio={(a) => setApis((xs) => (xs ?? []).map((x) => (x.id === a.id ? a : x)))} />}
      </Panel>
      <InvestigarApiDialog
        partida={nueva}
        onCerrar={() => setNueva(null)}
        onLanzada={({ api: a }) => {
          setNueva(null)
          setApis((xs) => [a, ...(xs ?? []).filter((x) => x.id !== a.id)])
          abrir(a.id)
        }}
      />
    </div>
  )
}
