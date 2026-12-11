import { createHash } from 'crypto'
import { query } from '@/lib/db'
import { collectCrmKnowledge } from '@/lib/retencion/knowledge/collect-crm'
import { connectionForRow } from '@/lib/retencion/mcp/api'
import { describeBlocked } from '../mcp/readonly'
import { anotar, conRegistro, tardo } from '../registro/contexto'
import { callMcpTool, inspectMcp } from '@/lib/retencion/mcp/client'
import { listMcpServers } from '@/lib/retencion/mcp/store'
import {
  SYNTH_SYSTEM_PROMPT,
  buildBrain,
  chunkSources,
  contarVerificacion,
  extractJson,
  identidadComoFrases,
  mergeFacts,
  ordenarPorModulo,
  synthInput,
  upgradeBrain,
  verifyFacts,
  type SourceBlock,
} from './brain-format'
import { cerrarHuecos, quitarHuecosContestados } from './huecos'
import { unirRepetidos } from './repetidos'
import { avisarNormasDesactualizadas, cerrarAvisosAbiertos } from './norma-avisos'
import { etiquetasDe, extraerTrozo } from './extract'
import { changedBlocks, emptyState, factsOrNull, parseState, pruneFacts, repoRef, type SpiderState } from './incremental'
import { charsToTokens, estimateCost, modelPricing, qaChat, qaModel, type ChatUsage } from './llm'
import { SpiderLog } from './log'
import { PERSONAL, elegirHerramientasMcp, requiredArgs } from './mcp-pick'
import { cerebroParaExamen, examinarCerebro, generarPreguntas } from './prueba'
import { ragDeProyecto } from './rag'
import { makeRepoReader, mapLimit, repoMaxChars, selectRepoFiles, visibleTree, type RepoDiff, type RepoFile, type RepoReader } from './repo-reader'
import {
  addInbox,
  claimSpiderRun,
  finishSpider,
  finishSpiderUnchanged,
  getBrainRow,
  heartbeatSpider,
  listBrainDocs,
  listBrainDocsContent,
  listNormas,
  listPreguntas,
  markSpiderStopped,
  quitarPropuestasViejas,
  replaceAutoPreguntas,
  saveBrainPrueba,
  saveSpiderProgress,
  setAutoResult,
  type BrainDoc,
} from './store'
import { computeProgress, initialPhases, type Brain, type BrainEstimate, type BrainFacts, type BrainPhase, type BrainPhaseId, type BrainUsage, type Cobertura, type PruebaResultado } from './types'

/**
 * La araña: recorre CRM, repositorio y MCP del proyecto, lee TODO por trozos con un modelo barato y
 * construye el cerebro sin perder detalle. Después cierra huecos, comprueba que lo que dice está en las
 * fuentes y se examina con preguntas. Guarda el progreso (0–100) por fases, el registro de cada nodo y el
 * coste real de la IA.
 */

/** Trozo de fuentes por llamada (~40.000 tokens): cabe de sobra y no se pierde nada. */
export const CHUNK_CHARS = 140_000
const EXTRACT_PARALLEL = 3
const MCP_CALL_CHARS = 40_000
const MCP_MAX_CALLS = 30
/** Primera pasada: herramientas de descripción del sistema que no piden argumentos. */
const DISCOVERY = /(resumen|summary|estado|status|listar_agentes|agentes|ver_agente_voz|listar_docs|ver_guia|guia|herramientas|tools|descripcion)/i
/** Segunda pasada (con un argumento): solo herramientas de configuración, nunca de clientes. */
const DETAIL_TOOLS = /(agente|agent|prompt|herramient|tool|descripcion|guia|voz)/i
/** Cada cuánto late el rastreo mientras la IA piensa (y se entera de si lo han parado). */
const LATIDO_MS = 10_000

/** Se lanza cuando se pide parar el rastreo; nunca se trata como un error. */
export class SpiderStopped extends Error {
  constructor(public phases: BrainPhase[]) {
    super('Rastreo parado')
  }
}

class Progress {
  phases: BrainPhase[] = initialPhases()
  current: BrainPhaseId | null = null
  fraction = 0
  stop = false
  /** Lo gastado hasta ahora: se guarda con cada latido para verlo en directo. */
  usage: (() => BrainUsage) | null = null
  private last = 0
  private ac = new AbortController()
  private timer: ReturnType<typeof setInterval>

  constructor(
    private proyectoId: string,
    private seq: number,
    private log: SpiderLog
  ) {
    // Mientras la IA piensa no hay pasos; el latido mantiene vivo el rastreo y deja ver una orden de parar.
    this.timer = setInterval(() => {
      void heartbeatSpider(proyectoId, seq, this.usage?.())
        .then((parar) => parar && this.parar())
        .catch(() => undefined)
    }, LATIDO_MS)
    this.timer.unref?.()
  }

  /** Para cancelar la llamada a la IA que esté en curso. */
  get signal(): AbortSignal {
    return this.ac.signal
  }

  close() {
    clearInterval(this.timer)
  }

  private parar() {
    this.stop = true
    this.ac.abort()
  }

  private parado(): SpiderStopped {
    // Se paró el rastreo, no la fuente: la fase queda sin leer, no en error.
    if (this.current) this.set(this.current, { status: 'pending', detail: '' })
    return new SpiderStopped(this.phases)
  }

  /** En los `catch` de cada fase: una parada (o la cancelación de la IA) se deja pasar hacia arriba. */
  rethrowStop = (e: unknown): void => {
    if (e instanceof SpiderStopped) throw e
    if (this.stop || this.ac.signal.aborted) throw this.parado()
  }

  async start(id: BrainPhaseId, detail: string) {
    this.current = id
    this.fraction = 0
    this.set(id, { status: 'running', detail })
    this.log.info(id, detail)
    await this.flush(true)
  }
  async step(fraction: number, detail?: string) {
    this.fraction = fraction
    if (detail && this.current) this.set(this.current, { detail })
    await this.flush(false)
  }
  async end(id: BrainPhaseId, status: 'done' | 'skipped' | 'error', detail: string) {
    this.set(id, { status, detail })
    if (this.current === id) this.current = null
    if (status === 'error') this.log.error(id, detail)
    else if (status === 'done') this.log.ok(id, detail)
    else this.log.info(id, detail)
    await this.flush(true)
  }
  private set(id: BrainPhaseId, patch: Partial<BrainPhase>) {
    this.phases = this.phases.map((p) => (p.id === id ? { ...p, ...patch } : p))
  }
  async flush(force: boolean) {
    if (this.stop) throw this.parado()
    const now = Date.now()
    if (!force && now - this.last < 700) return
    this.last = now
    const parar = await saveSpiderProgress(this.proyectoId, this.seq, computeProgress(this.phases, this.current, this.fraction), this.phases, this.usage?.())
    if (parar) {
      this.parar()
      throw this.parado()
    }
  }
}

