import { notify } from '@/lib/notifications/notify'
import { opsLink } from '@/lib/ops-alerts'
import { analizarSiToca } from './analizar'
import { detectarReuniones } from './detectar'
import { cerrar } from './cerrar'
import { reunionesPorCerrar } from './cierre-store'
import { evaluacionColgada } from './evaluaciones-store'
import { hacerEvaluacion } from './evaluar'
import { reunionesPorAnalizar } from './ficha-store'
import { buscarEnFireflies } from './fireflies-vivo'
import { apiColgada } from './apis-store'
import { investigarApi } from './investigar-api'
import { cerrarGrabacionesPerdidas, grabacionPorRepasar, soltarRepasos } from './grabaciones'
import { haySoniox, repasando, transcribirGrabacion } from './soniox'
import { investigarSiguiente } from './preauditoria'
import { mensajeAviso } from './preauditoria-texto'
import { tocaAvisar } from './reuniones'
import { leerReunion, marcarAvisada, porAvisar, reunionesAcabadas, terminarReunion } from './store'

/** Lo que hacen solas las auditorías. Lo llama cada minuto el planificador de avisos. */

const g = globalThis as unknown as { __auditorias?: { detectada: number; investigando: boolean; detectando: boolean } }
const estado = () => (g.__auditorias ??= { detectada: 0, investigando: false, detectando: false })

const CADA_MS = 5 * 60_000

export async function avisarReuniones(ahora = new Date()): Promise<number> {
  let n = 0
  for (const r of await porAvisar()) {
    if (!tocaAvisar({ inicio: new Date(r.inicio), lista: r.preauditoria_estado === 'lista', ahora })) continue
    // Se marca antes de mandar: dos procesos a la vez no la avisan dos veces
    if (!(await marcarAvisada(r.id, r.inicio))) continue
    const ruta = `/leads/auditorias/${r.id}`
    const { asunto, texto } = mensajeAviso(r, opsLink(ruta), ahora)
    await notify({
      event: 'preauditoria_reunion',
      subject: asunto,
      text: texto,
      url: ruta,
      urgent: true,
      dedupeKey: `preauditoria:${r.id}:${r.inicio}`,
    })
    n += 1
  }
  return n
}

/** Detectar ya, por ejemplo al llegar una reserva de Cal.com. */
export async function detectarYa(): Promise<void> {
  const e = estado()
  if (e.detectando) return
  e.detectando = true
  try {
    await detectarReuniones()
    e.detectada = Date.now()
  } finally {
    e.detectando = false
  }
}

/** Lo que no se pudo transcribir en directo (cortes, navegador cerrado) se transcribe después desde el audio. */
async function repasarAudio(): Promise<void> {
  if (!haySoniox() || repasando().size) return
  await soltarRepasos(Array.from(repasando()))
  const g = await grabacionPorRepasar()
  const r = g && (await leerReunion(g.reunion_id))
  if (g && r) await transcribirGrabacion(r, g.id)
}

export async function tickAuditorias(ahora = new Date()): Promise<void> {
  const e = estado()
  if (ahora.getTime() - e.detectada >= CADA_MS) await detectarYa().catch((x) => console.warn('[auditorias] detectar', x instanceof Error ? x.message : x))
  const aviso = (que: string) => (x: unknown) => console.warn(`[auditorias] ${que}`, x instanceof Error ? x.message : x)
  await avisarReuniones(ahora).catch(aviso('avisar'))
  void buscarEnFireflies().catch(aviso('Fireflies'))
  await cerrarGrabacionesPerdidas().catch(aviso('grabaciones'))
  for (const id of await reunionesAcabadas()) await terminarReunion(id)
  // Con la sala cerrada (Fireflies transcribe igual) la ficha también se va rellenando
  for (const id of await reunionesPorAnalizar()) void analizarSiToca(id).catch(aviso('analizar'))
  const colgada = await apiColgada()
  if (colgada) void investigarApi(colgada).catch(aviso('investigar API'))
  const evaluacion = await evaluacionColgada()
  if (evaluacion) void hacerEvaluacion(evaluacion).catch(aviso('evaluar'))
  for (const id of await reunionesPorCerrar()) void cerrar(id).catch(aviso('cerrar'))
  void repasarAudio().catch(aviso('repasar audio'))
  if (e.investigando) return
  e.investigando = true
  // Tarda minutos: no hace esperar al aviso de otra reunión
  void investigarSiguiente()
    .catch((x) => console.warn('[auditorias] investigar', x instanceof Error ? x.message : x))
    .finally(() => {
      e.investigando = false
    })
}
