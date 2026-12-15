import type { BrainUsage, Gravedad } from '@/lib/retencion/qa/types'

/**
 * Vigilancia del cliente: un solo flujo al día que cuenta TODAS las conversaciones y
 * llamadas sin IA, las revisa una a una contra las normas y saca un semáforo con reglas fijas.
 */

export type Estado = 'verde' | 'naranja' | 'rojo' | 'gris'

export const ESTADO_EMOJI: Record<Estado, string> = { verde: '🟢', naranja: '🟠', rojo: '🔴', gris: '⚪' }
export const ESTADO_LABEL: Record<Estado, string> = { verde: 'Todo bien', naranja: 'Mejorar cuando podáis', rojo: 'Hacer hoy', gris: 'Sin verificar' }

/** Cómo se leen las conversaciones de una fuente del MCP (lo detecta la IA una vez y se comprueba). */
export type SourceMap = {
  /** conversaciones, llamadas… (texto libre, para el informe) */
  fuente: string
  servidor: string
  list_tool: string
  /** Argumentos de la lista; admite {desde} {hasta} {desde_fecha} {hasta_fecha} {pagina} {offset} {limite} */
  list_args: Record<string, unknown>
  /** Ruta al array de elementos dentro de la respuesta ("" = la raíz, null = buscarlo solo) */
  items_path: string | null
  id_field: string
  date_field: string | null
  /** La herramienta ya filtra por fecha (si no, se filtra aquí con date_field) */
  date_filter: boolean
  page_mode: 'none' | 'page' | 'offset'
  page_size: number
  detail_tool: string | null
  detail_id_arg: string | null
  /** No es un listado por actividad (p. ej. leads por fecha de alta): puede dejarse conversaciones fuera */
  aproximado?: boolean
  /** Qué se queda fuera con esta aproximación */
  nota?: string | null
  /** La lista se pide día a día (la herramienta recibe un solo día: {fecha} / {fecha_dma}) */
  por_dia?: boolean
  /** Expresión regular con un grupo que saca el id del campo id_field (p. ej. el teléfono de «34600…_03-12-2026.log»); lo que no encaja se descarta */
  id_pattern?: string | null
  /** Argumentos fijos de la herramienta de detalle (p. ej. {"por_pagina": 500}) */
  detail_args?: Record<string, unknown>
  /** Argumento de página de la herramienta de detalle, para leer la conversación entera si viene en varias páginas */
  detail_page_arg?: string | null
  /** Lo que el detalle solo resume (p. ej. llamadas sin transcripción) se abre entero con esta herramienta */
  detail_follow?: { tool: string; arg: string; items_path: string | null; id_field: string } | null
}

/** Sube cuando cambia la forma de detectar: los mapas anteriores se vuelven a detectar solos. */
export const MAP_VERSION = 4

export type VigMapping = {
  sources: SourceMap[]
  /** Si no se pueden contar las conversaciones de un día, por qué (y qué falta en el MCP) */
  problema: string | null
  checked_at: string | null
  /** Herramientas del MCP que parecen listar conversaciones, mensajes o llamadas y no se están contando */
  sin_contar?: string[]
  /** Con qué versión de la detección se hizo (ver MAP_VERSION) */
  version?: number
}

export type VigConfig = {
  enabled: boolean
  mapping: VigMapping | null
  max_conversaciones: number
  /** Modelo de OpenRouter que lee las conversaciones (null = el de por defecto) */
  model: string | null
  /** Segunda lectura de cada incumplimiento por otro auditor antes de darlo por bueno */
  verificar: boolean
  /** El parte de la mañana va a los socios (en su mensaje de todos los clientes) */
  wa_socios: boolean
  /** Además (o en vez de a los socios), estos números de WhatsApp reciben el parte de este cliente */
  wa_numeros: string[]
  /** Al terminar una revisión a mano o una prueba, también se manda su resultado (marcado como tal) */
  wa_manual: boolean
}