class UsageMeter {
  u: BrainUsage
  constructor(model: string) {
    this.u = { model, tokens_in: 0, tokens_out: 0, cost_usd: 0, calls: 0 }
  }
  add = (x: ChatUsage) => {
    this.u.tokens_in += x.tokens_in
    this.u.tokens_out += x.tokens_out
    this.u.calls++
    this.u.cost_usd = this.u.cost_usd == null || x.cost_usd == null ? null : this.u.cost_usd + x.cost_usd
  }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** «12 agentes, 5 herramientas…»: cuánto ha salido de cada cosa. */
function contarHechos(facts: BrainFacts | null | undefined): string {
  const partes = Object.entries(facts ?? {})
    .filter(([, v]) => Array.isArray(v) && v.length)
    .map(([k, v]) => `${(v as unknown[]).length} ${k.replace(/_/g, ' ')}`)
  return partes.join(', ') || 'nada'
}

/** Lo que ha quedado en el cerebro, por apartados y con sus nombres. */
function anotarCerebro(b: Brain) {
  anotar(`Resumen que ha escrito: ${b.resumen || '(vacío)'}`)
  const apartados = ['entradas', 'agentes', 'herramientas', 'flujos', 'modelos', 'integraciones', 'modos', 'conocimiento'] as const
  for (const k of apartados) {
    const lista = b[k] ?? []
    anotar(`${k} (${lista.length})${lista.length ? `: ${lista.map((x) => x.nombre).join(' · ')}` : ''}`, lista.length ? 'info' : 'aviso')
  }
}

/**
 * La fase «prueba»: examina el cerebro con las preguntas de control y pone la nota. Se hace en CADA
 * rastreo, haya cambios o no. `renovar` vuelve a escribir las preguntas automáticas desde los documentos
 * (las escritas a mano no se tocan). Devuelve null si no se pudo examinar.
 */
async function examinar(args: {
  proyectoId: string
  brain: Brain
  anterior?: number | null
  renovar: boolean
  fuentes: () => Promise<BrainDoc[]>
  pr: Progress
  meter: UsageMeter
  log: SpiderLog
}): Promise<PruebaResultado | null> {
  const { proyectoId, brain, pr, meter, log } = args
  await pr.start('prueba', 'Preparando las preguntas')
  try {
    let preguntas = await listPreguntas(proyectoId)
    if (args.renovar || !preguntas.some((p) => p.origen === 'auto')) {
      await pr.step(0.05, 'Escribiendo preguntas de control a partir de los documentos')
      const docs = await args.fuentes()
      const nuevas = await generarPreguntas({ docs: docs.map((d) => ({ ruta: d.ruta, contenido: d.contenido })), signal: pr.signal, onUsage: meter.add })
      if (nuevas.length || args.renovar) {
        await replaceAutoPreguntas(proyectoId, nuevas)
        preguntas = await listPreguntas(proyectoId)
      }
      if (nuevas.length) log.info('prueba', `${nuevas.length} preguntas de control, cada una con una frase de la fuente que la respalda`)
      else log.aviso('prueba', 'No se pudieron preparar preguntas automáticas.')
    } else log.info('prueba', 'Se usan las preguntas que ya había')
    if (!preguntas.length) {
      await pr.end('prueba', 'skipped', 'Sin preguntas todavía: añade alguna a mano')
      return null
    }
    log.info('prueba', `Examen con ${preguntas.length} preguntas: ${preguntas.filter((p) => p.origen === 'auto').length} automáticas y ${preguntas.filter((p) => p.origen !== 'auto').length} escritas a mano`)
    const rag = await ragDeProyecto(proyectoId).catch(() => null)
    if (rag) log.info('prueba', `El examen también pregunta a su base de conocimiento (${rag.herramienta})`)
    else log.aviso('prueba', 'El examen se hace SIN base de conocimiento: ningún MCP del proyecto deja preguntarle')
    const res = await examinarCerebro({
      rag,
      brain,
      preguntas,
      anterior: args.anterior !== undefined ? args.anterior : (brain.prueba?.nota ?? null),
      signal: pr.signal,
      onUsage: meter.add,
      onStep: (h, t) => pr.step(0.1 + (h / t) * 0.9, `Pregunta ${h} de ${t}`),
    })
    if (res.rag) log.info('prueba', `La base de conocimiento ha contestado ${res.rag.contestadas} de ${res.rag.consultas} preguntas`)
    await pr.end('prueba', 'done', `Nota ${res.nota}/100 · ${res.aciertos} bien, ${res.parciales} a medias, ${res.fallos} mal${res.anterior != null ? ` (antes ${res.anterior})` : ''}`)
    return res
  } catch (e) {
    pr.rethrowStop(e)
    await pr.end('prueba', 'error', errMsg(e))
    return null
  }
}

export type SpiderMode = 'auto' | 'completo'
export type SpiderTrigger = 'manual' | 'auto'

const CRM_LABEL = 'CRM · proyecto, cliente, onboarding, tareas y tickets'

/** Lanza el rastreo en segundo plano («auto»: solo lo nuevo si ya hay cerebro). Devuelve false si ya había uno en marcha. */
export async function startSpider(proyectoId: string, mode: SpiderMode = 'auto', trigger: SpiderTrigger = 'manual'): Promise<boolean> {
  const seq = await claimSpiderRun(proyectoId, trigger)
  if (seq == null) return false
  const resultado = async (texto: string) => {
    if (trigger === 'auto') await setAutoResult(proyectoId, texto).catch(() => undefined)
  }
  void runSpider(proyectoId, mode, seq, trigger)
    .then((texto) => resultado(texto))
    .catch(async (e) => {
      const log = new SpiderLog(proyectoId, seq)
      if (e instanceof SpiderStopped) {
        log.aviso('general', 'Rastreo parado. El cerebro anterior sigue como estaba.')
        await log.flush()
        await markSpiderStopped(proyectoId, seq, e.phases).catch(() => undefined)
        await resultado('Parado')
        return
      }
      console.warn('[retencion-qa] rastreo', errMsg(e))
      log.error('general', `El rastreo falló: ${errMsg(e)}`)
      await log.flush()
      await finishSpider(proyectoId, seq, { ok: false, error: errMsg(e), phases: initialPhases() }).catch(() => undefined)
      await resultado(`Error: ${errMsg(e)}`)
    })
  return true
}

/** Repositorio apuntado en Gestión de proyecto, si lo hay. */
export async function defaultRepo(proyectoId: string): Promise<string | null> {
  try {
    const { rows } = await query<{ repo_url: string | null }>(`SELECT repo_url FROM project_dev_onboarding WHERE project_id = $1`, [proyectoId])
    return rows[0]?.repo_url?.trim() || null
  } catch {
    return null
  }
}

/* ───────────── fuentes ───────────── */

type Collected = { blocks: SourceBlock[]; docs: BrainDoc[] }
type Paso = (fraction: number, detail: string) => Promise<void>

const RECORTADO = '…[recortado]'

type LecturaRepo = Collected & {
  /** Archivos leídos de verdad. */
  read: number
  total: number
  legibles: number
  fuera: number
  recortados: number
  /** Archivos que no se pudieron leer (`dueño/repo/ruta`), tras reintentar. */
  fallidos: string[]
  label: string
}

/** Lee los archivos de una lista, de 8 en 8. Un archivo que falla no tumba el resto: se anota y se sigue. */
async function leerArchivos(
  reader: RepoReader,
  paths: string[],
  onStep: Paso,
  log: SpiderLog,
  rethrowStop: (e: unknown) => void,
  verbo: string
): Promise<{ textos: (string | null)[]; fallidos: string[] }> {
  let hechos = 0
  const fallidos: string[] = []
  const textos = await mapLimit(paths, 8, async (p) => {
    let t: string | null = null
    try {
      t = await reader.readFile(p)
      log.info('repo', t ? `Leído ${p} · ${t.length} caracteres${t.endsWith(RECORTADO) ? ' (recortado por ser enorme)' : ''}` : `${p}: vacío o ya no existe`)
    } catch (e) {
      rethrowStop(e)
      fallidos.push(`${reader.label}/${p}`)
      log.aviso('repo', `No se pudo leer ${p}: ${errMsg(e)}`)
    }
    hechos++
    await onStep(hechos / Math.max(1, paths.length), `${verbo} ${p}`)
    if (hechos % 20 === 0 || hechos === paths.length) log.progreso('repo', `${verbo.replace(/^Leyendo/, 'Leídos')} ${hechos} de ${paths.length} archivos`)
    return t
  })
  return { textos, fallidos }
}

async function collectRepo(
  reader: RepoReader,
  all: RepoFile[],
  onStep: Paso,
  log: SpiderLog,
  rethrowStop: (e: unknown) => void
): Promise<LecturaRepo> {
  const picked: RepoFile[] = []
  const legibles = selectRepoFiles(all)
  const tope = repoMaxChars()
  let budget = 0
  const dejados: string[] = []
  for (const f of legibles) {
    if (budget + f.size > tope) {
      dejados.push(f.path)
      continue
    }
    picked.push(f)
    budget += f.size
  }
  const fuera = dejados.length
  log.info('repo', `Se van a leer ${picked.length} archivos (unos ${Math.round(budget / 1000)} mil caracteres; el tope es ${Math.round(tope / 1000)} mil)`)
  if (fuera) log.aviso('repo', `${fuera} archivos se quedan fuera por el tope: ${dejados.slice(0, 80).join(', ')}${fuera > 80 ? '…' : ''}`)
  const tree = visibleTree(all.map((f) => f.path)).join('\n')
  const blocks: SourceBlock[] = [{ label: `${reader.label} · árbol de archivos`, text: tree }]
  const docs: BrainDoc[] = []
  const { textos, fallidos } = await leerArchivos(reader, picked.map((f) => f.path), onStep, log, rethrowStop, 'Leyendo')
  let recortados = 0
  picked.forEach((f, i) => {
    const text = textos[i]
    if (!text) return
    if (text.endsWith(RECORTADO)) recortados++
    blocks.push({ label: `${reader.label}/${f.path}`, text })
    docs.push({ fuente: 'repositorio', ruta: f.path, contenido: text })
  })
  return { blocks, docs, read: docs.length, total: all.length, legibles: legibles.length, fuera, recortados, fallidos, label: reader.label }
}

/** Qué se leyó del repositorio y por qué se saltó el resto. */
export function repoDetail(r: { read: number; total: number; legibles: number; fuera: number; recortados?: number; fallidos?: string[] }): string {
  const parts = [`${r.read} de ${r.legibles} archivos de texto leídos`]
  const noTexto = r.total - r.legibles
  if (noTexto > 0) parts.push(`${noTexto} sin leer por ser imágenes, binarios, dependencias, tests o bloqueos`)
  if (r.fuera > 0) parts.push(`${r.fuera} fuera por el tope de tamaño`)
  if (r.recortados) parts.push(`${r.recortados} recortados por ser enormes`)
  if (r.fallidos?.length) parts.push(`${r.fallidos.length} sin poder leer (se reintentan en el próximo rastreo)`)
  return parts.join(' · ')
}

/** Valores para el único argumento de una herramienta, sacados de lo que ya devolvieron otras. */
export function argCandidates(param: string, outputs: string[], max = 15): string[] {
  const keys = [param, `${param}_id`, 'id', 'nombre', 'name', 'agent_id']
  const found: string[] = []
  for (const out of outputs) {
    for (const k of keys) {
      const re = new RegExp(`"${k}"\\s*:\\s*"([^"\\n]{1,120})"`, 'g')
      let m: RegExpExecArray | null
      while ((m = re.exec(out)) && found.length < max) {
        if (!found.includes(m[1])) found.push(m[1])
      }
    }
  }
  return found.slice(0, max)
}

type LecturaMcp = Collected & { servers: number; calls: number; fallidas: number; servidoresFallidos: string[] }

async function collectMcp(
  proyectoId: string,
  onStep: Paso,
  log: SpiderLog,
  pr: Progress,
  meter: UsageMeter
): Promise<LecturaMcp | null> {
  const todos = await listMcpServers(proyectoId)
  const servers = todos.filter((s) => s.estado === 'conectado')
  for (const s of todos.filter((x) => x.estado !== 'conectado')) log.aviso('mcp', `${s.nombre} NO se usa porque su estado es «${s.estado}». Revísalo en la pestaña MCP del proyecto.`)
  if (!servers.length) return null
  const blocks: SourceBlock[] = []
  const docs: BrainDoc[] = []
  const servidoresFallidos: string[] = []
  let calls = 0
  let fallidas = 0
  for (let i = 0; i < servers.length; i++) {
    const s = servers[i]
    const conn = connectionForRow(s)
    try {
      await onStep(i / servers.length, `Listando herramientas de ${s.nombre}`)
      const info = await inspectMcp(conn)
      log.info('mcp', `${s.nombre}: ${info.tools.length} herramientas: ${info.tools.map((t) => t.name).join(', ')}`)
      if (info.check.ok) log.ok('mcp', `${s.nombre}: comprobado, todas sus herramientas son de solo lectura`)
      else log.error('mcp', `${s.nombre}: ${describeBlocked(info.check)}`)
      const listing = info.tools.map((t) => `- ${t.name}: ${t.description || ''}`).join('\n')
      blocks.push({ label: `MCP ${s.nombre} · herramientas`, text: listing })
      docs.push({ fuente: 'mcp', ruta: `${s.nombre} · herramientas`, contenido: listing })

      const outputs: string[] = []
      const llamadas = new Set<string>()
      const run = async (name: string, args: Record<string, unknown>) => {
        if (calls >= MCP_MAX_CALLS * (i + 1)) {
          log.info('mcp', `${s.nombre}: tope de ${MCP_MAX_CALLS} consultas; ${name} no se llama más`)
          return
        }
        const label = `${name}(${Object.values(args).join(', ')})`
        await onStep((i + 0.5) / servers.length, `${s.nombre} · ${label}`)
        calls++
        llamadas.add(name)
        try {
          const r = await callMcpTool(conn, name, args)
          if (!r.ok || r.esError) {
            fallidas++
            return
          }
          const text = r.resultado.slice(0, MCP_CALL_CHARS)
          outputs.push(text)
          blocks.push({ label: `MCP ${s.nombre} · ${label}`, text })
          docs.push({ fuente: 'mcp', ruta: `${s.nombre} · ${label}`, contenido: text })
          if (r.resultado.length > MCP_CALL_CHARS) log.aviso('mcp', `${s.nombre} · ${label}: respuesta muy larga (${r.resultado.length} caracteres), solo se usan los primeros ${MCP_CALL_CHARS}`)
        } catch (e) {
          pr.rethrowStop(e)
          fallidas++
        }
      }
      // 1) Descripción del sistema sin argumentos.
      for (const t of info.tools.filter((t) => DISCOVERY.test(t.name) && !PERSONAL.test(t.name) && requiredArgs(t).length === 0).slice(0, 8)) {
        await run(t.name, {})
      }
      // 2) Detalle de cada agente, prompt o herramienta, con los identificadores de la primera pasada.
      for (const t of info.tools.filter((t) => DETAIL_TOOLS.test(t.name) && !PERSONAL.test(t.name) && requiredArgs(t).length === 1)) {
        const param = requiredArgs(t)[0]
        for (const v of argCandidates(param, outputs)) await run(t.name, { [param]: v })
      }
      // 3) Lo que la IA ve en las descripciones y los nombres no cubrían (un MCP con otros nombres). Nunca datos de personas.
      try {
        const elegidas = (await elegirHerramientasMcp(s.nombre, info.tools, { signal: pr.signal, onUsage: meter.add })).filter((n) => !llamadas.has(n))
        if (elegidas.length) log.info('mcp', `${s.nombre}: la IA elige además ${elegidas.join(', ')}`)
        for (const n of elegidas) {
          const t = info.tools.find((x) => x.name === n)
          if (!t) continue
          if (requiredArgs(t).length === 0) await run(n, {})
          else for (const v of argCandidates(requiredArgs(t)[0], outputs, 8)) await run(n, { [requiredArgs(t)[0]]: v })
        }
      } catch (e) {
        pr.rethrowStop(e)
        log.aviso('mcp', `${s.nombre}: no se pudo elegir más herramientas (${errMsg(e).slice(0, 120)})`)
      }
    } catch (e) {
      pr.rethrowStop(e)
      servidoresFallidos.push(s.nombre)
      fallidas++
      log.error('mcp', `${s.nombre}: no se pudo leer (${errMsg(e).slice(0, 200)}). Lo que se sabía de él se conserva.`)
    }
  }
  return { blocks, docs, servers: servers.length, calls, fallidas, servidoresFallidos }
}

/* ───────────── rastreo ───────────── */

const sinClaves = (m: Record<string, string>, quitar: Set<string>) => Object.fromEntries(Object.entries(m).filter(([k]) => !quitar.has(k)))

/**
 * El rastreo. En modo «auto», si ya hay un cerebro, solo se lee lo nuevo desde la última versión:
 * los commits nuevos del repositorio (solo los archivos que cambiaron) y los bloques del CRM o del
 * MCP que han cambiado, más lo que la vez anterior no se pudo leer. Lo demás se conserva y se junta con
 * lo nuevo. «completo» lo lee todo. Devuelve un resumen de una línea de lo que pasó.
 */
async function runSpider(proyectoId: string, mode: SpiderMode, seq: number, trigger: SpiderTrigger): Promise<string> {
  const log = new SpiderLog(proyectoId, seq)
  const pr = new Progress(proyectoId, seq, log)
  const t0 = Date.now()
  try {
    // Todo lo que pase por debajo (IA, MCP, base de conocimiento) queda apuntado en el nodo en el que se esté.
    return await conRegistro({ contenido: true, escribir: (nivel, texto) => log[nivel](pr.current ?? 'general', texto) }, async () => {
      const texto = await runSpiderPasos(proyectoId, mode, seq, trigger, log, pr)
      for (const f of pr.phases) anotar(`Resumen · ${f.id}: ${f.status}${f.detail ? ` · ${f.detail}` : ''}`)
      anotar(`FIN del rastreo en ${tardo(t0)} · ${texto}`, 'ok')
      return texto
    })
  } finally {
    pr.close()
    await log.flush()
  }
}

async function runSpiderPasos(proyectoId: string, mode: SpiderMode, seq: number, trigger: SpiderTrigger, log: SpiderLog, pr: Progress): Promise<string> {
  const model = qaModel()
  const meter = new UsageMeter(model)
  pr.usage = () => meter.u
  const row = await getBrainRow(proyectoId)
  const prevFacts = factsOrNull(row.facts)
  const prev = parseState(row.spider_state)
  const incremental = mode === 'auto' && Boolean(row.brain) && Boolean(prevFacts) && row.spider_state != null
  const desde = `desde la versión ${row.version}`
  const state = emptyState()
  /** Lo que la vez anterior no se pudo leer y esta vez se vuelve a intentar. */
  const pend = new Set(incremental ? prev.reintentar : [])
  const prevBlocks = incremental ? sinClaves(prev.blocks, pend) : {}
  /** Lo que va a la IA (en modo incremental, solo lo que cambió). */
  const toRead: SourceBlock[] = []
  const docs: BrainDoc[] = []
  /** Claves (archivos, bloques) cuyo conocimiento anterior se tira porque cambió o ya no está. */
  const claves: string[] = []
  /** Documentos anteriores que ya no valen (fuente|ruta). */
  const docsFuera: string[] = []
  /** Lo que se intentó leer y falló: el siguiente rastreo lo reintenta. */
  const reintentar: string[] = []
  const cob = { archivos_relevantes: 0, fuera_por_tope: 0, recortados: 0, sin_texto: 0, arbol_truncado: false, fallidos: [] as string[], mcp_llamadas: 0, mcp_fallidas: 0 }
  /** Rutas del repositorio ya leídas (en este rastreo y en los anteriores). */
  const leidosRepo = new Set<string>()
  let reader: RepoReader | null = null

  const proj = await query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId])
  const projectName = proj.rows[0]?.name || 'Proyecto'

  log.info(
    'general',
    `${trigger === 'auto' ? 'Rastreo automático del día' : 'Rastreo lanzado a mano'} · ${incremental ? `solo lo nuevo ${desde}` : mode === 'completo' ? 'completo (todo desde cero)' : 'primera lectura (todo)'} · modelo ${model}`
  )
  log.info('general', `Proyecto «${projectName}» · rastreo número ${seq} · ${row.brain ? `ya había cerebro (versión ${row.version})` : 'todavía no había cerebro'}`)
  if (incremental && pend.size) log.info('general', `Se vuelven a intentar ${pend.size} fuentes que la vez anterior no se pudieron leer: ${Array.from(pend).slice(0, 40).join(', ')}`)

  /* 1 · CRM */
  await pr.start('crm', 'Leyendo el proyecto en el CRM')
  try {
    const datos = await collectCrmKnowledge(proyectoId)
    const crm = JSON.stringify(datos, null, 1)
    log.info('crm', `Leídos ${crm.length} caracteres del CRM`)
    if (datos.sources_ok?.length) log.info('crm', `Con datos: ${datos.sources_ok.join(', ')}`)
    if (datos.sources_missing?.length) log.aviso('crm', `Sin datos: ${datos.sources_missing.join(', ')}`)
    const block = { label: CRM_LABEL, text: crm }
    const ch = changedBlocks([block], prevBlocks, 'CRM')
    Object.assign(state.blocks, ch.hashes)
    if (ch.cambiados.length) {
      toRead.push(block)
      docs.push({ fuente: 'crm', ruta: 'proyecto', contenido: crm })
      if (incremental) claves.push(CRM_LABEL)
      await pr.end('crm', 'done', incremental ? 'Ha cambiado: se vuelve a leer' : 'Proyecto, cliente, onboarding y tickets')
    } else {
      await pr.end('crm', 'done', `Sin cambios ${desde}`)
    }
  } catch (e) {
    pr.rethrowStop(e)
    if (incremental) Object.assign(state.blocks, Object.fromEntries(Object.entries(prev.blocks).filter(([k]) => k.startsWith('CRM'))))
    await pr.end('crm', 'error', errMsg(e))
  }

  /* 2 · Repositorio */
  const repoSource = row.repo_source || (await defaultRepo(proyectoId))
  if (!repoSource) {
    await pr.end('repo', 'skipped', 'Sin repositorio')
  } else {
    await pr.start('repo', `Abriendo ${repoSource}`)
    const ref = repoRef(repoSource, row.repo_branch)
    state.repo_ref = ref
    try {
      reader = await makeRepoReader(repoSource, row.repo_branch)
      const rd = reader
      const head = await rd.head()
      log.info('repo', `Repositorio abierto: ${rd.label}${row.repo_branch ? ` (rama ${row.repo_branch})` : ''} · último commit ${head ? head.slice(0, 7) : 'desconocido'}${incremental && prev.repo_sha ? ` · la vez anterior era ${prev.repo_sha.slice(0, 7)}` : ''}`)
      state.repo_sha = head
      const all = await rd.listFiles()
      cob.arbol_truncado = Boolean(rd.truncated?.())
      if (cob.arbol_truncado) log.aviso('repo', 'GitHub ha devuelto el árbol de archivos incompleto (repositorio enorme): puede haber archivos que no se ven.')
      const legibles = selectRepoFiles(all)
      cob.archivos_relevantes = legibles.length
      cob.sin_texto = all.length - legibles.length
      log.info('repo', `${all.length} archivos en el repositorio · ${legibles.length} de texto que valen la pena`)
      const paso: Paso = (f, d) => pr.step(f, d)
      const prevPaths = incremental ? (await listBrainDocs(proyectoId)).filter((d) => d.fuente === 'repositorio').map((d) => d.ruta) : []
      for (const p of prevPaths) leidosRepo.add(p)
      let hecho = false
      if (incremental && prev.repo_ref === ref && prev.repo_sha) {
        // Archivos que la vez anterior no se pudieron leer: se leen aunque no hayan cambiado.
        const extra = Array.from(pend).filter((l) => l.startsWith(`${rd.label}/`)).map((l) => l.slice(rd.label.length + 1))
        if (head === prev.repo_sha && !extra.length) {
          await pr.end('repo', 'done', `Sin commits nuevos ${desde}`)
          hecho = true
        } else {
          const diff: RepoDiff | null =
            head === prev.repo_sha
              ? { commits: [], files: [] }
              : await rd.diffSince(prev.repo_sha).catch((e) => {
                  log.aviso('repo', `No se pudo comparar con la versión anterior (${errMsg(e).slice(0, 120)}): se lee todo`)
                  return null
                })
          if (diff?.grande) log.aviso('repo', 'Son demasiados cambios para compararlos con GitHub (se corta en unos 300 archivos): se lee todo para no perder nada')
          if (diff && !diff.grande) {
            const r = await readRepoChanges(rd, diff, extra, paso, log, pr.rethrowStop)
            toRead.push(...r.blocks)
            docs.push(...r.docs)
            const noLeidas = new Set(r.fallidos)
            // Lo que no se pudo leer conserva lo que se sabía: solo se tira lo que sí se volvió a leer o ya no existe.
            const claveOk = r.paths.filter((p) => !noLeidas.has(`${rd.label}/${p}`))
            claves.push(...claveOk)
            docsFuera.push(...claveOk.map((p) => `repositorio|${p}`))
            claveOk.forEach((p) => leidosRepo.delete(p))
            r.docs.forEach((d) => leidosRepo.add(d.ruta))
            reintentar.push(...r.fallidos)
            cob.fallidos.push(...r.fallidos)
            cob.recortados += r.recortados
            await pr.end(
              'repo',
              'done',
              `${diff.commits.length} commits nuevos · ${r.leidos} archivos cambiados leídos${r.borrados ? ` · ${r.borrados} borrados` : ''}${r.fallidos.length ? ` · ${r.fallidos.length} sin poder leer (se reintentan)` : ''}`
            )
            hecho = true
          }
        }
      }
      if (!hecho) {
        // Primera vez, repositorio o rama distintos, o no se pudo comparar: se lee entero.
        const r = await collectRepo(rd, all, paso, log, pr.rethrowStop)
        if (incremental) {
          const noLeidas = new Set(r.fallidos.map((l) => l.slice(rd.label.length + 1)))
          const antes = prevPaths.filter((p) => !noLeidas.has(p))
          claves.push(...antes)
          docsFuera.push(...antes.map((p) => `repositorio|${p}`))
          antes.forEach((p) => leidosRepo.delete(p))
        }
        r.docs.forEach((d) => leidosRepo.add(d.ruta))
        toRead.push(...r.blocks)
        docs.push(...r.docs)
        reintentar.push(...r.fallidos)
        cob.fallidos.push(...r.fallidos)
        cob.fuera_por_tope = r.fuera
        cob.recortados = r.recortados
        await pr.end('repo', 'done', repoDetail(r))
      }
    } catch (e) {
      pr.rethrowStop(e)
      if (incremental) {
        Object.assign(state, { repo_ref: prev.repo_ref, repo_sha: prev.repo_sha })
        const etiqueta = reader ? (reader as RepoReader).label : ''
        reintentar.push(...prev.reintentar.filter((l) => etiqueta && l.startsWith(`${etiqueta}/`)))
      }
      await pr.end('repo', 'error', errMsg(e))
    }
  }

  /* 3 · MCP */
  let mcpLlamadas = 0
  let mcpFallidas = 0
  await pr.start('mcp', 'Conectando con los MCP')
  try {
    const m = await collectMcp(proyectoId, (f, d) => pr.step(f, d), log, pr, meter)
    if (!m) await pr.end('mcp', 'skipped', 'Sin conectores MCP conectados')
    else {
      mcpLlamadas = m.calls
      mcpFallidas = m.fallidas
      const ch = changedBlocks(m.blocks, prevBlocks, 'MCP ')
      Object.assign(state.blocks, ch.hashes)
      // Un MCP que no respondió no se da por «quitado»: se conserva lo que se sabía de él.
      const caido = (l: string) => m.servidoresFallidos.some((n) => l.startsWith(`MCP ${n} `) || l === `MCP ${n}`)
      for (const [k, h] of Object.entries(prev.blocks)) if (k.startsWith('MCP ') && caido(k) && !(k in state.blocks)) state.blocks[k] = h
      const nuevos = new Set(ch.cambiados.map((b) => b.label))
      toRead.push(...ch.cambiados)
      docs.push(...m.docs.filter((d) => nuevos.has(`MCP ${d.ruta}`)))
      if (incremental) {
        const quitados = ch.quitados.filter((l) => !caido(l))
        claves.push(...ch.cambiados.map((b) => b.label), ...quitados)
        docsFuera.push(...quitados.map((l) => `mcp|${l.replace(/^MCP /, '')}`))
      }
      await pr.end(
        'mcp',
        m.servidoresFallidos.length === m.servers ? 'error' : 'done',
        m.servidoresFallidos.length === m.servers
          ? `${m.servidoresFallidos.join(', ')}: no respondió`
          : incremental
            ? ch.cambiados.length
              ? `${m.servers} MCP · ${ch.cambiados.length} respuestas nuevas o cambiadas de ${m.blocks.length}`
              : `${m.servers} MCP · sin cambios ${desde}`
            : `${m.servers} MCP · ${m.calls} consultas${m.fallidas ? ` · ${m.fallidas} fallidas` : ''}`
      )
    }
  } catch (e) {
    pr.rethrowStop(e)
    if (incremental) Object.assign(state.blocks, Object.fromEntries(Object.entries(prev.blocks).filter(([k]) => k.startsWith('MCP '))))
    await pr.end('mcp', 'error', errMsg(e))
  }

  /* 4 · IA: extraer por trozos, juntar, comprobar */
  if (incremental && !toRead.length) {
    state.reintentar = Array.from(new Set(reintentar))
    await pr.end('ia', 'done', `Nada nuevo que leer: el cerebro sigue en la versión ${row.version}`)
    await pr.end('huecos', 'skipped', 'Sin cambios: no hay nada que cerrar')
    // Aunque no haya nada nuevo, se vuelve a examinar: la nota es siempre la de la última ejecución.
    const actual = upgradeBrain(row.brain)
    const res = actual
      ? await examinar({ proyectoId, brain: actual, renovar: false, fuentes: () => listBrainDocsContent(proyectoId, 70_000), pr, meter, log })
      : null
    if (!actual) await pr.end('prueba', 'skipped', 'No hay cerebro que examinar')
    const ok = await finishSpiderUnchanged(proyectoId, seq, pr.phases, meter.u, state)
    if (!ok) log.aviso('general', 'Este rastreo ya no era el vigente: no se ha guardado nada.')
    else if (res) await saveBrainPrueba(proyectoId, res)
    return `Sin cambios: el cerebro sigue en la versión ${row.version}${res ? ` · nota ${res.nota}/100` : ''}`
  }
  const ordenadas = ordenarPorModulo(toRead)
  const chunks = chunkSources(ordenadas, CHUNK_CHARS)
  await pr.start('ia', `Leyendo ${chunks.length} ${chunks.length === 1 ? 'trozo' : 'trozos'}${incremental ? ' (solo lo nuevo)' : ''} con ${model}`)
  let brain: Brain
  let facts: BrainFacts
  let normasNuevas = 0
  let trozosFallidos = 0
  const perdidas = new Set<string>()
  let sintetizar: (f: BrainFacts, nuevas: { identidad: string[]; objetivos: string[] }, antes?: { identidad: string[]; objetivos: string[] }) => Promise<Brain>
  try {
    if (!chunks.length) throw new Error('No hay nada que leer: conecta un repositorio o un MCP.')
    let done = 0
    let enCurso = 0
    const t0 = Date.now()
    const dur = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`)
    // Cada trozo tarda 1–3 minutos: mientras tanto se ve que sigue vivo (tiempo, trozos en curso y coste) y no parece colgado
    let ultimoAviso = Date.now()
    const tick = setInterval(() => {
      if (!enCurso) return
      void pr.step(0.7 * (done / chunks.length), `Trozo ${done} de ${chunks.length} · ${enCurso} en curso · ${dur(Date.now() - t0)}`).catch(() => undefined)
      if (Date.now() - ultimoAviso >= 60_000) {
        ultimoAviso = Date.now()
        log.info('ia', `Sigue trabajando: ${done} de ${chunks.length} trozos listos, ${enCurso} en curso (${dur(Date.now() - t0)}). Cada trozo tarda 1–3 minutos: es normal.${meter.u.cost_usd == null ? '' : ` Gastado hasta ahora: ${meter.u.cost_usd.toFixed(4)} $.`}`)
      }
    }, 5000)
    tick.unref?.()
    const resultados = await mapLimit(chunks, EXTRACT_PARALLEL, async (chunk, i) => {
      enCurso++
      const dentro = etiquetasDe(chunk)
      log.info('ia', `Trozo ${i + 1} de ${chunks.length} enviado a la IA (${Math.round(chunk.length / 1000)} mil caracteres) con ${dentro.length} fuentes: ${dentro.slice(0, 60).join(', ')}${dentro.length > 60 ? '…' : ''}`)
      try {
        const r = await extraerTrozo({ chunk, projectName, indice: i + 1, total: chunks.length, signal: pr.signal, onUsage: meter.add, onEvento: (t) => log.info('ia', t) })
        done++
        if (r.partidos) {
          log.aviso('ia', `El trozo ${i + 1} era difícil de leer: se partió en ${r.partidos + 1} partes`)
        }
        if (r.perdidas.length) log.aviso('ia', `Trozo ${i + 1}: no se pudo leer ${r.perdidas.length} fuente(s) (${r.motivo.slice(0, 120)}). Se reintentan en el próximo rastreo.`)
        else log.info('ia', `Trozo ${done} de ${chunks.length} leído · ${contarHechos(r.facts)}`)
        await pr.step((done / chunks.length) * 0.7, `Trozo ${done} de ${chunks.length}`)
        return r
      } catch (e) {
        pr.rethrowStop(e)
        throw e
      } finally {
        enCurso--
      }
    }).finally(() => clearInterval(tick))
    for (const r of resultados) {
      r.perdidas.forEach((p) => perdidas.add(p))
      if (r.perdidas.length) trozosFallidos++
    }
    const ok = resultados.map((r) => r.facts).filter((f): f is BrainFacts => Boolean(f))
    if (!ok.length) throw new Error('La IA no pudo leer ningún trozo')

    // Lo nuevo se comprueba contra lo que se leyó: la cita literal tiene que estar en la fuente.
    const nuevos = verifyFacts(mergeFacts(ok), toRead)
    log.info('ia', `Comprobado: ${nuevos.stats.verificados} datos con su cita en la fuente, ${nuevos.stats.parciales} a medias, ${nuevos.stats.sin_comprobar} sin comprobar`)

    // Lo que no se pudo leer conserva lo que se sabía: solo se quita lo que sí se volvió a leer.
    const labelRepo = reader?.label || ''
    const esPerdida = (c: string) => perdidas.has(c) || Boolean(labelRepo && perdidas.has(`${labelRepo}/${c}`))
    let quitados = 0
    let base: BrainFacts[] = []
    if (incremental && prevFacts) {
      const p = pruneFacts(prevFacts, claves.filter((c) => !esPerdida(c)))
      quitados = p.quitados
      base = [p.facts]
    }
    const docsFueraOk = docsFuera.filter((d) => !esPerdida(d.replace(/^[^|]*\|/, '')))
    facts = mergeFacts([...base, nuevos.facts])
    log.info('ia', `Sacado ahora: ${contarHechos(nuevos.facts)}`)
    if (incremental) log.info('ia', `Se quitan ${quitados} datos viejos · tras juntar queda: ${contarHechos(facts)}`)

    const normasActivas = (await listNormas(proyectoId)).filter((n) => n.estado === 'activa')
    const antes = incremental && prevFacts ? { identidad: prevFacts.identidad, objetivos: prevFacts.objetivos } : undefined
    sintetizar = async (f, nuevas, ant) => {
      // Se junta lo repetido solo en el cerebro: los hechos guardados siguen por separado, para que el
      // próximo rastreo pueda quitar exactamente lo que venía de un archivo que haya cambiado.
      const { facts: limpio, juntados } = await unirRepetidos({ facts: f, signal: pr.signal, onUsage: meter.add })
      if (juntados.length) log.info('ia', `Juntado lo repetido (copias fuera: ${juntados.reduce((n, j) => n + j.otros.length, 0)}). Ahora hay: ${contarHechos(limpio)}`)
      const synth = await qaChat(
        [
          { role: 'system', content: SYNTH_SYSTEM_PROMPT },
          { role: 'user', content: synthInput(projectName, { ...limpio, identidad: nuevas.identidad, objetivos: nuevas.objetivos }, normasActivas.map((n) => `- ${n.code}: ${n.regla}`), ant) },
        ],
        { json: true, maxTokens: 24_000, signal: pr.signal, para: 'juntar todo y escribir el resumen' }
      )
      meter.add(synth.usage)
      let synthJson: unknown = {}
      try {
        synthJson = extractJson(synth.text)
      } catch {
        // Sin el paso de juntar, el cerebro sigue completo: solo falta el resumen.
        log.aviso('ia', 'La IA no devolvió un resumen válido: el cerebro queda completo pero sin resumen nuevo.')
      }
      const b = buildBrain(limpio, synthJson)
      // Lo consolidado sustituye a las frases sueltas: la próxima vez se parte de ello y no se acumulan versiones viejas.
      if (b.resumen) {
        f.identidad = identidadComoFrases(b.identidad)
        f.objetivos = b.objetivos
      }
      // Quien escribe los huecos solo ve nombres y una línea de cada cosa: se comprueban con todo el detalle.
      b.huecos = await quitarHuecosContestados({ huecos: b.huecos, cerebro: cerebroParaExamen(b), signal: pr.signal, onUsage: meter.add })
      return b
    }
    await pr.step(0.8, incremental ? 'Juntando lo nuevo con lo que ya sabía' : 'Juntando y escribiendo el resumen')
    brain = await sintetizar(facts, { identidad: nuevos.facts.identidad, objetivos: nuevos.facts.objetivos }, antes)
    anotarCerebro(brain)
    await pr.end(
      'ia',
      'done',
      `${incremental ? 'Solo lo nuevo · ' : ''}${chunks.length} ${chunks.length === 1 ? 'trozo' : 'trozos'} · ${brain.entradas.length} entradas · ${brain.agentes.length} agentes${quitados ? ` · ${quitados} datos viejos sustituidos` : ''}${trozosFallidos ? ` · ${trozosFallidos} con partes sin leer` : ''}`
    )
    docsFuera.splice(0, docsFuera.length, ...docsFueraOk)
  } catch (e) {
    pr.rethrowStop(e)
    await pr.end('ia', 'error', errMsg(e))
    await pr.end('huecos', 'skipped', 'No se pudo leer: nada que cerrar')
    await pr.end('prueba', 'skipped', 'No se pudo leer: nada que examinar')
    await finishSpider(proyectoId, seq, { ok: false, error: `La IA no pudo construir el cerebro: ${errMsg(e)}`, phases: pr.phases, usage: meter.u })
    return `Error: ${errMsg(e)}`
  }

  /* 5 · Huecos: una segunda pasada lee lo que falta */
  let huecosCerrados = 0
  let archivosExtra = 0
  await pr.start('huecos', brain.huecos.length ? `${brain.huecos.length} huecos: buscando dónde se contestan` : 'Sin huecos')
  try {
    const huecosAntes = brain.huecos.length
    brain.huecos.forEach((h, i) => log.info('huecos', `Hueco ${i + 1}: ${h}`))
    const h = await cerrarHuecos({
      projectName,
      huecos: brain.huecos,
      reader,
      leidos: leidosRepo,
      signal: pr.signal,
      onUsage: meter.add,
      onStep: (f, d) => pr.step(f, d),
    })
    if (h.facts) {
      archivosExtra = h.archivos
      toRead.push(...h.blocks)
      docs.push(...h.docs)
      h.docs.forEach((d) => leidosRepo.add(d.ruta))
      facts = mergeFacts([facts, h.facts])
      brain = await sintetizar(facts, { identidad: [], objetivos: [] }, { identidad: facts.identidad, objetivos: facts.objetivos })
      huecosCerrados = Math.max(0, huecosAntes - brain.huecos.length)
    }
    h.perdidas.forEach((p) => perdidas.add(p))
    if (h.facts) brain.huecos.forEach((x, i) => log.info('huecos', `Sigue sin saberse (${i + 1}): ${x}`))
    await pr.end('huecos', huecosAntes ? 'done' : 'skipped', `${h.nota}${h.facts ? ` · ${huecosCerrados} de ${huecosAntes} huecos cerrados` : ''}`)
  } catch (e) {
    pr.rethrowStop(e)
    await pr.end('huecos', 'error', errMsg(e))
  }

  // Lo que se intentó leer y no se pudo, para el siguiente rastreo
  const fallidosTodos = Array.from(new Set([...reintentar, ...Array.from(perdidas)])).filter((l) => !/ · árbol de archivos$| · cambios nuevos$/.test(l))
  state.reintentar = fallidosTodos
  if (fallidosTodos.length) brain.huecos.unshift(`No se pudo leer ${fallidosTodos.length === 1 ? 'una fuente' : `${fallidosTodos.length} fuentes`} (${fallidosTodos.slice(0, 3).join(', ')}${fallidosTodos.length > 3 ? '…' : ''}). El próximo rastreo lo vuelve a intentar solo.`)

  // Normas que deduce el cerebro: a la bandeja, para que las apruebe una persona
  const propuestasDeAhora: string[] = []
  for (const n of brain.normas_propuestas) {
    const refN = createHash('sha1').update(n.regla.toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 16)
    propuestasDeAhora.push(refN)
    const added = await addInbox(proyectoId, {
      origen: 'cerebro',
      origen_ref: refN,
      titulo: n.regla.slice(0, 140),
      texto: `Detectada por el cerebro en ${n.origen || 'las fuentes del proyecto'}.`,
      propuesta: { accion: 'nueva', regla: n.regla, area: n.area, canal: n.canal, gravedad: n.gravedad, motivo: n.origen ? `Fuente: ${n.origen}` : 'Deducida de las fuentes', norma: null, conflicto: null },
    })
    if (added) normasNuevas++
    log.info('ia', `Norma ${added ? 'propuesta' : 'que ya estaba propuesta'}: [${n.area} · ${n.canal} · ${n.gravedad}] ${n.regla}`)
  }
  if (normasNuevas) log.ok('ia', `${normasNuevas} normas nuevas propuestas (esperan en Normas → Propuestas para pasar al filtro)`)

  /* 6 · Prueba: el cerebro se examina */
  const anterior = upgradeBrain(row.brain)?.prueba?.nota ?? null
  const examen = await examinar({
    proyectoId,
    brain,
    anterior,
    // Al leerlo todo desde cero, las preguntas automáticas también son nuevas.
    renovar: !incremental,
    fuentes: async () => (incremental ? [...(await listBrainDocsContent(proyectoId, 70_000)), ...docs] : docs),
    pr,
    meter,
    log,
  })
  if (examen) brain.prueba = examen

  /* Cobertura: lo que se leyó y lo que no, a la vista */
  const ver = contarVerificacion(brain)
  const cobertura: Cobertura = {
    archivos_relevantes: cob.archivos_relevantes,
    archivos_leidos: leidosRepo.size,
    fuera_por_tope: cob.fuera_por_tope,
    recortados: cob.recortados,
    fallidos: cob.fallidos.slice(0, 50),
    sin_texto: cob.sin_texto,
    arbol_truncado: cob.arbol_truncado,
    trozos: chunks.length,
    trozos_fallidos: trozosFallidos,
    mcp_llamadas: mcpLlamadas,
    mcp_fallidas: mcpFallidas,
    datos: ver.datos,
    verificados: ver.verificados,
    parciales: ver.parciales,
    sin_comprobar: ver.sin_comprobar,
    huecos_cerrados: huecosCerrados,
    archivos_extra: archivosExtra,
    modo: incremental ? 'incremental' : 'completo',
    at: new Date().toISOString(),
  }
  brain.cobertura = cobertura
  log.info('general', `Cobertura: ${cobertura.archivos_leidos} de ${cobertura.archivos_relevantes} archivos leídos · ${cobertura.fuera_por_tope} fuera por el tope · ${cobertura.recortados} recortados · ${cobertura.fallidos.length} sin poder leer · ${cobertura.mcp_llamadas} consultas al MCP (${cobertura.mcp_fallidas} fallidas) · ${cobertura.trozos} trozos (${cobertura.trozos_fallidos} con fallos)`)
  log.info('general', `Comprobación: ${cobertura.datos} datos · ${cobertura.verificados} comprobados en la fuente · ${cobertura.parciales} a medias · ${cobertura.sin_comprobar} sin comprobar · gastado ${meter.u.calls} llamadas a la IA, ${meter.u.tokens_in} tokens de entrada y ${meter.u.tokens_out} de salida`)

  const guardado = await finishSpider(proyectoId, seq, {
    ok: true,
    brain,
    facts,
    phases: pr.phases,
    usage: meter.u,
    docs,
    state,
    keepDocsExcept: incremental ? docsFuera : undefined,
  })
  if (!guardado) {
    log.aviso('general', 'Este rastreo ya no era el vigente (lo pararon): no se ha guardado nada.')
    return 'Parado'
  }
  log.ok('general', `Cerebro guardado · versión ${row.version + 1} · coste ${meter.u.cost_usd == null ? 'sin dato' : `${meter.u.cost_usd.toFixed(4)} $`}`)
  // Leído todo desde cero: no queda nada de lo anterior sin decidir. Las normas ya aprobadas no se tocan.
  if (!incremental && row.brain) {
    const [propuestas, avisosViejos] = await Promise.all([
      quitarPropuestasViejas(proyectoId, propuestasDeAhora).catch(() => 0),
      cerrarAvisosAbiertos(proyectoId)
        .then((ids) => ids.length)
        .catch(() => 0),
    ])
    if (propuestas || avisosViejos) log.info('general', `Fuera lo del cerebro anterior: ${propuestas} propuestas sin decidir y ${avisosViejos} avisos de normas desactualizadas`)
  }
  // Si el sistema cambió, las normas que ese cambio deja viejas quedan marcadas «posiblemente desactualizadas»
  const tocadas = row.brain ? await fuentesCambiadas(prev, state, reader) : []
  if (row.brain && tocadas && !tocadas.length) log.info('general', 'El sistema no ha cambiado desde el rastreo anterior: no hace falta revisar si alguna norma se ha quedado vieja')
  const aviso = await avisarNormasDesactualizadas(proyectoId, row.brain, brain, row.version + 1, tocadas)
  if (aviso.avisos) log.aviso('general', `${aviso.avisos} ${aviso.avisos === 1 ? 'norma queda' : 'normas quedan'} posiblemente desactualizada${aviso.avisos === 1 ? '' : 's'} por ${aviso.cambios} ${aviso.cambios === 1 ? 'cambio' : 'cambios'} en el sistema. Míralas en Normas.`)
  return `Cerebro actualizado a la versión ${row.version + 1}${normasNuevas ? ` · ${normasNuevas} normas nuevas` : ''}`
}

/** Qué archivos y bloques son distintos desde el rastreo anterior. null = no se puede saber. */
async function fuentesCambiadas(prev: SpiderState, ahora: SpiderState, reader: RepoReader | null): Promise<string[] | null> {
  const bloques = Array.from(new Set([...Object.keys(prev.blocks), ...Object.keys(ahora.blocks)])).filter((k) => prev.blocks[k] !== ahora.blocks[k])
  if (!prev.repo_ref && !ahora.repo_ref) return bloques
  if (!reader || !prev.repo_sha || !ahora.repo_sha || prev.repo_ref !== ahora.repo_ref) return null
  if (prev.repo_sha === ahora.repo_sha) return bloques
  const diff = await reader.diffSince(prev.repo_sha).catch(() => null)
  return diff && !diff.grande ? [...bloques, ...diff.files.map((f) => f.path)] : null
}

/** Lee del repositorio solo los archivos que cambiaron en los commits nuevos (y los pendientes de la vez anterior). */
async function readRepoChanges(
  reader: RepoReader,
  diff: RepoDiff,
  extra: string[],
  onStep: Paso,
  log: SpiderLog,
  rethrowStop: (e: unknown) => void
): Promise<Collected & { paths: string[]; leidos: number; borrados: number; fallidos: string[]; recortados: number }> {
  const anteriores = new Set(diff.files.map((f) => f.anterior).filter((x): x is string => Boolean(x)))
  // Un archivo renombrado deja un nombre viejo: se quita lo que se sabía de él, pero no se lee.
  const paths = Array.from(new Set([...diff.files.map((f) => f.path), ...Array.from(anteriores), ...extra]))
  const legibles = selectRepoFiles(paths.filter((p) => !anteriores.has(p) || diff.files.some((f) => f.path === p)).map((p) => ({ path: p })))
  const blocks: SourceBlock[] = []
  for (const c of diff.commits.slice(0, 100)) log.info('repo', `Commit nuevo ${c.sha.slice(0, 7)}: ${c.message.split('\n')[0]}`)
  log.info('repo', `${paths.length} archivos tocados, ${legibles.length} de ellos de texto: ${paths.slice(0, 80).join(', ')}${paths.length > 80 ? '…' : ''}`)
  if (diff.commits.length) {
    blocks.push({
      label: `${reader.label} · cambios nuevos`,
      text: [`Commits nuevos (${diff.commits.length}):`, ...diff.commits.map((c) => `- ${c.sha.slice(0, 7)} ${c.message}`), '', `Archivos cambiados (${paths.length}):`, ...paths.map((p) => `- ${p}`)].join('\n'),
    })
  }
  const docs: BrainDoc[] = []
  const { textos, fallidos } = await leerArchivos(reader, legibles.map((f) => f.path), onStep, log, rethrowStop, 'Leyendo lo cambiado:')
  let borrados = 0
  let recortados = 0
  legibles.forEach((f, i) => {
    const text = textos[i]
    if (!text) {
      // null sin fallo = ya no existe; con fallo se reintenta (está en `fallidos`)
      if (!fallidos.includes(`${reader.label}/${f.path}`)) borrados++
      return
    }
    if (text.endsWith(RECORTADO)) recortados++
    blocks.push({ label: `${reader.label}/${f.path}`, text })
    docs.push({ fuente: 'repositorio', ruta: f.path, contenido: text })
  })
  return { blocks, docs, paths, leidos: docs.length, borrados, fallidos, recortados }
}

/* ───────────── estimación ───────────── */

/**
 * Coste aproximado de un rastreo antes de lanzarlo: tamaño de lo que se leerá del
 * repositorio (sin leerlo), un margen para CRM y MCP, y el precio del modelo.
 */
export async function estimateSpider(proyectoId: string): Promise<BrainEstimate> {
  const row = await getBrainRow(proyectoId)
  const model = qaModel()
  let chars = 30_000 // CRM
  let files = 0
  const source = row.repo_source || (await defaultRepo(proyectoId))
  if (source) {
    try {
      const reader = await makeRepoReader(source, row.repo_branch)
      const all = await reader.listFiles()
      let budget = 0
      for (const f of selectRepoFiles(all)) {
        if (budget + f.size > repoMaxChars()) continue
        budget += f.size
        files++
      }
      chars += budget + all.length * 40
    } catch {
      // Sin acceso al repositorio todavía: se estima sin él.
    }
  }
  const mcp = (await listMcpServers(proyectoId)).filter((s) => s.estado === 'conectado').length
  chars += mcp * 120_000
  const chunks = Math.max(1, Math.ceil(chars / CHUNK_CHARS))
  // Más: la comprobación, la segunda pasada y las ~24 llamadas pequeñas del examen
  const tokensIn = charsToTokens(chars) + chunks * 1_200 + 12_000 + 60_000
  const tokensOut = chunks * 5_000 + 6_000 + 8_000
  return {
    model,
    chars,
    files,
    chunks,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: estimateCost(await modelPricing(model), tokensIn, tokensOut),
  }
}
