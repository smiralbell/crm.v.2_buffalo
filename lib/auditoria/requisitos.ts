/** Qué hay que saber para poder presupuestar: lo común a todo proyecto y lo propio de cada tipo. */

export const AREAS = [
  { clave: 'empresa', nombre: 'Información de la empresa' },
  { clave: 'objetivo', nombre: 'Objetivo del proyecto' },
  { clave: 'funcionamiento', nombre: 'Funcionamiento actual' },
  { clave: 'herramientas', nombre: 'Herramientas utilizadas' },
  { clave: 'volumen', nombre: 'Volumen de trabajo' },
  { clave: 'reglas', nombre: 'Reglas de negocio' },
  { clave: 'excepciones', nombre: 'Excepciones y errores' },
  { clave: 'integraciones', nombre: 'Integraciones' },
  { clave: 'resultado', nombre: 'Resultado esperado' },
  { clave: 'pendientes', nombre: 'Requisitos pendientes' },
] as const
export type Area = (typeof AREAS)[number]['clave']
export const CLAVES_AREA = AREAS.map((a) => a.clave) as [Area, ...Area[]]

export const TIPOS_PROYECTO = [
  { clave: 'documentos', nombre: 'Lectura de documentos y pedidos' },
  { clave: 'voz', nombre: 'Agente de voz' },
  { clave: 'chat', nombre: 'Chat o WhatsApp' },
  { clave: 'ventas', nombre: 'CRM y ventas' },
  { clave: 'agenda', nombre: 'Citas y agenda' },
  { clave: 'conocimiento', nombre: 'Asistente con documentación' },
  { clave: 'informes', nombre: 'Datos e informes' },
  { clave: 'web', nombre: 'Web o aplicación' },
] as const
export type TipoProyecto = (typeof TIPOS_PROYECTO)[number]['clave']
export const CLAVES_TIPO = TIPOS_PROYECTO.map((t) => t.clave) as [TipoProyecto, ...TipoProyecto[]]

type Def = [id: string, area: Area, texto: string]

const COMUNES: Def[] = [
  ['actividad', 'empresa', 'A qué se dedica y a quién vende'],
  ['tamano', 'empresa', 'Cuántas personas son y cómo se organizan'],
  ['decide', 'empresa', 'Quién decide y quién usará el sistema'],
  ['problema', 'objetivo', 'Qué problema quiere resolver primero'],
  ['mejora', 'objetivo', 'Qué espera ganar: tiempo, errores, ventas'],
  ['plazo', 'objetivo', 'Para cuándo lo necesita'],
  ['pasos', 'funcionamiento', 'Cómo se hace hoy, paso a paso'],
  ['quien_hace', 'funcionamiento', 'Quién lo hace y cuánto tarda'],
  ['programas', 'herramientas', 'Con qué programas se trabaja'],
  ['modalidad', 'herramientas', 'Versión de cada programa y si está en la nube o en un equipo propio'],
  ['cantidad', 'volumen', 'Cuántos casos hay al día o al mes'],
  ['picos', 'volumen', 'Si hay épocas u horas con más carga'],
  ['criterios', 'reglas', 'Con qué criterios se decide en cada caso'],
  ['revision', 'reglas', 'Qué tiene que revisar una persona antes de darlo por bueno'],
  ['raros', 'excepciones', 'Qué casos raros se dan y cómo se resuelven'],
  ['si_falla', 'excepciones', 'Qué pasa si algo falla y a quién se avisa'],
  ['conexion', 'integraciones', 'Con qué programas hay que conectarse y para hacer qué'],
  ['acceso', 'integraciones', 'Quién puede dar los accesos y permisos'],
  ['entrega', 'resultado', 'Qué tiene que hacer o entregar el sistema'],
  ['donde', 'resultado', 'Dónde lo van a ver o recibir'],
  ['ejemplos', 'pendientes', 'Ejemplos reales que nos tienen que enviar'],
  ['contacto', 'pendientes', 'Persona de contacto para lo técnico'],
]

