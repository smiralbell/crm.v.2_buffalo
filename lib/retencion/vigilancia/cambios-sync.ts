import { query } from '@/lib/db'
import { anotar } from '../registro/contexto'
import { registrarTrabajo } from '../registro/store'
import { tocaRastrear } from '@/lib/retencion/qa/auto'
import { makeRepoReader, mapLimit } from '@/lib/retencion/qa/repo-reader'
import { defaultRepo } from '@/lib/retencion/qa/spider'
import { getBrainRow } from '@/lib/retencion/qa/store'
import { buscarCarpetasCambios, elegirCarpetas, leerCambio, partirChangelog, type Cambio } from './cambios-repo'
import { ensureNormasTables } from './normas-store'
import { runUnify } from './normas-unify'

/**
 * Trae los cambios apuntados en el repositorio del proyecto como entrada de las normas. Se puede pedir a
 * mano o dejar que se revise cada día: lo nuevo pasa solo por el filtro y espera la decisión de una
 * persona. Solo lee el repositorio.
 */

export type BusquedaCambios = {
  at: string
  automatico: boolean
  /** Repositorio que se ha mirado */
  repo: string | null
  /** Carpetas (o archivo) de donde se han leído */
  carpetas: string[]
  /** Otras que también podrían serlo */
  otras: string[]
  /** Cambios que hay traídos en total */
  total: number
  /** Títulos de los que han entrado esta vez */
  nuevos: string[]
  actualizados: number
  error: string | null
}

export type CambiosRepo = {
  /** Repositorio del proyecto (el del cerebro) */
  repo: string | null
  /** Revisar cada día */
  auto: boolean
  hora: number
  /** Carpeta puesta a mano; null = se busca sola */
  carpeta: string | null
  /** Cambios traídos que todavía no han pasado por el filtro */
  pendientes: number
  ultimo: BusquedaCambios | null
}

/** Como mucho se traen estos (los de nombre más reciente). */
const MAX_CAMBIOS = 400
const MAX_TEXTO = 20_000

async function repoDelProyecto(proyectoId: string): Promise<{ source: string | null; branch: string | null }> {
  const row = await getBrainRow(proyectoId)
  return { source: row.repo_source || (await defaultRepo(proyectoId)), branch: row.repo_branch }
}

