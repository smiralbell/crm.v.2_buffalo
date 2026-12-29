import { z } from 'zod'
import { API_LABEL, clavePrograma, VIABILIDAD, type ApiGuardada } from './apis'
import { conViabilidadActual, riesgo, type EvaluacionGuardada } from './evaluaciones'
import { palabras, parecidos, type Ficha } from './ficha'
import { cobertura } from './requisitos'
import { MODALIDAD_LABEL, type Reunion } from './types'

/** El cierre de una auditoría: tipos y reglas, sin servidor. */

export const SECCIONES = [
  { clave: 'cliente', nombre: 'Información general del cliente' },
  { clave: 'participantes', nombre: 'Participantes' },
  { clave: 'negocio', nombre: 'Descripción del negocio' },
  { clave: 'problemas', nombre: 'Problemas' },
  { clave: 'procesos', nombre: 'Procesos actuales' },
  { clave: 'automatizar', nombre: 'Procesos que automatizar' },
  { clave: 'herramientas', nombre: 'Herramientas y programas' },
  { clave: 'volumenes', nombre: 'Volúmenes' },
  { clave: 'reglas', nombre: 'Reglas de negocio' },
  { clave: 'excepciones', nombre: 'Excepciones' },
  { clave: 'funcionalidades', nombre: 'Funcionalidades solicitadas' },
  { clave: 'investigaciones', nombre: 'Investigaciones técnicas' },
  { clave: 'alternativas', nombre: 'Alternativas estudiadas y descartadas' },
  { clave: 'viabilidad', nombre: 'Viabilidad técnica' },
  { clave: 'pendiente', nombre: 'Información pendiente' },
  { clave: 'pruebas', nombre: 'Pruebas necesarias' },
  { clave: 'pasos', nombre: 'Próximos pasos' },
] as const
export type ClaveSeccion = (typeof SECCIONES)[number]['clave']
const CLAVES = SECCIONES.map((s) => s.clave) as [ClaveSeccion, ...ClaveSeccion[]]

export type PuntoActa = { texto: string; segs: number[] }
export type Seccion = { puntos: PuntoActa[]; manual: boolean }

/** Algo que tiene que dar el cliente. */
export type Pedido = { id: string; texto: string; para_que: string; imprescindible: boolean; hecho: boolean; manual: boolean; quitado: boolean }
/** Una duda técnica importante: siempre con responsable y acción. */
export type Duda = { id: string; texto: string; responsable: string; accion: string; resuelta: boolean; manual: boolean; quitada: boolean }

export type EstadoCierre = 'presupuestar' | 'cliente' | 'tecnica' | 'reformular'
export const CLASIFICACION: Record<EstadoCierre, { nombre: string; emoji: string; punto: string; fondo: string }> = {
  presupuestar: { nombre: 'Preparada para presupuestar', emoji: '🟢', punto: 'bg-emerald-500', fondo: 'bg-emerald-50 text-emerald-900' },
  cliente: { nombre: 'Pendiente de información del cliente', emoji: '🟡', punto: 'bg-amber-400', fondo: 'bg-amber-50 text-amber-900' },
  tecnica: { nombre: 'Pendiente de investigación o prueba técnica', emoji: '🟠', punto: 'bg-orange-500', fondo: 'bg-orange-50 text-orange-900' },
  reformular: { nombre: 'Hay que reformular la solución', emoji: '🔴', punto: 'bg-red-500', fondo: 'bg-red-50 text-red-900' },
}

export type Cierre = {
  n: number
  resumen: string
  resumen_manual: boolean
  secciones: Partial<Record<ClaveSeccion, Seccion>>
  pedir: Pedido[]
  dudas: Duda[]
  /** La IA ve que la solución hablada no se sostiene, y por qué */
  reformular: string | null
  /** Si una persona la cambia, manda la persona */
  clasificacion_manual: EstadoCierre | null
}

export type Clasificacion = { estado: EstadoCierre; motivos: string[]; manual: boolean }

