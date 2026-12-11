import { ocultarPersonales } from '../registro/contexto'
import { addSpiderLog } from './store'
import type { BrainPhaseId, SpiderLogLevel } from './types'

/**
 * Registro de lo que hace el rastreo, línea a línea y por nodo (lo que se ve al abrir un nodo).
 * Escribir en el registro nunca frena ni rompe el rastreo: se hace en segundo plano y, si falla, se ignora.
 */

export type LogWriter = (proyectoId: string, runSeq: number, fase: BrainPhaseId | 'general', nivel: SpiderLogLevel, texto: string) => Promise<void>

/** Tope de líneas por rastreo: un repositorio enorme no llena la base de datos de mensajes. */
const MAX_LINEAS = 6000

export class SpiderLog {
  private chain: Promise<unknown> = Promise.resolve()
  private lineas = 0
  private ultimo = new Map<string, number>()

  constructor(
    private proyectoId: string,
    private runSeq: number,
    private writer: LogWriter = addSpiderLog
  ) {}

  private put(fase: BrainPhaseId | 'general', nivel: SpiderLogLevel, texto: string) {
    // Los avisos y errores siempre pasan; el resto, hasta el tope.
    if (this.lineas >= MAX_LINEAS && nivel !== 'error' && nivel !== 'aviso') return
    this.lineas++
    const limpio = ocultarPersonales(texto)
    this.chain = this.chain.then(() => this.writer(this.proyectoId, this.runSeq, fase, nivel, limpio)).catch(() => undefined)
  }

  info(fase: BrainPhaseId | 'general', texto: string) {
    this.put(fase, 'info', texto)
  }
  ok(fase: BrainPhaseId | 'general', texto: string) {
    this.put(fase, 'ok', texto)
  }
  aviso(fase: BrainPhaseId | 'general', texto: string) {
    this.put(fase, 'aviso', texto)
  }
  error(fase: BrainPhaseId | 'general', texto: string) {
    this.put(fase, 'error', texto)
  }

  /** Una línea de progreso que se repite mucho (archivo a archivo): solo se escribe cada cierto tiempo. */
  progreso(fase: BrainPhaseId, texto: string, cadaMs = 2500) {
    const ahora = Date.now()
    if (ahora - (this.ultimo.get(fase) ?? 0) < cadaMs) return
    this.ultimo.set(fase, ahora)
    this.put(fase, 'info', texto)
  }

  /** Espera a que se hayan escrito todas las líneas pendientes. */
  async flush() {
    await this.chain
  }
}
