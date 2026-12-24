import { notificationTools } from '@/lib/notifications/tools'
import { PERSON_CONTEXT_TOOL } from '@/lib/telegram-agent/person-context'
import { TASK_TOOLS } from '@/lib/telegram-agent/task-tools'
import { AGENT_TOOLS, DB_TOOLS, DIRECT_ACTIONS, READ_ONLY, SECRETARIA_TOOLS, type ToolSchema } from '@/lib/telegram-agent/tools'
import { VIGILANCIA_TOOLS } from '@/lib/telegram-agent/vigilancia-tools'
import { TEMAS } from './guia'

/**
 * Las herramientas del MCP del CRM: las mismas que usa el agente de los socios (una nueva allí sale aquí
 * sola) y las propias del MCP (guía, API del CRM, clientes y confirmar borrados).
 */

export type Herramienta = {
  name: string
  description: string
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  lectura: boolean
  /** Borra, o manda algo fuera del CRM: la aplicación debería pedir permiso */
  delicada?: boolean
}

const h = (name: string, description: string, properties: Record<string, unknown>, required: string[], extra: Pick<Herramienta, 'lectura' | 'delicada'>): Herramienta => ({
  name,
  description,
  inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}) },
  ...extra,
})

/** El agente la hace directamente; aquí, sin confirm=true, solo enseña cómo quedaría. */
export const CON_VISTA_PREVIA = 'create_calendar_meeting'

/** No tienen sentido aquí: son del chat de Telegram/WhatsApp, o llaman a otra IA para lo que ya hace esta. */
const FUERA = new Set([
  'run_domain_agent',
  'enviar_documento',
  'mis_instrucciones',
  'instruccion_guardar',
  'instruccion_cambiar',
  'instruccion_quitar',
])