export type CierreCompleto = {
  estado: 'no' | 'en_marcha' | 'lista' | 'error'
  error: string | null
  cierre: Cierre | null
  clasificacion: Clasificacion | null
  generado_at: string | null
  editado_at: string | null
  editado_por: string | null
  /** Se ha dicho o corregido algo después de escribirlo */
  desfasado: boolean
  se_puede_deshacer: boolean
  /** Fragmentos citados en el acta */
  citas: Record<number, { hablante: string; texto: string; en: string }>
  email: string | null
}

// ——— Lo que contesta la IA ———

const t = (n: number) => z.string().trim().transform((s) => s.slice(0, n))
const buenos = <S extends z.ZodTypeAny>(s: S, max: number) =>
  z
    .array(z.unknown())
    .catch([])
    .default([])
    .transform((xs) => xs.flatMap((x): z.output<S>[] => { const p = s.safeParse(x); return p.success ? [p.data] : [] }).slice(0, max))
const punto = z.union([z.string().transform((texto) => ({ texto, segs: [] as number[] })), z.object({ texto: z.string(), segs: z.array(z.number().int()).catch([]).default([]) })]).transform((p) => ({ texto: p.texto.trim().slice(0, 900), segs: p.segs })).refine((p) => p.texto)

export const CierreSchema = z.object({
  resumen: t(3000).refine((s) => s.length > 20, 'Falta el resumen'),
  secciones: z.record(z.unknown()).transform((o) => {
    const out: Partial<Record<ClaveSeccion, PuntoActa[]>> = {}
    for (const c of CLAVES) out[c] = buenos(punto, 30).parse(o[c])
    return out
  }),
  pedir: buenos(z.object({ texto: t(400).refine(Boolean), para_que: t(300).catch(''), imprescindible: z.boolean().catch(false) }), 25),
  dudas: buenos(z.object({ texto: t(400).refine(Boolean), responsable: t(80).catch(''), accion: t(400).catch('') }), 20),
  reformular: t(600).nullish().transform((v) => v || null),
})
export type RespuestaCierre = z.output<typeof CierreSchema>

// ——— Reglas ———

type Fuentes = { reunion: Pick<Reunion, 'modalidad' | 'nombre' | 'empresa'>; ficha: Ficha; apis: ApiGuardada[]; evaluaciones: EvaluacionGuardada[] }

const vivas = (f: Ficha) => f.integraciones.filter((i) => !i.quitada)
const listas = (x: Fuentes) => x.evaluaciones.filter((e) => e.datos).map((e) => ({ ...e, datos: conViabilidadActual(e.datos!, x.ficha) }))

/**
 * Conexiones que siguen siendo un problema. Si se ha elegido una alternativa que no usa ese
 * programa, y la evaluación trataba de él, esa conexión ya no hace falta.
 */
function conexionesQuePesan(x: Fuentes) {
  const salvados = new Set<string>()
  for (const e of listas(x)) {
    const a = e.datos.alternativas.find((y) => y.nombre === e.elegida)
    if (!a) continue
    const usa = new Set(a.depende_de.map((d) => `${clavePrograma(d.programa)}|${d.operacion}`))
    for (const otra of e.datos.alternativas) {
      for (const d of otra.depende_de) if (!Array.from(usa).some((u) => u.startsWith(`${clavePrograma(d.programa)}|`) && parecidos(u.split('|')[1], d.operacion))) salvados.add(`${clavePrograma(d.programa)}|${d.operacion}`)
    }
  }
  const evitada = (i: { programa: string; operacion: string }) => Array.from(salvados).some((s) => s.startsWith(`${clavePrograma(i.programa)}|`) && parecidos(s.split('|')[1], i.operacion))
  return vivas(x.ficha).filter((i) => !evitada(i))
}

