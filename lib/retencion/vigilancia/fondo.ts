import type { ChatUsage } from '@/lib/retencion/qa/llm'
import type { Brain } from '@/lib/retencion/qa/types'
import { RunStopped } from '@/lib/retencion/run-control'
import { anotar } from '../registro/contexto'
import { analisisPrefix, analizar, aplicarAnalisis } from './analisis'
import { avisoSilencio, CAMBIO_PROMPT, cambioInput, fallosRepetidos, ordenarTareas, tareasDeConversaciones, tareasDePromesas } from './alertas'
import type { Conn } from './census'
import { catalogoDe, comprobar, type Catalogo } from './comprobar'
import { manualDeProyecto, queDebePasar, type Manual } from './manual'
import { reviewConversation } from './review'
import { convsRecientes, guardarPromesas, historialVolumen, promesasVencidas } from './seguimiento-store'
import type { Contacto, ConvReview, Repetido, Tarea } from './types'

/** Junta las piezas de la segunda mirada con la revisión de cada día. */

export type Fondo = { prefix: string; manual: Manual | null; catalogo: Catalogo | null }

type Pedir = (system: string, user: string | { text: string; cache?: boolean }[], para: string) => Promise<Record<string, unknown> | null>
type Comun = {
  model: string
  meter: (u: ChatUsage) => void
  pedir: Pedir
  /** Para que el botón «Parar» corte también lo que está a medias */
  parar: <T>(p: Promise<T>) => Promise<T>
}

/** Cuántas conversaciones con promesas vencidas se comprueban como mucho en cada revisión */
const MAX_PROMESAS = 10

export async function prepararFondo(conns: Conn[], nombre: string, brain: Brain | null, aprendido: string): Promise<Fondo> {
  const manual = await manualDeProyecto(conns).catch(() => null)
  const catalogo = await catalogoDe(conns).catch(() => null)
  return { prefix: analisisPrefix(nombre, manual?.texto ?? null, queDebePasar(brain), aprendido), manual, catalogo }
}

function quienEs(c: Contacto | null | undefined): string {
  return `PERSONA: nombre ${c?.nombre || 'desconocido'} · teléfono ${c?.telefono || 'desconocido'} · correo ${c?.email || 'desconocido'}`
}