/** Números de WhatsApp limpios (solo cifras, de 8 a 15), sin repetir. */
export function cleanPhones(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\n]+/) : []
  return Array.from(new Set(list.map((x) => String(x ?? '').replace(/\D/g, '')).filter((x) => x.length >= 8 && x.length <= 15))).slice(0, 20)
}

/** Cada revisión lee las conversaciones nuevas desde la anterior: como mucho, las 200 más recientes. */
export const DEFAULT_VIG_CONFIG: VigConfig = { enabled: false, mapping: null, max_conversaciones: 200, model: null, verificar: true, wa_socios: true, wa_numeros: [], wa_manual: true }

/** Una conversación o llamada del día, tal como la cuenta el recuento. */
export type CensusItem = {
  fuente: string
  id: string
  at: string | null
  /** Lo que trae la lista (por si no hay herramienta de detalle) */
  raw: unknown
  /** Día a día: si el contacto tuvo actividad en varios días del periodo, el más antiguo (se lee desde ahí) */
  desde?: string | null
}

/** Quién es la persona de la conversación (solo lo ve la dirección: socios y administradores). */
export type Contacto = { nombre: string | null; telefono: string | null; dni: string | null; email: string | null }

/** Lo que hubo en el periodo para un contacto, contado por el sistema (sin IA). */
export type Actividad = {
  conversaciones: number
  mensajes: number
  llamadas: number
  primera: string | null
  ultima: string | null
  /** Mensajes escritos por una persona del equipo (la IA se apaga) y llamadas transferidas */
  despacho?: number
  transferidas?: number
  /** Mensajes escritos por la persona y mensajes que dicen quién los escribió */
  de_la_persona?: number
  con_emisor?: number
}

/** Lo que se vio de una norma concreta en una conversación. */
export type Hallazgo = {
  codigo: string
  /** El texto de la norma tal como estaba al revisar */
  regla: string | null
  resultado: 'incumple' | 'duda'
  porque: string | null
  cita: string | null
}

export type VigFase = 'mapa' | 'recuento' | 'revision' | 'cierre'

export type Coverage = {
  verificable: boolean
  /** El recuento es una aproximación (el MCP no lista por fecha de actividad): puede faltar alguna */
  aproximado?: boolean
  /** Por qué no se puede verificar, o qué limita la cobertura */
  motivo: string | null
  total: number
  revisadas: number
  sin_leer: number
  /** La lista llegó al tope de páginas o de conversaciones */
  truncado: boolean
  por_fuente: Record<string, number>
  /** Periodo revisado (desde la revisión anterior); falta en las revisiones antiguas */
  desde?: string
  hasta?: string
  /** Cuántas nuevas había en el periodo y si se cogieron solo las más recientes (el tope) */
  encontradas?: number
  recortado?: boolean
  /** Teléfonos del listado que no tienen ninguna conversación (p. ej. un aviso vacío de WhatsApp): no cuentan en el total */
  sin_conversacion?: number
  /** Por qué falló una de las que quedan sin revisar */
  error_ejemplo?: string
}

export type Veredicto = 'bien' | 'incumple' | 'dudosa' | 'error'

/** La experiencia de la persona en una conversación (independiente de las normas). */
export type Tono = 'positivo' | 'neutro' | 'negativo'
export type Resuelta = 'si' | 'parcial' | 'no' | 'sin_peticion'
export type Friccion = 'repite_lo_mismo' | 'no_le_entienden' | 'pide_persona' | 'cuelga_a_mitad' | 'frustracion'
export type MotivoDerivacion = 'lo_pidio_la_persona' | 'el_agente_no_supo' | 'tema_fuera_del_alcance' | 'queja_o_enfado' | 'cierre_comercial' | 'otro'

