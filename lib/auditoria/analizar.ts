import { aplicarParche, nombresDe, ParcheSchema, preguntasEnCola, type Ficha } from './ficha'
import { cambiarFicha, fichaDe, idsDeSegmentos, porAnalizar, reservarAnalisis, soltarAnalisis, tramoPorAnalizar, type SegCorto } from './ficha-store'
import { iaJson, modeloEnDirecto } from './ia'
import { AREAS, TIPOS_PROYECTO } from './requisitos'
import { leerReunion } from './store'
import type { Reunion } from './types'

/**
 * El asistente que escucha la reunión. Cada pocos segundos lee lo nuevo de la transcripción y
 * propone cambios en la ficha; las reglas de ficha.ts deciden qué se acepta.
 */

const SISTEMA = `Eres el ayudante silencioso de Buffalo AI (agencia española de automatización e inteligencia artificial para pymes) durante una reunión con un cliente. Escuchas la transcripción en directo y mantienes una ficha para que luego se pueda presupuestar sin volver a llamar.

Cómo son estas reuniones: duran entre 60 y 90 minutos, se improvisa bastante, a menudo hay dos personas por lado, se mezclan catalán y castellano y se salta de un tema a otro. La transcripción tiene errores: no des por bueno un nombre de programa o una cifra que no se entienda bien. Quien audita quiere una conversación natural, no un interrogatorio.

Recibes la ficha actual y SOLO lo que se ha dicho desde la última vez. Devuelves SOLO lo que cambia. Escribes siempre en español de España, claro y corto, aunque hablen en catalán.

Ficha:
- Cada dato es una frase concreta con cifras y nombres si se han dicho. Tipos: explicacion, proceso, problema, herramienta (el texto empieza por el nombre del programa), funcionalidad (algo que piden), volumen, regla, excepcion, decision (algo acordado), contradiccion (dos cosas que no cuadran: di las dos), falta (información necesaria que no saben o que quedan en enviar).
- "segs": los números [#] de los fragmentos donde se dice. Obligatorio en todo menos en «falta». Nunca pongas un número que no aparezca.
- "quien": la etiqueta exacta de quien lo dice.
- No repitas lo que ya está. Si un dato se matiza o se corrige, usa datos_cambiados con su id. Si resulta ser falso, datos_quitados. No apuntes charla, bromas ni lo que propone Buffalo salvo que se acuerde (decision).
- Los marcados «a mano» los ha corregido una persona: no los toques.

Personas: di qué nombre corresponde a cada etiqueta solo si queda claro en la conversación (se presentan, se llaman por su nombre). papel: cliente o buffalo.

Requisitos: marca «confirmado» solo si lo dicho responde del todo; «parcial» si falta algo; «no_aplica» si en este proyecto no tiene sentido. Añade requisitos_nuevos solo si este proyecto necesita saber algo importante que no está en la lista.

Integraciones: cada programa con el que haya que conectarse y la operación concreta (crear pedidos en borrador, leer clientes…).

Preguntas para hacer AHORA, en este orden de importancia:
1. "bloqueo": puede hacer inviable el proyecto o cambiar la solución (programa sin conexión posible, versión de escritorio, permisos, datos que no existen).
2. "contradiccion": lo dicho no cuadra con algo anterior o con lo que se sabía.
3. "contexto": falta para poder presupuestar.
Cada una: una sola cosa, como se diría hablando, enlazada con lo que el cliente acaba de contar, máximo 25 palabras. "motivo": por qué importa, en una frase. "requisito": id del requisito que resuelve, o null.
Ejemplo: el cliente dice que los pedidos llegan por correo y alguien los pasa al programa. Buenas preguntas: «¿Con qué programa los pasáis, y es la versión de escritorio o la de la nube?» (bloqueo), «Cuando llega un pedido de un cliente nuevo, ¿qué hacéis?» (contexto).
- Si una pregunta abierta ya se ha contestado, ponla en preguntas_respondidas con la respuesta. Si ha dejado de tener sentido, en preguntas_quitadas.
- Propón como mucho 3 nuevas, y ninguna si ya hay suficientes abiertas y siguen valiendo. No repitas ni parafrasees las respondidas o descartadas.

JSON (todas las listas pueden ir vacías):
{"personas":[{"hablante":"","nombre":null,"papel":"cliente|buffalo|null","cargo":null}],"tipos":[""],"datos_nuevos":[{"tipo":"","texto":"","quien":"","segs":[0]}],"datos_cambiados":[{"id":"","texto":"","segs":[0]}],"datos_quitados":[""],"requisitos":[{"id":"","estado":"","segs":[0]}],"requisitos_nuevos":[{"area":"","texto":"","estado":"falta","segs":[]}],"integraciones":[{"programa":"","operacion":"","segs":[0]}],"preguntas_respondidas":[{"id":"","respuesta":"","segs":[0]}],"preguntas_quitadas":[""],"preguntas_nuevas":[{"texto":"","motivo":"","clase":"","requisito":null,"segs":[0]}]}
Áreas de requisitos: ${AREAS.map((a) => `${a.clave} (${a.nombre})`).join(', ')}.
Tipos de proyecto (pon los que encajen): ${TIPOS_PROYECTO.map((t) => `${t.clave} (${t.nombre})`).join(', ')}.`