/** ¿Esta duda trata de esta conexión? Nombra el programa y buena parte de la operación. */
function trataDe(d: Duda, i: { programa: string; operacion: string }): boolean {
  if (!d.texto.toLowerCase().includes(i.programa.toLowerCase())) return false
  const op = Array.from(palabras(i.operacion))
  const suyas = palabras(d.texto)
  return op.filter((w) => suyas.has(w)).length >= op.length * 0.6
}

/** Con menos de esto no se puede presupuestar aunque nadie haya apuntado qué falta. */
export const COBERTURA_MINIMA = 60

/** En qué punto está. Se calcula cada vez: al llegar lo pendiente cambia sola. */
export function clasificar(c: Cierre, x: Fuentes): Clasificacion {
  const pesan = conexionesQuePesan(x)
  const nombre = (i: { programa: string; operacion: string }) => `${i.programa} (${i.operacion.toLowerCase()})`
  const reformular = [
    ...pesan.filter((i) => i.viabilidad === 'bloqueado').map((i) => `${nombre(i)} está bloqueado y no se ha elegido otra forma de hacerlo`),
    ...listas(x).flatMap((e) => {
      const a = e.datos.alternativas.find((y) => y.nombre === e.elegida)
      const r = a && riesgo(a)
      return r?.grave ? [`«${a!.nombre}»: ${r.texto.toLowerCase()}`] : []
    }),
    ...(c.reformular ? [c.reformular] : []),
  ]
  // Una conexión sin confirmar deja de pesar si alguien ha dado por resuelta su duda
  const sinConfirmar = pesan.filter((i) => (!i.viabilidad || i.viabilidad === 'incierto') && !c.dudas.some((d) => d.resuelta && !d.quitada && trataDe(d, i)))
  const tecnica = [
    ...sinConfirmar.map((i) => `${i.viabilidad ? 'Falta confirmar' : 'Falta investigar'} ${nombre(i)}`),
    ...c.dudas.filter((d) => !d.resuelta && !d.quitada && !sinConfirmar.some((i) => trataDe(d, i))).map((d) => d.texto),
  ]
  const cob = cobertura(x.ficha.requisitos)
  const cliente = [
    ...c.pedir.filter((p) => p.imprescindible && !p.hecho && !p.quitado).map((p) => p.texto),
    ...(cob.porcentaje < COBERTURA_MINIMA ? [`Solo se sabe el ${cob.porcentaje} % de lo necesario`] : []),
  ]
  const estado: EstadoCierre = c.clasificacion_manual ?? (reformular.length ? 'reformular' : tecnica.length ? 'tecnica' : cliente.length ? 'cliente' : 'presupuestar')
  const motivos = [...reformular, ...tecnica, ...cliente]
  return { estado, motivos: Array.from(new Set(motivos)).slice(0, 12), manual: Boolean(c.clasificacion_manual) }
}

/** Apartados que salen de datos guardados, no de lo que redacte la IA. */
export function derivadas(x: Fuentes): Partial<Record<ClaveSeccion, PuntoActa[]>> {
  const p = (texto: string, segs: number[] = []): PuntoActa => ({ texto, segs })
  const out: Partial<Record<ClaveSeccion, PuntoActa[]>> = {}
  if (x.ficha.personas.length) {
    out.participantes = x.ficha.personas.map((y) => p(`${y.nombre}${y.cargo ? `, ${y.cargo}` : ''}${y.papel === 'buffalo' ? ' (Buffalo AI)' : y.papel === 'cliente' ? ' (cliente)' : ''}`))
  }
  out.investigaciones = x.apis.map((a) => {
    const d = a.datos
    if (!d) return p(`${a.programa}: investigación sin terminar`)
    const ops = d.operaciones.map((o) => `${VIABILIDAD[o.viabilidad].emoji} ${o.operacion}`).join(', ')
    return p(`${a.programa}: ${API_LABEL[d.api]}. ${d.resumen}${ops ? ` ${ops}.` : ''}${d.documentacion[0] ? ` Documentación: ${d.documentacion[0].url}` : ''}`)
  })
  out.alternativas = listas(x).flatMap((e) => {
    const d = e.datos
    const buena = e.elegida ?? d.recomendada
    return [
      p(`${d.problema || e.pregunta} ${e.elegida ? 'Se ha elegido' : 'Se recomienda (sin decidir)'}: ${buena}. ${d.por_que}`, e.segs),
      ...d.alternativas.filter((a) => a.nombre !== buena).map((a) => p(`${e.elegida ? 'Descartada' : 'Otra opción'}: ${a.nombre}. ${a.limitaciones.join('. ') || a.como_funciona.split('\n')[0]}`)),
      ...d.descartadas.map((a) => p(`Descartada: ${a.nombre}. ${a.por_que}`)),
    ]
  })
  out.viabilidad = vivas(x.ficha).map((i) => p(`${i.viabilidad ? `${VIABILIDAD[i.viabilidad].emoji} ${VIABILIDAD[i.viabilidad].nombre}` : '⚪ Sin investigar'}: ${i.programa}, ${i.operacion.toLowerCase()}`, i.segs))
  return out
}