/** Qué vino a buscar la persona */
export type Peticion = 'cita' | 'precio' | 'informacion_de_su_caso' | 'consulta_nueva' | 'hablar_con_persona' | 'pago_o_documentos' | 'queja' | 'otro'
/** Por qué no suena a persona */
export type NaturalidadMotivo = 'frases_de_robot' | 'respuestas_largas' | 'repeticiones' | 'tono_frio'
/** Si acaba en el equipo: era lo previsto o la IA no supo */
export type Causa = 'proceso' | 'ia_no_supo'
/** Lo que se sabe sin IA: el equipo escribió (y la IA se apagó), llamada transferida y señales del registro del cliente */
export type SenalesSistema = { despacho: boolean; transferida: boolean; log: Record<string, number> }

export type Experiencia = {
  /** Tono de la persona al entrar y al salir */
  inicio: Tono | null
  final: Tono | null
  /** Satisfacción con la atención, de -1 a 1 (falta en las revisiones antiguas, como lo demás opcional) */
  satisfaccion_inicio?: number | null
  satisfaccion_final?: number | null
  peticion?: Peticion | null
  detalle_resolucion?: string | null
  naturalidad_motivos?: NaturalidadMotivo[]
  naturalidad_detalle?: string | null
  causa_derivacion?: Causa | null
  sistema?: SenalesSistema | null
  /** La persona no escribió ni dijo nada: solo le llegó un mensaje (recordatorio, plantilla…) */
  sin_respuesta?: boolean
  /** ¿Se resolvió lo que pedía? */
  resuelta: Resuelta | null
  friccion: Friccion[]
  /** 1-5: cuánto suena a persona real (5) o a robot (1) */
  naturalidad: number | null
  /** Acaba pasando (o se le ofrece pasar) a una persona del equipo */
  derivada: boolean
  motivo_derivacion: MotivoDerivacion | null
  detalle_derivacion: string | null
}

/** Lo anterior, sumado para un día, una prueba o una semana. */
export type ExperienciaMetrics = {
  analizadas: number
  inicio: Record<Tono, number>
  final: Record<Tono, number>
  /** Entraron peor de lo que salieron / al revés */
  mejoran: number
  empeoran: number
  resueltas: Record<Resuelta, number>
  /** Sí / (sí + parcial + no), en %; null si ninguna traía una petición */
  pct_resueltas: number | null
  friccion: Partial<Record<Friccion, number>>
  con_friccion: number
  naturalidad_media: number | null
  roboticas: number
  derivadas: number
  pct_derivadas: number | null
  motivos: Partial<Record<MotivoDerivacion, number>>
  /** Lo siguiente falta en las revisiones antiguas */
  comparables?: number
  /** Cuántas contestaron (las preguntas sobre la persona se cuentan sobre estas) y cuántas no */
  participan?: number
  sin_respuesta?: number
  /** Reparto de la nota de naturalidad: 4-5, 3 y 1-2 */
  naturales?: number
  correctas?: number
  satisfaccion?: { medidas: number; inicio: number | null; final: number | null; diferencia: number | null }
  peticiones?: Partial<Record<Peticion, { total: number; resueltas: number }>>
  senales_log?: Record<string, number>
  naturalidad_motivos?: Partial<Record<NaturalidadMotivo, number>>
  al_equipo?: number
  despacho?: number
  transferidas?: number
  causas?: { proceso: number; ia_no_supo: number; despacho: number }
}

export type PreguntaId = 'satisfaccion' | 'resolucion' | 'friccion' | 'naturalidad' | 'persona'

/** Una de las cinco preguntas, ya contestada */
export type Pregunta = {
  id: PreguntaId
  titulo: string
  pregunta: string
  /** Cuándo salta el aviso */
  regla: string
  valor: string
  detalle: string[]
  /** El dato de la semana anterior, si se compara */
  antes: string | null
  /** Por qué salta el aviso, o null */
  alerta: string | null
}