const noSePudo = (que: string) => (e: unknown): null => {
  if (e instanceof RunStopped) throw e
  anotar(`No se ha podido ${que}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, 'aviso')
  return null
}

/** La segunda mirada a una conversación: su prompt, lo humano y, si algo tenía que pasar por detrás, comprobarlo. */
export async function mirarAFondo(rv: ConvReview, o: Comun & { fondo: Fondo; head: string; text: string; verificar: boolean; nombre: string }): Promise<ConvReview> {
  const analisis = await analizar({
    prefix: o.fondo.prefix,
    manual: o.fondo.manual?.texto ?? null,
    head: o.head,
    text: o.text,
    cuando: rv.at,
    verificar: o.verificar,
    nombre: o.nombre,
    pedir: (system, user, para) => o.pedir(system, user, para).catch(noSePudo(para)),
  })
  if (!analisis) return rv
  if (analisis.sistema.length && o.fondo.catalogo) {
    const res = await o
      .parar(
        comprobar({
          puntos: analisis.sistema,
          contexto: `${quienEs(rv.contacto)}\nIdentificador de la conversación: ${rv.conv_id}\nFecha: ${rv.at || 'desconocida'}\n\n${reviewConversation(o.head, o.text)}`,
          catalogo: o.fondo.catalogo,
          model: o.model,
          meter: o.meter,
        })
      )
      .catch(noSePudo(`comprobar el sistema en ${o.nombre}`))
    if (res) analisis.sistema = analisis.sistema.map((a, i) => ({ ...a, ...res[i] }))
  }
  const cuantas = (e: string) => analisis.sistema.filter((a) => a.estado === e).length
  anotar(
    `${o.nombre}: a fondo → ${analisis.manual.length} fallos de su prompt · ${analisis.humano.length} frases poco humanas · por detrás tenían que pasar ${analisis.sistema.length} cosas (${cuantas('hecho')} hechas, ${cuantas('no_hecho')} SIN HACER, ${cuantas('no_se_sabe')} no se pueden saber)${analisis.urgente ? ' · alguien tiene que actuar hoy' : ''}`
  )
  return aplicarAnalisis(rv, analisis)
}

/** Lo que solo se ve mirando el día entero: silencio raro, promesas que han vencido y fallos que se repiten. */
export async function cerrarElDia(
  o: Comun & { proyectoId: string; dayIso: string; esPrueba: boolean; diaTerminado: boolean; verificable: boolean; total: number; reviews: ConvReview[]; fondo: Fondo | null }
): Promise<{ hacer: Tarea[]; repetidos: Repetido[] }> {
  const hacer: Tarea[] = []

  if (!o.esPrueba && o.verificable && o.diaTerminado) {
    const historial = await historialVolumen(o.proyectoId, o.dayIso).catch(() => [])
    const silencio = avisoSilencio(o.total, historial, o.dayIso)
    if (silencio) {
      anotar(`OJO, silencio raro: ${silencio.texto}`, 'aviso')
      hacer.push(silencio)
    }
  }

  if (!o.esPrueba && o.fondo?.catalogo) {
    const ahora = new Date()
    const vencidas = (await promesasVencidas(o.proyectoId, ahora).catch(() => [])).slice(0, MAX_PROMESAS)
    if (vencidas.length) anotar(`Comprobando las promesas que ya han vencido en ${vencidas.length} conversaciones`)
    for (const v of vencidas) {
      const tocan = v.analisis.promesas.map((p, i) => ({ p, i })).filter((x) => x.p.estado === 'pendiente' && Date.parse(x.p.vence) <= ahora.getTime())
      const res = await o
        .parar(
          comprobar({
            puntos: tocan.map((x) => ({ que: `Se cumplió lo prometido: ${x.p.que}`, cita: x.p.cita })),
            contexto: `${quienEs(v.contacto)}\nFecha de la promesa: ${v.at || 'desconocida'}\nOjo: lo que alguien del equipo hace fuera del sistema (llamar desde su móvil, escribir desde su correo) no se ve. Si no hay ningún sitio donde tenga que quedar apuntado, es «no_se_sabe».`,
            catalogo: o.fondo.catalogo,
            model: o.model,
            meter: o.meter,
          })
        )
        .catch(noSePudo('comprobar una promesa'))
      if (!res) continue
      const promesas = v.analisis.promesas.slice()
      tocan.forEach((x, n) => {
        const r = res[n]
        promesas[x.i] = { ...x.p, estado: r.estado === 'hecho' ? 'cumplida' : r.estado === 'no_hecho' ? 'incumplida' : 'no_se_sabe', detalle: r.detalle }
      })
      await guardarPromesas(o.proyectoId, v.fuente, v.conv_id, promesas).catch(noSePudo('guardar una promesa comprobada'))
      hacer.push(...tareasDePromesas({ ...v, analisis: { ...v.analisis, promesas: tocan.map((x) => promesas[x.i]) } }))
    }
  }

  hacer.push(...tareasDeConversaciones(o.reviews))

  const recientes = o.esPrueba ? o.reviews : await convsRecientes(o.proyectoId).catch(() => o.reviews)
  const repetidos = fallosRepetidos(recientes)
  for (const r of repetidos) {
    anotar(`Fallo que se repite (${r.veces} veces): ${r.titulo.slice(0, 120)}`, 'aviso')
    if (!o.fondo?.manual) continue
    const j = await o.pedir(CAMBIO_PROMPT, cambioInput(r, o.fondo.manual.texto), 'escribir el cambio del prompt').catch(noSePudo('escribir el cambio del prompt'))
    r.cambio = typeof j?.cambio === 'string' && j.cambio.trim() ? j.cambio.trim().slice(0, 700) : null
  }
  return { hacer: ordenarTareas(hacer), repetidos }
}
