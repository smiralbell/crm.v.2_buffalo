import { useEffect, useState } from 'react'
import { Filter, FolderSearch, Loader2 } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import type { CambiosRepo } from '@/lib/retencion/vigilancia/cambios-sync'
import CopiarRegistro from './CopiarRegistro'

const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const hora = (h: number) => `${String(h).padStart(2, '0')}:00`

/**
 * Configuración de la entrada «Repositorio»: buscar ahora, revisar cada día y, si la carpeta se llama
 * raro, decir cuál es. La lista de cambios traídos la pinta quien lo usa.
 */
export default function CambiosRepoSheet({
  proyectoId,
  cambios,
  isAdmin,
  busy,
  filtrando,
  post,
  onFiltrar,
}: {
  proyectoId: string
  cambios: CambiosRepo
  isAdmin: boolean
  busy: string | null
  filtrando: boolean
  post: (key: string, body: Record<string, unknown>) => Promise<boolean>
  onFiltrar: () => void
}) {
  const [carpeta, setCarpeta] = useState(cambios.carpeta || '')
  useEffect(() => setCarpeta(cambios.carpeta || ''), [cambios.carpeta])
  const u = cambios.ultimo
  const buscando = busy === 'buscar_cambios'
  const guardarCarpeta = async (v: string) => {
    setCarpeta(v)
    if (await post('config_cambios', { action: 'config_cambios', carpeta: v || null })) await post('buscar_cambios', { action: 'buscar_cambios' })
  }

  if (!cambios.repo) {
    return (
      <p className="rounded-2xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
        Este proyecto no tiene repositorio todavía. Elígelo en <b>Cerebro → Repositorio</b> y vuelve aquí.
      </p>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-medium text-gray-900">{cambios.repo}</span>
          {isAdmin && (
            <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={buscando} onClick={() => void post('buscar_cambios', { action: 'buscar_cambios' })}>
              {buscando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderSearch className="h-3.5 w-3.5" />}
              {buscando ? 'Buscando…' : 'Buscar cambios ahora'}
            </button>
          )}
        </div>
        {u ? (
          u.error ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
              {fecha(u.at)} · {u.error}
            </p>
          ) : (
            <p className="text-[13px] text-gray-600">
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />
              {fecha(u.at)}
              {u.automatico ? ' (solo)' : ''} · leído de <b className="text-gray-800">{u.carpetas.join(', ')}</b> ·{' '}
              {u.nuevos.length ? `${u.nuevos.length} ${u.nuevos.length === 1 ? 'cambio nuevo' : 'cambios nuevos'}` : 'nada nuevo'}
              {u.actualizados ? ` · ${u.actualizados} editados` : ''}
            </p>
          )
        ) : (
          <p className="text-[13px] text-gray-500">Todavía no se ha mirado. Busca la carpeta «cambios» (o como la hayan llamado).</p>
        )}
        {isAdmin && u && !buscando && <CopiarRegistro proyectoId={proyectoId} ambito="cambios" />}

        {isAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3">
            <button
              type="button"
              role="switch"
              aria-checked={cambios.auto}
              disabled={busy === 'config_cambios'}
              onClick={() => void post('config_cambios', { action: 'config_cambios', auto: !cambios.auto })}
              className="flex items-center gap-2.5 text-left"
            >
              <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${cambios.auto ? 'bg-emerald-500' : 'bg-gray-300'}`}>
                <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${cambios.auto ? 'translate-x-5' : ''}`} />
              </span>
              <span className="text-sm font-medium text-gray-900">Revisar cada día</span>
            </button>
            <label className="flex items-center gap-1.5 text-[13px] text-gray-500">
              a las
              <select
                value={cambios.hora}
                onChange={(e) => void post('config_cambios', { action: 'config_cambios', hora: Number(e.target.value) })}
                className="h-9 rounded-full border border-gray-200 bg-white px-3 text-sm text-gray-900"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {hora(h)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <p className="text-[12px] text-gray-400">
          {cambios.auto
            ? `Cada día a las ${hora(cambios.hora)} trae los cambios nuevos y los pasa por el filtro, que decide solo qué es norma. Si algo no está claro, te pregunta.`
            : 'Apagado: solo se trae lo nuevo cuando pulsas «Buscar cambios ahora».'}
        </p>
      </div>

      {isAdmin && (
        <div className={ws.field}>
          <label>Carpeta de cambios (déjala vacía para buscarla sola)</label>
          <div className="flex gap-2">
            <input value={carpeta} onChange={(e) => setCarpeta(e.target.value)} placeholder={u?.carpetas[0] || 'cambios'} className="min-w-0 flex-1" />
            {carpeta.trim() !== (cambios.carpeta || '') && (
              <button type="button" className={s.btn} disabled={busy === 'config_cambios' || buscando} onClick={() => void guardarCarpeta(carpeta.trim())}>
                Guardar
              </button>
            )}
          </div>
          {u && u.otras.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-gray-400">
              También podría ser:
              {u.otras.map((o) => (
                <button key={o} type="button" className={s.tag} onClick={() => void guardarCarpeta(o)}>
                  {o}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isAdmin && cambios.pendientes > 0 && (
        <button type="button" className={`${s.btn} ${s.btnDark} justify-center`} disabled={filtrando} onClick={onFiltrar}>
          {filtrando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
          Pasar {cambios.pendientes} {cambios.pendientes === 1 ? 'cambio nuevo' : 'cambios nuevos'} por el filtro
        </button>
      )}
    </>
  )
}