/** Una instrucción del prompt del asistente que se saltó, con la prueba de las dos partes. */
export type FalloManual = { instruccion: string; cita: string; porque: string; gravedad: Gravedad }
/** Algo que tenía que pasar por detrás (guardar la cita, mandar el correo…) y lo que se vio al comprobarlo. */
export type Accion = { que: string; cita: string; estado: 'hecho' | 'no_hecho' | 'no_se_sabe'; detalle: string | null }
/** Una frase que una persona no habría dicho, y cómo la habría dicho. */
export type FraseRara = { cita: string; porque: string; mejor: string }
/** Algo que el agente prometió para después: se comprueba cuando vence. */
export type Promesa = { que: string; cita: string; vence: string; estado: 'pendiente' | 'cumplida' | 'incumplida' | 'no_se_sabe'; detalle: string | null }

/** Lo que se mira de cada conversación además de las normas. */
export type Analisis = {
  /** Se pudo leer el prompt del asistente para compararlo */
  con_manual: boolean
  manual: FalloManual[]
  sistema: Accion[]
  humano: FraseRara[]
  /** Qué habría hecho mejor el mejor empleado, o null */
  mejorable: string | null
  /** Qué tiene que hacer HOY alguien del equipo por esta persona, o null */
  urgente: string | null
  promesas: Promesa[]
}

/** Códigos de los fallos que no salen de una norma */
export const CODIGO_PROMPT = 'PROMPT'
export const CODIGO_SISTEMA = 'SISTEMA'

/** Algo que hay que hacer: «hoy» (alguien afectado o algo roto) o «mejorar» cuando se pueda. */
export type Tarea = {
  nivel: 'hoy' | 'mejorar'
  tipo: 'sistema' | 'persona' | 'promesa' | 'silencio' | 'fallo' | 'repetido' | 'humano'
  texto: string
  fuente?: string
  conv_id?: string
}

/** Un fallo que se repite, con el cambio del prompt ya escrito. */
export type Repetido = { titulo: string; veces: number; ejemplos: string[]; cambio: string | null }

/** Una conversación inventada del examen del revisor: unas bien hechas y otras con un fallo escondido. */
export type CasoExamen = {
  titulo: string
  conversacion: string
  /** El fallo escondido, o null si está bien hecha */
  fallo: string | null
  /** null mientras no se ha corregido */
  ok: boolean | null
  /** Lo que dijo el revisor */
  dijo: string
}

export type ExamenRevisor = {
  estado: 'en_marcha' | 'hecho' | 'error'
  hechos: number
  total: number
  aciertos: number
  casos: CasoExamen[]
  at: string
  error: string | null
  coste_usd: number | null
}

/** De qué tipo de consulta es una conversación y si se siguió la instrucción de ese tipo. */
export type TipoEnConv = {
  /** El nombre tal como lo puso la IA (se enlaza con el tipo del cliente al leerlo) */
  nombre: string
  /** Qué quería y cómo acabó, sin datos personales */
  resumen: string | null
  instruccion?: { cumple: 'si' | 'parcial' | 'no' | null; porque: string | null; cita: string | null } | null
}

export type ConvReview = {
  fuente: string
  conv_id: string
  at: string | null
  veredicto: Veredicto
  normas: string[]
  gravedad: Gravedad | null
  motivo: string
  nota: number | null
  resultado: string | null
  mejora: string | null
  /** Cita literal de la conversación que prueba el incumplimiento (comprobada contra el texto) */
  evidencia?: string | null
  /** Lo que dijo la segunda lectura del incumplimiento */
  verificacion?: string | null
  /** Satisfacción, petición resuelta, fricción, naturalidad y paso a una persona */
  experiencia?: Experiencia | null
  /** Tipo de consulta y si se siguió su instrucción (falta en las revisiones antiguas) */
  tipo?: TipoEnConv | null
  /** Norma por norma, lo que falló o quedó en duda y por qué */
  hallazgos?: Hallazgo[] | null
  contacto?: Contacto | null
  actividad?: Actividad | null
  /** Prompt, sistema, lado humano y promesas (falta en las revisiones antiguas) */
  analisis?: Analisis | null
  /** La dirección revisó un fallo y dijo que estaba bien (se puede deshacer) */
  correccion?: { id: string; autor: string; explicacion: string; cuando: string; codigos: string[] } | null
}

export type TicketAbierto = { id: string; titulo: string; estado: string; prioridad: string; creado: string }