/** Textos propios donde el del agente habla de botones de Telegram o de «este chat». */
const TEXTOS: Record<string, string> = {
  solicitar_borrado: 'Primer paso para borrar filas. NO borra: devuelve un id, cuántas filas son y una muestra. Enséñaselo a la persona y, solo con su sí, usa confirmar_borrado. Se puede deshacer 7 días.',
  solicitar_sql_destructivo: 'Pide ejecutar SQL que no se puede deshacer (DROP, TRUNCATE, ALTER … DROP COLUMN). NO se ejecuta: la persona lo aprueba en el CRM → Conectar IA, en 15 minutos. Solo si solicitar_borrado no sirve.',
  tareas_borrar: 'Primer paso para borrar una tarea. NO la borra: devuelve un id; con el sí de la persona, usa confirmar_borrado. Si solo hay que quitarla de en medio, mejor moverla a hecha.',
  instrucciones_listar: 'Las instrucciones permanentes que los socios le han dado al agente de Telegram y WhatsApp.',
  instrucciones_borrar: 'Primer paso para borrar una instrucción del agente. Devuelve un id; con el sí de la persona, usa confirmar_borrado.',
  avisos_programar: 'Programa un aviso por Telegram a los socios. tipo "texto": manda el texto tal cual. tipo "tarea": a esa hora el agente del CRM hace la tarea y manda el resultado.',
  borrados_pendientes: 'Lo que has pedido borrar y sigue sin confirmar o sin aprobar.',
  deshacer: 'Deshace un cambio hecho por este MCP: un borrado de filas, un alta, un cambio, una nota, una tarea… Con listar=true enseña los últimos. Sin id, el último. Solo si la persona lo pide.',
  db_ejecutar_sql: 'SQL de escritura que no borra (INSERT, UPDATE con joins, CREATE TABLE, ALTER TABLE ADD COLUMN…). Una sola orden. No se puede deshacer: si puedes, usa db_insertar o db_actualizar. Para borrar, solicitar_borrado.',
  send_email: 'Manda un correo desde la cuenta de Buffalo. Sin confirm=true solo enseña cómo quedaría: confírmalo con la persona y vuelve a llamar con confirm=true.',
  get_company_snapshot: 'La foto de la empresa ahora mismo: leads por estado, proyectos, facturación, caja, tickets y pipeline en cifras. Buena para «¿cómo vamos?».',
  get_finance_brief: 'Resumen de finanzas: MRR, dinero en caja, facturas pendientes de cobro y alertas.',
  get_bank_recent: 'Los últimos movimientos del banco: fecha, concepto e importe (positivo, entra; negativo, sale).',
  search_leads: 'Busca leads por nombre, empresa, correo, teléfono o notas. Devuelve su id, estado y contacto.',
  get_lead_detail: 'La ficha de un lead por su id: contacto, estado, notas, configuración y sus proyectos.',
  search_contacts: 'Busca contactos por nombre, empresa, correo o teléfono. Cada lead tiene un contacto.',
  search_tickets: 'Busca tickets de soporte por título, descripción, estado o quién lo abrió.',
  search_invoices: 'Busca facturas por cliente o por número (BUF-…).',
  search_proyectos: 'Busca proyectos por nombre, tipo o estado (development, active, paused, churned).',
  get_proyecto_detail: 'La ficha de un proyecto por su id: datos, tickets y tareas por estado.',
  get_pipeline_brief: 'El embudo de ventas: cuántas tarjetas y cuánto dinero hay en cada etapa.',
  append_lead_note: 'Añade una nota al historial de un lead.',
  update_lead_estado: 'Cambia el estado de un lead: frio, caliente, reunion, propuesta, negociando, cerrado, activo o perdido. No mueve la tarjeta del kanban (pipeline_cards).',
  create_contact_and_lead: 'Da de alta un contacto con su lead. Busca antes con search_contacts para no repetirlo.',
  ticket_reply: 'Escribe una respuesta en un ticket y, si quieres, cambia su estado.',
  ticket_set_status: 'Cambia el estado de un ticket: open, in_progress, resolved o closed.',
  create_project_task: 'Crea una tarea sencilla en el tablero de un proyecto. Para poner persona, fecha o subtareas, usa tareas_crear.',
  update_proyecto_status: 'Cambia el estado de un proyecto: development, active, paused o churned (se ha ido).',
  create_calendar_meeting: 'Crea una reunión en Google Calendar con enlace de Meet e invita por correo. Sin confirm=true solo enseña cómo quedaría; fecha_iso en ISO 8601 con zona de Madrid.',
  vigilancia_pdf: 'El PDF de la vigilancia de un cliente, como enlace de descarga. tipo "dia" (por defecto): el último día revisado, con casos, normas y contactos; tipo "semana": el informe semanal.',
  instrucciones_guardar: 'Guarda una instrucción permanente para el agente de los socios de Telegram y WhatsApp (no para ti). Solo si la persona pide que el agente lo recuerde siempre.',
}

const DELICADAS = new Set(['send_email', 'create_calendar_meeting', 'enviar_mensaje_socios', 'ticket_reply', 'tareas_recordar', 'solicitar_sql_destructivo', 'instrucciones_guardar'])

function delAgente(t: ToolSchema): Herramienta {
  const { name, description, parameters } = t.function
  const esquema = { ...(parameters as Herramienta['inputSchema']) }
  // Los avisos van siempre a los socios: el MCP no tiene chat al que escribir
  if (name === 'avisos_programar') {
    const { destino: _destino, ...resto } = esquema.properties
    esquema.properties = resto
  }
  // Estas se hacen al pedirlas (se pueden deshacer): no llevan confirmación. La reunión sí, porque manda invitaciones
  if (DIRECT_ACTIONS.has(name) && name !== CON_VISTA_PREVIA) {
    const { confirm: _confirm, ...resto } = esquema.properties
    esquema.properties = resto
    esquema.required = esquema.required?.filter((r) => r !== 'confirm')
  }
  return { name, description: TEXTOS[name] || description, inputSchema: esquema, lectura: READ_ONLY.has(name), delicada: DELICADAS.has(name) }
}