/** El acta tal y como se lee: lo escrito a mano manda; si no, lo derivado; si no, lo de la IA. */
export function seccionesVisibles(c: Cierre, x: Fuentes): Record<ClaveSeccion, Seccion> {
  const d = derivadas(x)
  return Object.fromEntries(
    CLAVES.map((k) => {
      const suya = c.secciones[k]
      if (suya?.manual) return [k, suya]
      const deriva = d[k]
      return [k, deriva?.length ? { puntos: deriva, manual: false } : (suya ?? { puntos: [], manual: false })]
    })
  ) as Record<ClaveSeccion, Seccion>
}

export const responsablePorDefecto = (f: Ficha) => f.personas.find((p) => p.papel === 'buffalo')?.nombre || 'Buffalo AI'

/**
 * Junta lo que acaba de escribir la IA con lo que había:
 * - lo que ha tocado una persona se queda como está, y lo que quitó no vuelve;
 * - nada de lo que falta se pierde: los datos «falta», lo que pide la solución elegida y cada
 *   conexión sin confirmar acaban en el seguimiento aunque la IA se los deje;
 * - toda duda tiene responsable y acción.
 */
export function montarCierre(r: RespuestaCierre, x: Fuentes, validos: Set<number>, previo: Cierre | null = null): Cierre {
  let n = previo?.n ?? 0
  const secciones: Cierre['secciones'] = {}
  for (const k of CLAVES) {
    const antes = previo?.secciones[k]
    secciones[k] = antes?.manual ? antes : { puntos: (r.secciones[k] ?? []).map((p) => ({ texto: p.texto, segs: p.segs.filter((s) => validos.has(s)) })), manual: false }
  }

  const pedir: Pedido[] = (previo?.pedir ?? []).filter((p) => p.manual || p.hecho || p.quitado)
  const sumarPedido = (texto: string, para_que: string, imprescindible: boolean) => {
    if (pedir.some((p) => parecidos(p.texto, texto))) return
    pedir.push({ id: `c${++n}`, texto, para_que, imprescindible, hecho: false, manual: false, quitado: false })
  }
  for (const p of r.pedir) sumarPedido(p.texto, p.para_que, p.imprescindible)
  for (const e of listas(x)) for (const texto of e.datos.alternativas.find((a) => a.nombre === e.elegida)?.pedir_al_cliente ?? []) sumarPedido(texto, `Para «${e.elegida}»`, true)

  const dudas: Duda[] = (previo?.dudas ?? []).filter((d) => d.manual || d.resuelta || d.quitada)
  const responsable = responsablePorDefecto(x.ficha)
  const sumarDuda = (texto: string, quien: string, accion: string) => {
    if (dudas.some((d) => parecidos(d.texto, texto))) return
    dudas.push({ id: `c${++n}`, texto, responsable: quien || responsable, accion: accion || 'Aclararlo y apuntar aquí el resultado', resuelta: false, manual: false, quitada: false })
  }
  for (const d of r.dudas) sumarDuda(d.texto, d.responsable, d.accion)
  for (const i of conexionesQuePesan(x)) {
    if (i.viabilidad === 'probado' || i.viabilidad === 'documentado') continue
    if (dudas.some((d) => trataDe(d, i))) continue
    const api = x.apis.find((a) => clavePrograma(a.programa) === clavePrograma(i.programa))
    sumarDuda(`¿Se puede hacer esto con ${i.programa}? ${i.operacion}`, '', api?.datos?.siguiente_paso || `Investigar la API de ${i.programa}`)
  }
  for (const d of x.ficha.datos) {
    if (d.tipo !== 'falta' || d.quitado) continue
    if (!dudas.some((y) => parecidos(y.texto, d.texto))) sumarPedido(d.texto, '', false)
  }

  return {
    n,
    resumen: previo?.resumen_manual ? previo.resumen : r.resumen,
    resumen_manual: previo?.resumen_manual ?? false,
    secciones,
    pedir,
    dudas,
    reformular: r.reformular,
    clasificacion_manual: previo?.clasificacion_manual ?? null,
  }
}