export type DayMetrics = {
  conversaciones: number
  revisadas: number
  bien: number
  incumplen: number
  dudosas: number
  sin_leer: number
  nota_media: number | null
  normas_comprobadas: number
  incidencias_abiertas: number
  incidencias_nuevas: number
  tickets_abiertos: number
  tickets_urgentes: number
  /** Cuáles eran, para poder ir a ellos */
  tickets_lista?: TicketAbierto[]
  /** Lo que sumó la actividad de los contactos revisados */
  actividad?: { contactos: number; conversaciones: number; mensajes: number; llamadas: number } | null
  por_resultado: Record<string, number>
  /** La experiencia de las personas (no entra en el semáforo) */
  experiencia?: ExperienciaMetrics | null
  /** Lo que hay que hacer, lo urgente primero (falta en las revisiones antiguas) */
  hacer?: Tarea[]
  /** Fallos que se repiten esta semana */
  repetidos?: Repetido[]
}

/**
 * Lo que sacó cada nodo en una ejecución (para volver a verla nodo a nodo desde el Historial).
 * Lo demás (disparador, estado) sale de la propia ejecución.
 */
export type VigNodos = {
  recuento?: {
    fuentes: { fuente: string; herramienta: string; encontradas: number; modo: string }[]
    /** Herramientas del MCP que parecen listar cosas y no se cuentan */
    sin_contar?: string[]
  }
  revision?: {
    normas: { code: string; regla: string; gravedad: string }[]
    modelo: string
    verificar: boolean
    /** Herramienta de la base de conocimiento con la que se comprobaron los datos (null: no había) */
    base_conocimiento?: string | null
    /** De qué herramientas del MCP salió el prompt del asistente (vacío: no se pudo leer) */
    manual?: string[]
  }
  whatsapp?: {
    cuando: string
    /** parte = el de cada mañana · manual = al terminar una revisión a mano · prueba = al terminar una prueba */
    origen: 'parte' | 'manual' | 'prueba'
    destinos: string[]
    texto: string
    fallos?: { numero: string; error: string }[]
    /** Por qué no se mandó */
    omitido?: string
  }
}

export type VigRun = {
  id: string
  day: string
  /** «prueba»: una revisión de ensayo (últimas N conversaciones); no cuenta para el semáforo, el parte ni la semana */
  trigger: 'manual' | 'cron' | 'prueba'
  status: 'running' | 'ok' | 'error' | 'stopped'
  estado: Estado | null
  razones: string[]
  coverage: Coverage | null
  metrics: DayMetrics | null
  /** `cost_usd`: lo gastado hasta ahora, en directo */
  progress: {
    done: number
    total: number
    cost_usd?: number | null
    /** En qué paso va: entender el MCP, contar, revisar una a una o cerrar el día */
    fase?: VigFase
    /** Qué está haciendo ahora mismo (p. ej. «página 3 · 120 encontradas») */
    detalle?: string
    /** Encontradas en el recuento (antes de quedarse con las más recientes) */
    encontradas?: number
  } | null
  usage: BrainUsage | null
  error: string | null
  started_at: string
  finished_at: string | null
  nodos: VigNodos | null
}

export type WeeklyItem = {
  titulo: string
  detalle: string
  conversaciones: string[]
  impacto: Gravedad
  esfuerzo: Gravedad
  norma_propuesta: string | null
}

export type WeeklyOutput = {
  estado: Estado
  resumen: string
  numeros: Record<string, string | number>
  fallos: string[]
  calidad: string[]
  bien: string[]
  mejoras: WeeklyItem[]
  proximos_pasos: string[]
  /** Las cinco preguntas de la semana (falta en los informes antiguos) */
  preguntas?: Pregunta[] | null
}

export type VigWeekly = {
  id: string
  week_start: string
  status: 'running' | 'ok' | 'error' | 'stopped'
  output: WeeklyOutput | null
  usage: BrainUsage | null
  error: string | null
  started_at: string
  finished_at: string | null
}