export async function getCambiosRepo(proyectoId: string): Promise<CambiosRepo> {
  await ensureNormasTables()
  const [cfg, pend, repo] = await Promise.all([
    query<{ auto: boolean; hora: number; carpeta: string | null; ultimo: BusquedaCambios | null }>(`SELECT auto, hora, carpeta, ultimo FROM retencion_norma_repo WHERE proyecto_id = $1`, [proyectoId]),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'repo' AND incluida AND filtrada_at IS NULL`, [proyectoId]),
    repoDelProyecto(proyectoId).catch(() => ({ source: null, branch: null })),
  ])
  const c = cfg.rows[0]
  return { repo: repo.source, auto: c?.auto ?? false, hora: c?.hora ?? 5, carpeta: c?.carpeta ?? null, pendientes: pend.rows[0]?.n ?? 0, ultimo: c?.ultimo ?? null }
}

export async function setCambiosRepo(proyectoId: string, input: { auto?: boolean; hora?: number; carpeta?: string | null }): Promise<void> {
  await ensureNormasTables()
  await query(`INSERT INTO retencion_norma_repo (proyecto_id) VALUES ($1) ON CONFLICT (proyecto_id) DO NOTHING`, [proyectoId])
  if (input.auto !== undefined) await query(`UPDATE retencion_norma_repo SET auto = $2 WHERE proyecto_id = $1`, [proyectoId, input.auto])
  if (input.hora !== undefined) await query(`UPDATE retencion_norma_repo SET hora = $2 WHERE proyecto_id = $1`, [proyectoId, input.hora])
  if (input.carpeta !== undefined) await query(`UPDATE retencion_norma_repo SET carpeta = $2 WHERE proyecto_id = $1`, [proyectoId, input.carpeta?.trim() || null])
}

/** Busca la carpeta de cambios y trae los que falten (o los que se hayan editado). Nunca lanza: el motivo queda apuntado. */
export async function buscarCambios(proyectoId: string, automatico = false): Promise<BusquedaCambios> {
  const titulo = `Buscar cambios en el repositorio · ${automatico ? 'revisión automática del día' : 'pedida a mano'}`
  return registrarTrabajo({ proyectoId, ambito: 'cambios', ejecucion: String(Date.now()), titulo, contenido: true }, () => traerCambios(proyectoId, automatico))
}

async function traerCambios(proyectoId: string, automatico: boolean): Promise<BusquedaCambios> {
  await ensureNormasTables()
  const res: BusquedaCambios = { at: new Date().toISOString(), automatico, repo: null, carpetas: [], otras: [], total: 0, nuevos: [], actualizados: 0, error: null }
  try {
    const [{ source, branch }, cfg] = await Promise.all([repoDelProyecto(proyectoId), getCambiosRepo(proyectoId)])
    if (!source) throw new Error('Este proyecto no tiene repositorio. Elígelo en Configurar → Cerebro.')
    res.repo = source
    const reader = await makeRepoReader(source, branch)
    anotar(`Repositorio: ${source}${branch ? ` (rama ${branch})` : ''} · ${cfg.carpeta ? `carpeta puesta a mano: ${cfg.carpeta}` : 'la carpeta se busca sola'}`)
    const files = await reader.listFiles()
    anotar(`El repositorio tiene ${files.length} archivos`)
    const elegidas = elegirCarpetas(files, cfg.carpeta)
    res.otras = buscarCarpetasCambios(files)
      .map((c) => c.ruta)
      .filter((r) => !elegidas.some((e) => e.ruta === r))
      .slice(0, 6)
    if (!elegidas.length) {
      throw new Error(
        cfg.carpeta
          ? `No existe «${cfg.carpeta}» en el repositorio, o no tiene textos. Corrige la carpeta o déjala vacía para buscarla sola.`
          : 'No he encontrado ninguna carpeta de cambios (cambios/, changelog/…) ni un CHANGELOG. Si se llama de otra forma, escríbela abajo.'
      )
    }
    res.carpetas = elegidas.map((e) => e.ruta)
    for (const e of elegidas) anotar(`Se lee ${e.tipo === 'carpeta' ? 'la carpeta' : 'el archivo'} ${e.ruta} (${e.cambios.length} archivos)`, 'ok')
    if (res.otras.length) anotar(`Otras que también podrían ser de cambios y NO se leen: ${res.otras.join(', ')}`)

    const { rows } = await query<{ ref: string; huella: string | null; texto: string }>(`SELECT ref, huella, texto FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'repo'`, [proyectoId])
    const antes = new Map(rows.map((r) => [r.ref, r]))
    const huellaDe = new Map(files.map((f) => [f.path.replace(/\\/g, '/'), f.sha || `t${f.size}`]))
    const nombre = (p: string) => p.split('/').pop() || p
    const archivos = elegidas
      .flatMap((e) => e.cambios.map((ruta) => ({ ruta, entero: e.tipo === 'carpeta' })))
      .sort((a, b) => nombre(b.ruta).localeCompare(nombre(a.ruta)))
      .slice(0, MAX_CAMBIOS)
      // Lo que no ha cambiado desde la última vez no se vuelve a descargar (en una carpeta local se lee siempre)
      .filter((a) => {
        if (reader.kind === 'local') return true
        const h = huellaDe.get(a.ruta)
        const guardadas = a.entero ? [antes.get(a.ruta)] : rows.filter((r) => r.ref.startsWith(`${a.ruta}#`))
        return !guardadas.length || guardadas.some((g) => !g || g.huella !== h)
      })

    anotar(`Ya había ${rows.length} cambios guardados · hay que descargar ${archivos.length} archivos nuevos o editados`)
    const leidos = await mapLimit(archivos, 4, async (a) => {
      const contenido = await reader.readFile(a.ruta)
      anotar(`Leído ${a.ruta} · ${contenido?.length ?? 0} caracteres`)
      if (!contenido?.trim()) return []
      const cambios: Cambio[] = a.entero ? [leerCambio(a.ruta, contenido)] : partirChangelog(a.ruta, contenido)
      return cambios.map((c) => ({ ...c, huella: huellaDe.get(a.ruta) || '' }))
    })

    for (const c of leidos.flat()) {
      const texto = c.texto.slice(0, MAX_TEXTO)
      const previo = antes.get(c.ref)
      await query(
        `INSERT INTO retencion_norma_fuentes (proyecto_id, tipo, ref, titulo, texto, huella, created_at)
         VALUES ($1, 'repo', $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()))
         ON CONFLICT (proyecto_id, tipo, ref) WHERE ref IS NOT NULL
         DO UPDATE SET titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, huella = EXCLUDED.huella,
           filtrada_at = CASE WHEN retencion_norma_fuentes.texto = EXCLUDED.texto THEN retencion_norma_fuentes.filtrada_at ELSE NULL END,
           updated_at = NOW()`,
        [proyectoId, c.ref, c.titulo, texto, c.huella, c.fecha ? `${c.fecha}T12:00:00Z` : null]
      )
      if (!previo) res.nuevos.push(c.titulo)
      else if (previo.texto !== texto) res.actualizados++
      anotar(`${!previo ? 'NUEVO' : previo.texto !== texto ? 'EDITADO' : 'Igual que antes'}: «${c.titulo}»${c.fecha ? ` (${c.fecha})` : ''}`)
    }
    const total = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'repo'`, [proyectoId])
    res.total = total.rows[0]?.n ?? 0
    anotar(`Resultado: ${res.nuevos.length} nuevos, ${res.actualizados} editados, ${res.total} en total`, 'ok')
  } catch (e) {
    res.error = e instanceof Error ? e.message : String(e)
    anotar(res.error, 'error')
  }
  res.nuevos = res.nuevos.slice(0, 20)
  await query(`INSERT INTO retencion_norma_repo (proyecto_id, ultimo) VALUES ($1, $2::jsonb) ON CONFLICT (proyecto_id) DO UPDATE SET ultimo = EXCLUDED.ultimo`, [proyectoId, JSON.stringify(res)])
  return res
}

let enMarcha = false

/** Lo llama el planificador cada minuto: un proyecto cada vez, una vez al día a su hora (Madrid). */
export async function runDueCambios(now = new Date()): Promise<void> {
  if (enMarcha) return
  enMarcha = true
  try {
    await ensureNormasTables()
    const { rows } = await query<{ proyecto_id: string; hora: number; last_auto_at: Date | null }>(`SELECT proyecto_id::text, hora, last_auto_at FROM retencion_norma_repo WHERE auto`)
    const toca = rows.find((r) => tocaRastrear(now, r.hora, r.last_auto_at))
    if (!toca) return
    await query(`UPDATE retencion_norma_repo SET last_auto_at = NOW() WHERE proyecto_id = $1`, [toca.proyecto_id])
    const r = await buscarCambios(toca.proyecto_id, true)
    // Si hay cambios sin filtrar, pasan por el filtro; nada se convierte en norma sin que alguien lo apruebe
    if (!r.error && (await getCambiosRepo(toca.proyecto_id)).pendientes > 0) await runUnify(toca.proyecto_id, 'cambios')
  } finally {
    enMarcha = false
  }
}