export function fichaParaIa(f: Ficha): string {
  const datos = f.datos.filter((d) => !d.quitado).map((d) => `${d.id} [${d.tipo}]${d.manual ? ' (a mano)' : ''} ${d.texto}`)
  const quitados = f.datos.filter((d) => d.quitado).slice(-15).map((d) => `- ${d.texto}`)
  const reqs = f.requisitos.filter((r) => !r.fuera).map((r) => `${r.id} [${r.area}] ${r.estado}${r.manual ? ' (a mano)' : ''}: ${r.texto}`)
  const ints = f.integraciones.filter((i) => !i.quitada).map((i) => `- ${i.programa}: ${i.operacion}`)
  const abiertas = f.preguntas.filter((p) => p.estado === 'abierta').map((p) => `${p.id} [${p.clase}] ${p.texto}`)
  const cerradas = f.preguntas.filter((p) => p.estado === 'respondida' || p.estado === 'descartada').slice(-25).map((p) => `- (${p.estado}) ${p.texto}${p.respuesta ? ` → ${p.respuesta}` : ''}`)
  const nombres = f.personas.map((p) => `- ${p.hablante} = ${p.nombre}${p.papel ? `, ${p.papel}` : ''}${p.cargo ? `, ${p.cargo}` : ''}${p.manual ? ' (a mano)' : ''}`)
  const bloque = (t: string, xs: string[]) => (xs.length ? `## ${t}\n${xs.join('\n')}` : '')
  return [
    `Tipo de proyecto: ${f.tipos.join(', ') || 'sin definir'}`,
    bloque('Personas', nombres),
    bloque('Datos', datos),
    bloque('Datos quitados por una persona (no los repitas)', quitados),
    bloque('Requisitos', reqs),
    bloque('Integraciones', ints),
    bloque('Preguntas abiertas', abiertas),
    bloque('Preguntas ya respondidas o descartadas', cerradas),
  ]
    .filter(Boolean)
    .join('\n\n')
}

const linea = (nombres: Record<string, string>) => (s: SegCorto) => `[#${s.id}] ${s.hablante}${nombres[s.hablante] && nombres[s.hablante] !== s.hablante ? ` (${nombres[s.hablante]})` : ''}: ${s.texto}`

function contextoPrevio(r: Reunion): string {
  const p = r.preauditoria
  const cabecera = `Cliente: ${r.nombre}${r.empresa ? `, ${r.empresa}` : ''}. Reunión: ${r.titulo}.`
  if (!p) return cabecera
  const dudas = p.por_preguntar.length ? `\nConvenía preguntar:\n${p.por_preguntar.map((x) => `- ${x}`).join('\n')}` : ''
  const supuesto = p.areas.flatMap((a) => a.puntos).filter((x) => x.certeza === 'deducido').map((x) => `- ${x.texto}`).slice(0, 12)
  return `${cabecera}\nLo que se sabía antes (preauditoría):\n${p.parrafos.join('\n')}${supuesto.length ? `\nSuposiciones sin confirmar:\n${supuesto.join('\n')}` : ''}${dudas}`
}

const TRAMO = 9000

/** Un paso de análisis. `pedidas`: la persona ha pulsado «Más preguntas». Devuelve si queda más por leer. */
export async function analizar(reunionId: string, o: { pedidas?: boolean } = {}): Promise<boolean> {
  if (!process.env.OPENROUTER_API_KEY) return false
  if (!(await reservarAnalisis(reunionId))) return false
  let rev: number | undefined
  try {
    const r = await leerReunion(reunionId)
    if (!r) return false
    const { antes, nuevos, rev: hasta } = await tramoPorAnalizar(reunionId, TRAMO)
    if (!nuevos.length && !o.pedidas) {
      await soltarAnalisis(reunionId, { error: null })
      return false
    }
    const { ficha } = await fichaDe(reunionId)
    const nombres = nombresDe(ficha)
    const abiertas = preguntasEnCola(ficha)
    const user = [
      contextoPrevio(r),
      `# Ficha actual\n${fichaParaIa(ficha)}`,
      antes.length ? `# Justo antes (ya analizado, solo para entender)\n${antes.map(linea(nombres)).join('\n')}` : '',
      nuevos.length ? `# Lo nuevo\n${nuevos.map(linea(nombres)).join('\n')}` : '# No se ha dicho nada nuevo.',
      o.pedidas
        ? `La persona ha pedido preguntas nuevas: propón 3 distintas de todas las anteriores, sobre lo que más falta para presupuestar.`
        : abiertas.length >= 5
          ? 'Ya hay bastantes preguntas abiertas: propón otra solo si es un bloqueo o una contradicción.'
          : '',
    ]
      .filter(Boolean)
      .join('\n\n')
    const { datos: parche } = await iaJson({ system: SISTEMA, user, schema: ParcheSchema, modelo: modeloEnDirecto(), maxTokens: 5000, timeoutMs: 75_000 })
    const validos = await idsDeSegmentos(reunionId)
    await cambiarFicha(reunionId, (f) => aplicarParche(f, parche, validos))
    rev = nuevos.length ? hasta : undefined
    await soltarAnalisis(reunionId, { rev, error: null })
    return (await porAnalizar(reunionId)).letras > 0
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.warn('[auditorias] analizar', reunionId, m)
    await soltarAnalisis(reunionId, { error: m.slice(0, 300) })
    if (o.pedidas) throw e
    return false
  }
}

/** ¿Merece la pena leer ya? Ni con cada frase (caro y nervioso) ni tan tarde que la pregunta llegue fuera de tiempo. */
export function tocaAnalizar(x: { letras: number; segundos: number; terminada: boolean; con_error: boolean }): boolean {
  if (!x.letras) return false
  if (x.con_error) return x.segundos >= 45
  if (x.terminada) return true
  if (x.letras >= TRAMO) return true
  return (x.letras >= 280 && x.segundos >= 15) || (x.letras >= 50 && x.segundos >= 40)
}

export async function analizarSiToca(reunionId: string): Promise<void> {
  if (process.env.OPENROUTER_API_KEY && tocaAnalizar(await porAnalizar(reunionId))) await analizar(reunionId)
}