const PROPIAS: Herramienta[] = [
  h('guia_crm', `Explica el CRM: qué es cada cosa, dónde está cada dato y cómo se hace. Sin tema, el índice. Úsala antes de tocar un área que no conoces.`, { tema: { type: 'string', enum: TEMAS } }, [], { lectura: true }),
  h('confirmar_borrado', 'Segundo paso: borra de verdad las filas de un solicitar_borrado. SOLO después de enseñar a la persona qué se borra y de que haya dicho que sí. Se puede deshacer 7 días.', { id: { type: 'string', description: 'El id que devolvió la petición de borrado' } }, ['id'], { lectura: false, delicada: true }),
  h('api_rutas', 'Busca en la API del CRM: todo lo que se puede hacer con los botones de cada pantalla (facturas, finanzas, marketing, blog, cold calling, proyectos, demos, retención…). Devuelve ruta, métodos y para qué sirve.', { filtro: { type: 'string', description: 'Palabra de la ruta o de su descripción: invoices, finances, marketing, leads, factura…' } }, [], { lectura: true }),
  h('api_ver_ruta', 'Enseña el código de una ruta de la API: qué campos admite y qué hace exactamente. Míralo antes de usar api_escribir.', { ruta: { type: 'string', description: 'Como sale en api_rutas, p. ej. /api/invoices/[id]' } }, ['ruta'], { lectura: true }),
  h('api_leer', 'Llama a una ruta de la API del CRM con GET. Los PDF, Excel y CSV vuelven como enlace de descarga.', { ruta: { type: 'string', description: 'Con los valores puestos y los filtros en la ruta: /api/leads/123 o /api/invoices?status=sent' } }, ['ruta'], { lectura: true }),
  h('api_escribir', 'Hace lo mismo que un botón del CRM (POST, PUT o PATCH): crear una factura, generar un PDF, publicar, sincronizar… Mira antes api_ver_ruta. No se puede deshacer con deshacer. Si la acción borra, queda a la espera de que la persona la apruebe en el CRM.', { metodo: { type: 'string', enum: ['POST', 'PUT', 'PATCH'] }, ruta: { type: 'string' }, cuerpo: { type: 'object', description: 'El JSON que espera la ruta' }, motivo: { type: 'string', description: 'Qué haces, en palabras claras' } }, ['metodo', 'ruta', 'motivo'], { lectura: false, delicada: true }),
  h('api_borrar', 'Pide borrar algo con la API del CRM (DELETE). NO lo borra: la persona lo aprueba en el CRM → Conectar IA, en 15 minutos. Para filas sueltas, mejor solicitar_borrado, que se puede deshacer.', { ruta: { type: 'string' }, cuerpo: { type: 'object' }, motivo: { type: 'string', description: 'Qué se borra, en palabras claras: es lo que leerá la persona' } }, ['ruta', 'motivo'], { lectura: false, delicada: true }),
  h('clientes_listar', 'Clientes con su sistema conectado por MCP y qué se les puede preguntar. Con cliente, también los parámetros de cada herramienta. Úsala antes de clientes_consultar.', { cliente: { type: 'string', description: 'Nombre de la empresa o del conector, o una parte (opcional)' } }, [], { lectura: true }),
  h('clientes_consultar', 'Consulta el sistema de un cliente: sus llamadas, leads, conversaciones, citas, costes, errores, prompts… Solo lectura.', { herramienta: { type: 'string', description: 'Nombre exacto de clientes_listar, p. ej. cliente__listar_llamadas' }, argumentos: { type: 'object' } }, ['herramienta'], { lectura: true }),
]

export const NOMBRES_PROPIOS = new Set(PROPIAS.map((t) => t.name))

export function herramientasCrm(): Herramienta[] {
  const agente = [...DB_TOOLS, PERSON_CONTEXT_TOOL, ...SECRETARIA_TOOLS, ...TASK_TOOLS, ...VIGILANCIA_TOOLS, ...AGENT_TOOLS, ...notificationTools('socio')] as ToolSchema[]
  const vistas = new Set<string>(NOMBRES_PROPIOS)
  const out = [...PROPIAS]
  for (const t of agente) {
    const n = t.function.name
    if (FUERA.has(n) || vistas.has(n)) continue
    vistas.add(n)
    out.push(delAgente(t))
  }
  return out
}