const POR_TIPO: Record<TipoProyecto, Def[]> = {
  documentos: [
    ['formatos', 'funcionamiento', 'Por dónde llegan los documentos y en qué formatos'],
    ['campos', 'reglas', 'Qué datos hay que sacar de cada documento'],
    ['remitentes', 'excepciones', 'Qué pasa con un cliente o un producto que no existe en el programa'],
    ['registro', 'resultado', 'Dónde se graban los datos y en qué estado: borrador o definitivo'],
  ],
  voz: [
    ['llamadas', 'volumen', 'Cuántas llamadas hay y cuánto duran'],
    ['horario_voz', 'reglas', 'En qué horario atiende y en qué idiomas'],
    ['traspaso_voz', 'excepciones', 'Cuándo y a quién pasa la llamada a una persona'],
    ['numero', 'integraciones', 'Qué número y qué centralita se usan'],
  ],
  chat: [
    ['canal', 'herramientas', 'Por qué canales escriben los clientes y con qué número o cuenta'],
    ['temas', 'reglas', 'Qué puede contestar y qué no'],
    ['traspaso_chat', 'excepciones', 'Cuándo pasa la conversación a una persona'],
  ],
  ventas: [
    ['entradas', 'funcionamiento', 'De dónde llegan los contactos'],
    ['etapas', 'reglas', 'Qué etapas tiene una venta y cuándo cambia'],
    ['seguimiento', 'reglas', 'Cómo y cuándo se hace el seguimiento'],
  ],
  agenda: [
    ['calendario', 'herramientas', 'Qué calendario o programa de citas se usa'],
    ['reglas_cita', 'reglas', 'Duración, huecos y quién atiende cada tipo de cita'],
    ['cambios', 'excepciones', 'Cómo se cambian y anulan las citas'],
  ],
  conocimiento: [
    ['fuentes', 'herramientas', 'Qué documentación hay, dónde está y en qué formato'],
    ['actualiza', 'reglas', 'Quién la actualiza y cada cuánto'],
    ['permisos', 'reglas', 'Quién puede ver qué'],
  ],
  informes: [
    ['origenes', 'herramientas', 'De dónde salen los datos'],
    ['indicadores', 'resultado', 'Qué cifras quieren ver'],
    ['frecuencia', 'resultado', 'Cada cuánto y quién las recibe'],
  ],
  web: [
    ['usuarios', 'resultado', 'Quién la usará y qué podrá hacer'],
    ['actual', 'herramientas', 'Qué hay ahora: web, dominio y alojamiento'],
    ['contenidos', 'pendientes', 'Quién aporta textos, imágenes y marca'],
  ],
}

export type EstadoRequisito = 'falta' | 'parcial' | 'confirmado' | 'no_aplica'
export type Requisito = {
  id: string
  area: Area
  texto: string
  estado: EstadoRequisito
  segs: number[]
  /** Lo ha puesto una persona: la IA no lo cambia */
  manual: boolean
  /** Propio de esta reunión, no de la lista común */
  propio: boolean
  /** Era de un tipo de proyecto que se ha quitado: se guarda, pero no cuenta */
  fuera?: boolean
}

const sinFuera = (r: Requisito | undefined) => (r?.fuera ? { ...r, fuera: undefined } : r)

/** La lista que toca según el tipo de proyecto, conservando lo ya sabido. */
export function requisitosPara(tipos: TipoProyecto[], actuales: Requisito[]): Requisito[] {
  const previos = new Map(actuales.map((r) => [r.id, r]))
  const defs = [...COMUNES, ...TIPOS_PROYECTO.filter((t) => tipos.includes(t.clave)).flatMap((t) => POR_TIPO[t.clave])]
  const lista = defs.map(([id, area, texto]) => sinFuera(previos.get(id)) ?? { id, area, texto, estado: 'falta' as const, segs: [], manual: false, propio: false })
  const ids = new Set(lista.map((r) => r.id))
  // Lo que ya se sabía de un tipo que se ha quitado se guarda, pero deja de contar
  return [...lista, ...actuales.filter((r) => !ids.has(r.id)).map((r) => (r.propio ? r : { ...r, fuera: true }))]
}

export type Cobertura = { confirmados: number; aplicables: number; porcentaje: number; areas: { clave: Area; nombre: string; confirmados: number; aplicables: number }[] }

/** Confirmados entre los que se aplican. Lo que está a medias no cuenta. */
export function cobertura(reqs: Requisito[]): Cobertura {
  const cuentan = reqs.filter((r) => r.estado !== 'no_aplica' && !r.fuera)
  const ok = cuentan.filter((r) => r.estado === 'confirmado')
  return {
    confirmados: ok.length,
    aplicables: cuentan.length,
    porcentaje: cuentan.length ? Math.round((ok.length / cuentan.length) * 100) : 0,
    areas: AREAS.map((a) => ({
      ...a,
      confirmados: ok.filter((r) => r.area === a.clave).length,
      aplicables: cuentan.filter((r) => r.area === a.clave).length,
    })),
  }
}