// ——— Lo que puede hacer una persona ———

const id = z.string().min(1).max(20)
const corto = z.string().trim().min(1).max(400)
export const AccionCierreSchema = z.discriminatedUnion('que', [
  z.object({ que: z.literal('resumen'), texto: z.string().trim().min(1).max(4000) }),
  z.object({ que: z.literal('seccion'), clave: z.enum(CLAVES), texto: z.string().max(12_000) }),
  /** Volver a lo que salió solo */
  z.object({ que: z.literal('seccion_auto'), clave: z.enum(CLAVES) }),
  z.object({ que: z.literal('clasificacion'), estado: z.enum(['presupuestar', 'cliente', 'tecnica', 'reformular']).nullable() }),
  z.object({ que: z.literal('pedido_crear'), texto: corto }),
  z.object({ que: z.literal('pedido'), id, texto: corto.optional(), imprescindible: z.boolean().optional(), hecho: z.boolean().optional(), quitado: z.boolean().optional() }),
  z.object({ que: z.literal('duda_crear'), texto: corto, responsable: z.string().trim().max(80).default(''), accion: z.string().trim().max(400).default('') }),
  z.object({ que: z.literal('duda'), id, texto: corto.optional(), responsable: z.string().trim().min(1).max(80).optional(), accion: corto.optional(), resuelta: z.boolean().optional(), quitada: z.boolean().optional() }),
])
export type AccionCierre = z.input<typeof AccionCierreSchema>

export function aplicarAccionCierre(c: Cierre, a: z.output<typeof AccionCierreSchema>, visibles: Record<ClaveSeccion, Seccion>, responsable: string): Cierre {
  switch (a.que) {
    case 'resumen':
      return { ...c, resumen: a.texto, resumen_manual: true }
    case 'seccion': {
      // Una línea por punto. Las que no se han tocado conservan su cita
      const antes = new Map(visibles[a.clave].puntos.map((p) => [p.texto, p.segs]))
      const puntos = a.texto.split('\n').map((l) => l.replace(/^\s*[-•]\s*/, '').trim()).filter(Boolean).slice(0, 60).map((texto) => ({ texto: texto.slice(0, 900), segs: antes.get(texto) ?? [] }))
      return { ...c, secciones: { ...c.secciones, [a.clave]: { puntos, manual: true } } }
    }
    case 'seccion_auto':
      return { ...c, secciones: { ...c.secciones, [a.clave]: { puntos: c.secciones[a.clave]?.puntos ?? [], manual: false } } }
    case 'clasificacion':
      return { ...c, clasificacion_manual: a.estado }
    case 'pedido_crear':
      return { ...c, n: c.n + 1, pedir: [...c.pedir, { id: `c${c.n + 1}`, texto: a.texto, para_que: '', imprescindible: true, hecho: false, manual: true, quitado: false }] }
    case 'pedido': {
      const { que: _q, id: cual, ...cambios } = a
      return { ...c, pedir: c.pedir.map((p) => (p.id === cual ? { ...p, ...limpio(cambios), manual: true } : p)) }
    }
    case 'duda_crear':
      return { ...c, n: c.n + 1, dudas: [...c.dudas, { id: `c${c.n + 1}`, texto: a.texto, responsable: a.responsable || responsable, accion: a.accion || 'Aclararlo y apuntar aquí el resultado', resuelta: false, manual: true, quitada: false }] }
    case 'duda': {
      const { que: _q, id: cual, ...cambios } = a
      return { ...c, dudas: c.dudas.map((d) => (d.id === cual ? { ...d, ...limpio(cambios), manual: true } : d)) }
    }
  }
}
const limpio = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>

// ——— En texto ———

/** El documento de seguimiento que se manda al cliente: todo lo que hay que pedirle, en un solo sitio. */
export function seguimientoEnTexto(c: Cierre, r: Pick<Reunion, 'nombre'>): { asunto: string; cuerpo: string } {
  const abiertos = c.pedir.filter((p) => !p.hecho && !p.quitado)
  const linea = (p: Pedido, i: number) => `${i + 1}. ${p.texto}${p.para_que && !p.para_que.startsWith('Para «') ? ` (${p.para_que.replace(/\.$/, '').replace(/^./, (l) => l.toLowerCase())})` : ''}`
  const primero = abiertos.filter((p) => p.imprescindible)
  const resto = abiertos.filter((p) => !p.imprescindible)
  return {
    asunto: 'Lo que necesitamos para preparar vuestra propuesta',
    cuerpo: [
      `Hola, ${r.nombre.split(' ')[0]}:`,
      'Gracias por la reunión. Para preparar la propuesta necesitamos lo siguiente:',
      [...primero, ...resto].map(linea).join('\n') || 'No nos falta nada por ahora.',
      primero.length && resto.length ? `Lo más urgente ${primero.length === 1 ? 'es el primer punto' : `son los ${primero.length} primeros puntos`}: sin eso no podemos avanzar.` : '',
      'Si algo no lo tenéis a mano, decidnos quién nos puede ayudar.',
      'Un saludo,\nBuffalo AI',
    ]
      .filter(Boolean)
      .join('\n\n'),
  }
}

export function cierreEnTexto(c: Cierre, x: Fuentes, cl: Clasificacion): string {
  const s = seccionesVisibles(c, x)
  const pedir = c.pedir.filter((p) => !p.quitado)
  const dudas = c.dudas.filter((d) => !d.quitada)
  return [
    // En lista: el historial del lead enseña los tres primeros puntos, y el estado tiene que ser uno
    [`${CLASIFICACION[cl.estado].emoji} ${CLASIFICACION[cl.estado].nombre}`, ...(cl.estado === 'presupuestar' ? [] : cl.motivos)].map((m) => `- ${m}`).join('\n'),
    `${MODALIDAD_LABEL[x.reunion.modalidad]} con ${x.reunion.nombre}${x.reunion.empresa ? ` (${x.reunion.empresa})` : ''}`,
    c.resumen,
    ...SECCIONES.map((sec, i) => {
      const lineas =
        sec.clave === 'pendiente' && !s.pendiente.manual
          ? [...pedir.map((p) => `[${p.hecho ? 'x' : ' '}] ${p.texto}${p.imprescindible ? ' (imprescindible)' : ''}`), ...dudas.map((d) => `[${d.resuelta ? 'x' : ' '}] ${d.texto} → ${d.responsable}: ${d.accion}`)]
          : s[sec.clave].puntos.map((p) => p.texto)
      return `${i + 1}. ${sec.nombre.toUpperCase()}\n${lineas.length ? lineas.map((l) => `- ${l}`).join('\n') : 'No se ha hablado de esto.'}`
    }),
  ]
    .filter(Boolean)
    .join('\n\n')
}
