import {
  AlertTriangle,
  BellRing,
  Bot,
  Brain,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Database,
  Facebook,
  FileText,
  FolderKanban,
  Github,
  Globe,
  HardDrive,
  Instagram,
  Kanban,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  ListTodo,
  Mail,
  MapPin,
  Megaphone,
  MessageCircle,
  Mic,
  Monitor,
  Newspaper,
  Phone,
  Plug,
  Receipt,
  Route,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Undo2,
  UserCog,
  Users,
  Video,
  Workflow,
  type LucideIcon,
  Target,
} from 'lucide-react'

/**
 * Datos de los dos mapas de la Ayuda (CRM y Agente de IA). Sacados del código:
 * páginas de `pages/`, `lib/integrations`, `lib/marketing`, `lib/enable-banking`,
 * los agentes de `lib/telegram-agent`, `lib/team-agent`, `lib/whatsapp-agent`
 * y `lib/demos/crm-assistant-*`, y las variables de entorno que leen.
 */

export type MapGroup = {
  id: string
  label: string
  /** Fondo suave del sector y color del texto del grupo */
  soft: string
  strong: string
}

/** Logo de la tarjeta: un icono o unas letras, en el color de la marca. */
export type MapLogo = { icon: LucideIcon; color: string } | { text: string; color: string }

export type MapNode = {
  id: string
  label: string
  sub: string
  group: string
  ring: 1 | 2 | 3
  /** Submódulo: id del módulo principal al que pertenece */
  parent?: string
  logo: MapLogo
  what: string
  data: string[]
  /** Variables o sitio donde se configura */
  config?: string
  href?: string
  hrefLabel?: string
  /** Clave en /api/ayuda/estado */
  statusKey?: string
  links?: string[]
}

export type MapCenter = { title: string; sub: string; kind: 'crm' | 'agent' }

export type MapSpec = { center: MapCenter; groups: MapGroup[]; nodes: MapNode[] }

const G = {
  principales: { id: 'principales', label: 'Módulos principales', soft: '#ecfdf5', strong: '#047857' },
  subs: { id: 'subs', label: 'Submódulos', soft: '#f1f5f9', strong: '#475569' },
  marketing: { id: 'marketing', label: 'Marketing', soft: '#fdf2f8', strong: '#be185d' },
  google: { id: 'google', label: 'Google', soft: '#eff6ff', strong: '#1d4ed8' },
  mensajeria: { id: 'mensajeria', label: 'Mensajería y avisos', soft: '#f0fdf4', strong: '#15803d' },
  finanzas: { id: 'finanzas', label: 'Banca', soft: '#fffbeb', strong: '#b45309' },
  ventas: { id: 'ventas', label: 'Voz y reuniones', soft: '#f0f9ff', strong: '#0369a1' },
  infra: { id: 'infra', label: 'IA y sistema', soft: '#f5f3ff', strong: '#6d28d9' },
  canales: { id: 'canales', label: 'Canales', soft: '#eef2ff', strong: '#4338ca' },
  agentes: { id: 'agentes', label: 'Agentes', soft: '#ecfdf5', strong: '#047857' },
  herramientas: { id: 'herramientas', label: 'Herramientas', soft: '#eaecf0', strong: '#374151' },
  modelos: { id: 'modelos', label: 'Modelos', soft: '#f5f3ff', strong: '#6d28d9' },
  mcp: { id: 'mcp', label: 'MCP', soft: '#fff7ed', strong: '#c2410c' },
} satisfies Record<string, MapGroup>

const BRAND = {
  whatsapp: '#25D366',
  telegram: '#229ED9',
  meta: '#0866FF',
  instagram: '#E1306C',
  google: '#4285F4',
  gmail: '#EA4335',
  drive: '#1FA463',
  buffalo: '#059669',
}

/* ───────────────────────────── CRM ───────────────────────────── */

const CRM_NODES: MapNode[] = [
  // Módulos (anillo interior)
  {
    id: 'm-dashboard', label: 'Dashboard', sub: 'resumen y objetivos', group: 'principales', ring: 1,
    logo: { icon: LayoutDashboard, color: BRAND.buffalo },
    what: 'La foto del negocio: objetivo anual, objetivos del equipo y analítica de finanzas y leads entre las fechas que elijas.',
    data: ['Lee de leads, facturas, proyectos y banco', 'Guarda los objetivos del equipo con sus tareas y fecha límite', 'Alertas de operaciones en su propia pantalla'],
    href: '/dashboard', links: ['enable_banking', 'push'],
  },
  {
    id: 'm-leads', label: 'Leads', sub: 'contactos y reuniones', group: 'principales', ring: 1,
    logo: { icon: Users, color: BRAND.buffalo },
    what: 'Todos los contactos y leads con su estado, notas, correos y reuniones.',
    data: ['Entran por formularios de Meta, web, Cal.com y respuestas positivas de Warmbly', 'Correos de Gmail y reuniones de Fireflies en su historial'],
    href: '/leads', links: ['meta_leads', 'webforms', 'calcom', 'warmbly_replies', 'gmail', 'fireflies', 'm-pipelines'],
  },
  {
    id: 'm-pipelines', label: 'Pipelines', sub: 'kanban de ventas', group: 'principales', ring: 1,
    logo: { icon: Kanban, color: BRAND.buffalo },
    what: 'Los embudos en kanban: cada lead es una tarjeta que avanza por etapas.',
    data: ['Pipeline global, de web y de cold calling', 'Los leads nuevos caen en el pipeline de su origen'],
    href: '/pipelines', links: ['m-leads', 'meta_leads', 'webforms'],
  },
  {
    id: 'm-marketing', label: 'Marketing', sub: 'pago, orgánico, outbound', group: 'principales', ring: 1,
    logo: { icon: Megaphone, color: BRAND.buffalo },
    what: 'Panel de marketing: inversión, leads por canal, redes, web, email y planificación.',
    data: ['Meta Ads, Instagram, YouTube y TikTok', 'Search Console y formularios web', 'Email outreach de Warmbly', 'Calendario de publicaciones'],
    href: '/marketing', links: ['meta_ads', 'instagram', 'zernio', 'warmbly', 'warmbly_replies', 'search_console', 'webforms', 'calcom', 'm-blog'],
  },
  {
    id: 'm-comercial', label: 'Cold calling', sub: 'campañas y llamadas', group: 'principales', ring: 1,
    logo: { icon: Phone, color: BRAND.buffalo },
    what: 'Campañas de llamadas en frío, prospectos, callbacks y comisiones del equipo comercial.',
    data: ['Prospectos buscados con Google Places', 'Demos preparadas y llamadas con Retell'],
    href: '/coldcalling', links: ['google_places', 'retell', 'fireflies'],
  },
  {
    id: 'm-proyectos', label: 'Proyectos', sub: 'onboarding y entrega', group: 'principales', ring: 1,
    logo: { icon: FolderKanban, color: BRAND.buffalo },
    what: 'Los proyectos de cada cliente: onboarding, checklist, tareas y las personas que lo llevan. El botón «Buffalo AI» abre el proyecto interno de la empresa.',
    data: ['Un cliente es un proyecto, una firma o un primer pago', 'Quien está asignado ve el proyecto y recibe sus tareas', 'Carpetas del cliente en Google Drive'],
    href: '/gestion-proyecto', links: ['m-retencion', 'm-tareas', 'google_drive'],
  },
  {
    id: 'm-retencion', label: 'Retención', sub: 'producción y vigilancia', group: 'principales', ring: 1,
    logo: { icon: ShieldCheck, color: BRAND.buffalo },
    what: 'Los proyectos en producción, en cajas o en tabla: de cada cliente se ve el logo, la web, cómo va hoy y la última consulta, preguntada a su MCP. Al pulsarlo se abre entero: incidencias, tickets, sistema y MCP.',
    data: ['Estado de cada cliente: «Hacer hoy», «Por mejorar», «Todo bien» o «Sin revisar»', 'Incidencias que mandan los sistemas de los clientes', 'Informes de vigilancia y QA sobre el repositorio (GitHub)'],
    href: '/retencion', links: ['m-tickets', 'github', 'openrouter'],
  },
  {
    id: 'm-tickets', label: 'Tickets', sub: 'soporte de clientes', group: 'subs', ring: 2, parent: 'm-retencion',
    logo: { icon: LifeBuoy, color: BRAND.buffalo },
    what: 'Peticiones de soporte de los clientes, con respuestas y estado.',
    data: ['Entran por webhook desde los sistemas de los clientes', 'Se responden desde el CRM o desde el agente'],
    href: '/retencion', hrefLabel: 'Abrir Retención', links: ['m-retencion'],
  },
  {
    id: 'm-finanzas', label: 'Finanzas', sub: 'facturas y banco', group: 'principales', ring: 1,
    logo: { icon: Receipt, color: BRAND.buffalo },
    what: 'Facturas emitidas y recurrentes, gastos, movimientos del banco y KPI.',
    data: ['Movimientos del banco (Enable Banking)', 'Facturas en PDF a Google Drive y por correo'],
    href: '/finances', links: ['enable_banking', 'google_drive', 'smtp'],
  },
  {
    id: 'm-tareas', label: 'Tareas', sub: 'y horas', group: 'principales', ring: 1,
    logo: { icon: ListTodo, color: BRAND.buffalo },
    what: 'Tareas del equipo y de los socios con subtareas, y registro de horas.',
    data: ['Avisos por WhatsApp al asignar o mover', 'Las crean también los agentes de IA'],
    href: '/tareas', links: ['whatsapp', 'm-proyectos'],
  },
  {
    id: 'm-calendario', label: 'Calendario', sub: 'reuniones', group: 'principales', ring: 1,
    logo: { icon: CalendarDays, color: BRAND.buffalo },
    what: 'Reuniones del CRM sincronizadas con Google Calendar.',
    data: ['Eventos de Google Calendar', 'Notas de reunión enlazadas al lead'],
    href: '/calendario', links: ['google_calendar', 'calcom', 'fireflies'],
  },
  {
    id: 'm-blog', label: 'Blog', sub: 'artículos con IA', group: 'subs', ring: 2, parent: 'm-marketing',
    logo: { icon: Newspaper, color: BRAND.buffalo },
    what: 'Escribe, programa y publica artículos del blog con IA.',
    data: ['Texto con OpenRouter, imágenes con OpenAI u OpenRouter', 'Cada artículo sale solo o en el día y la hora que elijas («Cambiar fecha»)', 'Publica por FTP en cdmon'],
    href: '/marketing?tab=blog', links: ['openrouter', 'openai', 'cdmon'],
  },
  {
    id: 'm-demos', label: 'Demos', sub: 'agentes de voz y chat', group: 'principales', ring: 1,
    logo: { icon: Bot, color: BRAND.buffalo },
    what: 'Demos de agentes para clientes: voz con Retell y chat por WhatsApp.',
    data: ['Llamadas de Retell y su registro', 'Formularios de acceso para la demo'],
    href: '/demos', links: ['retell', 'whatsapp', 'openrouter'],
  },
  {
    id: 'm-usuarios', label: 'Usuarios', sub: 'roles y accesos', group: 'principales', ring: 1,
    logo: { icon: UserCog, color: BRAND.buffalo },
    what: 'Usuarios del CRM: socios, developers, project managers y comerciales.',
    data: ['Rol y proyectos de cada uno', 'Su móvil identifica quién escribe al agente'],
    href: '/usuarios', links: ['google_login'],
  },
  {
    id: 'm-conectaria', label: 'Conectar IA', sub: 'ChatGPT y Claude', group: 'principales', ring: 1,
    logo: { icon: Plug, color: BRAND.buffalo },
    what: 'Trabaja en el CRM desde ChatGPT, Claude o Cursor: preguntar, crear, cambiar y borrar. Solo administradores.',
    data: ['Un enlace secreto por administrador, que se crea, cambia o apaga aquí', 'También consulta los sistemas de los clientes conectados en Retención', 'Lo que no se puede deshacer se aprueba en esta pantalla'],
    config: 'Enlace en CRM → Conectar IA', statusKey: 'mcp_crm',
    href: '/conectar-ia', links: ['m-usuarios', 'm-retencion'],
  },

  // Marketing
  {
    id: 'meta_ads', label: 'Meta Ads', sub: 'campañas', group: 'marketing', ring: 3,
    logo: { icon: Facebook, color: BRAND.meta },
    what: 'Trae la inversión, el alcance y los resultados de las campañas de Meta.',
    data: ['Campañas y estadísticas diarias', 'Inversión por canal en el Panel general'],
    config: 'META_ADS_ACCESS_TOKEN · META_AD_ACCOUNT_IDS', href: '/marketing?tab=meta', statusKey: 'meta_ads', links: ['m-marketing'],
  },
  {
    id: 'meta_leads', label: 'Formularios Meta', sub: 'lead ads', group: 'marketing', ring: 3,
    logo: { icon: Facebook, color: BRAND.meta },
    what: 'Cada lead de un formulario de Facebook o Instagram entra solo en el CRM.',
    data: ['Webhook /api/webhooks/meta', 'Crea contacto, lead y tarjeta en el pipeline'],
    config: 'META_PAGE_ACCESS_TOKEN · META_VERIFY_TOKEN', href: '/leads', statusKey: 'meta_leads', links: ['m-leads', 'm-pipelines'],
  },
  {
    id: 'instagram', label: 'Instagram', sub: 'API de Meta', group: 'marketing', ring: 3,
    logo: { icon: Instagram, color: BRAND.instagram },
    what: 'Publicaciones, alcance y seguidores de Instagram por la API de Meta.',
    data: ['Métricas de cada publicación', 'Publica lo programado en la Planificación'],
    config: 'META_INSTAGRAM_ID · META_INSTAGRAM_TOKEN', href: '/marketing?tab=instagram', statusKey: 'instagram', links: ['m-marketing'],
  },
  {
    id: 'zernio', label: 'Zernio', sub: 'YouTube y TikTok', group: 'marketing', ring: 3,
    logo: { text: 'Z', color: '#111827' },
    what: 'Conecta YouTube Shorts y TikTok: métricas de vídeos y publicación programada.',
    data: ['Vistas y seguidores por red', 'Publica lo programado en la Planificación'],
    config: 'ZERNIO_API_KEY', href: '/marketing?tab=youtube', statusKey: 'zernio', links: ['m-marketing'],
  },
  {
    id: 'warmbly', label: 'Warmbly', sub: 'email outreach', group: 'marketing', ring: 3,
    logo: { text: 'W', color: '#f97316' },
    what: 'Campañas de correo en frío: envíos, aperturas y respuestas.',
    data: ['API en mail-marketing.buffaloia.com/v1 (cada 2 h)', 'Envíos, respuestas por tipo, pasos y buzones por campaña'],
    config: 'WARMBLY_API_KEY · WARMBLY_API_URL', href: '/marketing?tab=email', statusKey: 'warmbly', links: ['m-marketing', 'warmbly_replies'],
  },
  {
    id: 'warmbly_replies', label: 'Warmbly · positivas', sub: 'webhook firmado', group: 'marketing', ring: 3,
    logo: { text: 'W', color: '#f97316' },
    what: 'Cada respuesta positiva de cold email entra al momento como lead caliente y avisa al equipo por correo.',
    data: [
      'Webhook /api/webhooks/warmbly (evento campaign.reply_received, firma HMAC)',
      'Crea o actualiza el lead por email, origen email_warmbly, y guarda asunto y fragmento en su historial',
      'Registro de llamadas en Marketing → Email outreach',
    ],
    config: 'WARMBLY_SIGNING_SECRET', href: '/marketing?tab=email', statusKey: 'warmbly_replies', links: ['m-leads', 'm-marketing'],
  },
  {
    id: 'search_console', label: 'Search Console', sub: 'Google OAuth', group: 'marketing', ring: 3,
    logo: { icon: Search, color: BRAND.google },
    what: 'Clics, impresiones y búsquedas de las webs en Google.',
    data: ['Rendimiento por web y por consulta', 'Se conecta con el permiso de Search Console de Google'],
    config: 'Marketing → Web → Conectar Google', href: '/marketing?tab=web', statusKey: 'search_console', links: ['m-marketing', 'google_login'],
  },
  {
    id: 'webforms', label: 'Formularios web', sub: 'webs de clientes', group: 'marketing', ring: 3,
    logo: { icon: Globe, color: '#0f766e' },
    what: 'Los formularios de las webs mandan sus envíos al CRM.',
    data: ['Webhook /api/webhooks/webform', 'Crea el lead y lo atribuye a su canal'],
    config: 'WEBFORM_ALLOWED_ORIGINS', href: '/marketing?tab=web', statusKey: 'webforms', links: ['m-leads', 'm-marketing'],
  },
  {
    id: 'calcom', label: 'Cal.com', sub: 'reservas', group: 'marketing', ring: 3,
    logo: { icon: CalendarDays, color: '#111827' },
    what: 'Las reservas de reunión de Cal.com llegan al CRM.',
    data: ['Webhook /api/webhooks/calcom', 'Reunión en el lead y conversión en Marketing'],
    config: 'CALCOM_WEBHOOK_SECRET', href: '/leads/reuniones', statusKey: 'calcom', links: ['m-leads', 'm-calendario'],
  },

  // Google
  {
    id: 'google_login', label: 'Login con Google', sub: 'OAuth', group: 'google', ring: 3,
    logo: { text: 'G', color: BRAND.google },
    what: 'Los socios entran al CRM con su cuenta de Google.',
    data: ['Solo correos autorizados', 'La misma conexión da permisos de Calendar, Gmail y Search Console'],
    config: 'GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET', statusKey: 'google_login', links: ['m-usuarios'],
  },
  {
    id: 'google_calendar', label: 'Google Calendar', sub: 'eventos', group: 'google', ring: 3,
    logo: { icon: CalendarDays, color: BRAND.google },
    what: 'Lee y crea reuniones en el calendario de cada socio.',
    data: ['Eventos y asistentes', 'El agente puede crear reuniones'],
    config: 'Calendario → Conectar Google', href: '/calendario', statusKey: 'google_calendar', links: ['m-calendario'],
  },
  {
    id: 'gmail', label: 'Gmail', sub: 'historial de correos', group: 'google', ring: 3,
    logo: { icon: Mail, color: BRAND.gmail },
    what: 'Lee los correos nuevos de cada buzón conectado y los guarda en el lead.',
    data: ['Solo lectura (gmail.readonly)', 'Se cruza con los contactos por su correo'],
    config: 'Permiso de Gmail al conectar Google', href: '/leads', statusKey: 'gmail', links: ['m-leads'],
  },
  {
    id: 'google_drive', label: 'Google Drive', sub: 'facturas y clientes', group: 'google', ring: 3,
    logo: { icon: HardDrive, color: BRAND.drive },
    what: 'Guarda facturas, gastos y adjuntos en las carpetas de Drive.',
    data: ['Facturas emitidas y gastos', 'Carpeta de cada cliente'],
    config: 'GOOGLE_DRIVE_REFRESH_TOKEN', href: '/finances', statusKey: 'google_drive', links: ['m-finanzas', 'm-proyectos'],
  },
  {
    id: 'google_places', label: 'Google Places', sub: 'búsqueda de negocios', group: 'google', ring: 3,
    logo: { icon: MapPin, color: '#34A853' },
    what: 'Busca negocios por zona y sector para las campañas de cold calling.',
    data: ['Nombre, teléfono y web de cada negocio'],
    config: 'GOOGLE_PLACES_API_KEY', href: '/coldcalling', statusKey: 'google_places', links: ['m-comercial'],
  },

  // Mensajería
  {
    id: 'whatsapp', label: 'WhatsApp', sub: 'Evolution API', group: 'mensajeria', ring: 3,
    logo: { icon: MessageCircle, color: BRAND.whatsapp },
    what: 'El número del agente de IA y los avisos al equipo.',
    data: ['Mensajes, notas de voz y fotos al agente', 'Avisos de tareas, tickets e incidencias'],
    config: 'EVOLUTION_API_URL · EVOLUTION_API_KEY · WHATSAPP_AGENT', statusKey: 'whatsapp', links: ['m-tareas', 'm-demos'],
  },
  {
    id: 'telegram', label: 'Telegram', sub: 'bot de los socios', group: 'mensajeria', ring: 3,
    logo: { icon: Send, color: BRAND.telegram },
    what: 'El bot de los socios: el mismo agente de IA y los avisos del sistema.',
    data: ['Conversación con el agente de socios', 'Alertas de operaciones'],
    config: 'TELEGRAM_BOT_TOKEN · TELEGRAM_AGENT', statusKey: 'telegram', links: ['m-dashboard'],
  },
  {
    id: 'smtp', label: 'Correo saliente', sub: 'SMTP', group: 'mensajeria', ring: 3,
    logo: { icon: Mail, color: '#0f766e' },
    what: 'Manda facturas, formularios y correos del CRM.',
    data: ['Facturas a clientes', 'Correos que envía el agente'],
    config: 'SMTP_* · INVOICES_SMTP_*', statusKey: 'smtp', links: ['m-finanzas'],
  },
  {
    id: 'push', label: 'Notificaciones', sub: 'push del navegador', group: 'mensajeria', ring: 3,
    logo: { icon: BellRing, color: '#f59e0b' },
    what: 'Avisos en el móvil o el ordenador aunque el CRM esté cerrado.',
    data: ['Alertas y recordatorios'],
    config: 'VAPID_PUBLIC_KEY · VAPID_PRIVATE_KEY', statusKey: 'push', links: ['m-dashboard'],
  },

  // Banca
  {
    id: 'enable_banking', label: 'Enable Banking', sub: 'movimientos del banco', group: 'finanzas', ring: 3,
    logo: { icon: Landmark, color: '#b45309' },
    what: 'Lee los movimientos de la cuenta del banco y los categoriza.',
    data: ['Movimientos diarios', 'El permiso del banco caduca y hay que renovarlo'],
    config: 'ENABLEBANKING_APP_ID · ENABLEBANKING_PRIVATE_KEY', href: '/finances', statusKey: 'enable_banking', links: ['m-finanzas', 'm-dashboard'],
  },

  // Voz y reuniones
  {
    id: 'retell', label: 'Retell', sub: 'agentes de voz', group: 'ventas', ring: 3,
    logo: { icon: Mic, color: '#0369a1' },
    what: 'Llamadas con agentes de voz para las demos y las llamadas salientes.',
    data: ['Llamadas, grabaciones y métricas', 'Webhook de demos'],
    config: 'RETELL_API_KEY · RETELL_PHONE_NUMBER', href: '/demos', statusKey: 'retell', links: ['m-demos', 'm-comercial'],
  },
  {
    id: 'fireflies', label: 'Fireflies', sub: 'notas de reunión', group: 'ventas', ring: 3,
    logo: { icon: Video, color: '#7c3aed' },
    what: 'Transcribe las reuniones y deja el resumen en el lead.',
    data: ['Transcripción y resumen', 'Se cruza con el lead por los asistentes', 'En las auditorías, la transcripción en directo de la videollamada'],
    config: 'FIREFLIES_API_KEY · FIREFLIES_WEBHOOK_SECRET · FIREFLIES_LIVE_EMAILS (opcional)', href: '/leads/reuniones', statusKey: 'fireflies', links: ['m-leads', 'm-calendario', 'm-comercial'],
  },
  {
    id: 'soniox', label: 'Soniox', sub: 'voz a texto en directo', group: 'ventas', ring: 3,
    logo: { icon: Mic, color: '#0f766e' },
    what: 'Transcribe en directo lo que se graba desde la sala de una auditoría, en catalán y castellano y separando quién habla.',
    data: ['El navegador le manda el audio con una clave de un solo uso', 'Si hubo cortes, repasa después la grabación guardada en el CRM', 'No se deja nada guardado en Soniox'],
    config: 'SONIOX_API_KEY · SONIOX_REGION (opcional)', href: '/leads/auditorias', statusKey: 'soniox', links: ['m-leads'],
  },

  // IA y sistema
  {
    id: 'openrouter', label: 'OpenRouter', sub: 'modelos de IA', group: 'infra', ring: 3,
    logo: { icon: Sparkles, color: '#6d28d9' },
    what: 'Los modelos de lenguaje de los agentes, las auditorías, el blog, la vigilancia y las demos.',
    data: ['Texto, voz transcrita e imágenes descritas'],
    config: 'OPENROUTER_API_KEY · OPENROUTER_MODEL · AUDITORIA_MODEL y AUDITORIA_LIVE_MODEL (opcionales)', statusKey: 'openrouter', links: ['m-leads', 'm-blog', 'm-retencion', 'm-demos'],
  },
  {
    id: 'openai', label: 'OpenAI', sub: 'imágenes del blog', group: 'infra', ring: 3,
    logo: { icon: Brain, color: '#111827' },
    what: 'Genera las imágenes de los artículos del blog (si se elige en su configuración).',
    data: ['Imagen destacada del artículo'],
    config: 'OPENAI_API_KEY', href: '/marketing?tab=blog', statusKey: 'openai', links: ['m-blog'],
  },
  {
    id: 'github', label: 'GitHub', sub: 'código de los clientes', group: 'infra', ring: 3,
    logo: { icon: Github, color: '#111827' },
    what: 'La QA de Retención lee el repositorio del proyecto para revisar cambios.',
    data: ['Solo lectura del código', 'El cerebro lee hasta 5 millones de caracteres por rastreo'],
    config: 'GITHUB_TOKEN · QA_REPO_MAX_CHARS (opcional)', href: '/retencion', statusKey: 'github', links: ['m-retencion'],
  },
  {
    id: 'cdmon', label: 'cdmon', sub: 'FTP del blog', group: 'infra', ring: 3,
    logo: { icon: Server, color: '#0284c7' },
    what: 'Sube los artículos publicados del blog al hosting.',
    data: ['HTML e imágenes del artículo'],
    config: 'CDMON_FTP_HOST · CDMON_FTP_USER', href: '/marketing?tab=blog', statusKey: 'cdmon', links: ['m-blog'],
  },
  {
    id: 'paginas_html', label: 'Páginas públicas', sub: 'dominio de enlaces', group: 'infra', ring: 3,
    logo: { icon: Globe, color: '#059669' },
    what: 'Sirve las páginas HTML de cada lead en un dominio propio, sin acceso al CRM.',
    data: ['Enlaces /f/nombre en el dominio de formularios', 'Las respuestas vuelven al historial del lead'],
    config: 'FORMS_PUBLIC_HOST (o NEXT_PUBLIC_FORMS_BASE_URL)', href: '/leads', statusKey: 'paginas_html', links: ['m-leads', 's-paginas-html'],
  },
]

/** Submódulos: pantallas y secciones dentro de cada módulo principal. */
function sub(
  id: string, parent: string, label: string, subtitle: string, icon: LucideIcon, href: string,
  what: string, data: string[], links?: string[]
): MapNode {
  return {
    id, parent, label, sub: subtitle, group: 'subs', ring: 2,
    logo: { icon, color: '#475569' }, what, data, href, links: [parent, ...(links || [])],
  }
}

const CRM_SUBS: MapNode[] = [
  sub('s-resumen', 'm-dashboard', 'Resumen', 'foto del negocio', LayoutDashboard, '/dashboard', 'Ingresos, leads, proyectos y banco de un vistazo.', ['Lee de leads, facturas, proyectos y banco']),
  sub('s-objetivos', 'm-dashboard', 'Objetivos del equipo', 'planes con tareas', Target, '/dashboard#objetivos-equipo', 'Planes del equipo con título, fecha límite y tareas asignadas; cada tarea tachada hace avanzar el objetivo.', ['Solo los ven los administradores', 'Son independientes de las tareas del módulo Tareas']),
  sub('s-alertas', 'm-dashboard', 'Alertas', 'operaciones', AlertTriangle, '/alertas', 'Alertas de operaciones y recordatorios del sistema.', ['También llegan por Telegram y notificaciones push'], ['telegram', 'push']),

  sub('s-leads', 'm-leads', 'Listado', 'leads y estados', Users, '/leads', 'Todos los leads con su estado, notas, correos e historial.', ['Contacto 1:1 con lead', 'Estado frío → cerrado', 'Historial: se añaden notas, llamadas, alertas y reuniones, también de otro día. Una reunión puede tener varias grabaciones, que se transcriben y resumen solas', 'Las reuniones de Fireflies sin lead se enlazan desde ahí'], ['openrouter', 'fireflies']),
  sub('s-contactos', 'm-leads', 'Contactos', 'personas y empresas', Users, '/contacts', 'Fichas de contactos y empresas.', ['Un contacto tiene un lead']),
  sub('s-reuniones', 'm-leads', 'Reuniones', 'con el lead', Video, '/leads/reuniones', 'Reuniones ligadas a cada lead, con notas y transcripción.', ['Reservas de Cal.com y notas de Fireflies'], ['calcom', 'fireflies']),
  sub('s-auditorias', 'm-leads', 'Auditorías', 'antes, durante y después', ClipboardCheck, '/leads/auditorias', 'Las reuniones con clientes. Antes de la primera, investiga solo al lead (CRM, su web e internet), lo resume en 4 párrafos y avisa por WhatsApp 30 minutos antes. Durante, graba, transcribe en directo, rellena una ficha y sugiere qué preguntar. Al acabar, escribe sola el acta con 17 apartados y dice en qué punto queda.', ['Cierre: acta editable, lo que hay que pedir al cliente en un solo documento, dudas técnicas con responsable y estado (para presupuestar, falta información, falta comprobar o reformular)', 'Evaluar viabilidad: compara varias formas de resolver un problema con lo que se sabe del cliente, las APIs investigadas, lo que Buffalo ya tiene y proyectos parecidos', 'En directo: 3 preguntas como mucho, información recogida y viabilidad técnica, y cada dato con el momento en que se dijo', 'Videollamada: lee la transcripción en directo de Fireflies; presencial: se graba desde el CRM y transcribe Soniox', 'Detecta las reuniones de Google Calendar, Cal.com y cold calling por el correo del lead', 'La preauditoría queda en la ficha del lead y en su historial', 'De LinkedIn solo usa lo que publican los buscadores o el texto que pegue el equipo'], ['google_calendar', 'calcom', 'openrouter', 'whatsapp', 'fireflies', 'soniox']),
  sub('s-apis', 'm-leads', 'APIs', 'con qué nos conectamos', Plug, '/leads/apis', 'Biblioteca de APIs investigadas: fabricante, documentación oficial, qué operaciones se pueden hacer, permisos, costes y alternativas, con enlaces que lo demuestran.', ['Se investiga escribiendo el programa o desde una frase de la reunión', 'Una investigación sirve para todos los clientes; pasados 90 días se vuelve a comprobar', '«Probado» solo lo marca una persona. Si no aparece la API, queda como no localizada y se prepara un correo al fabricante que envía el equipo', 'El resultado llega a la viabilidad técnica de la auditoría y al historial del lead'], ['openrouter', 's-auditorias']),
  sub('s-analitica', 'm-leads', 'Analítica', 'origen y conversión', Receipt, '/leads/analytics', 'Leads por canal, conversión y valor.', ['Usa la atribución corregida a mano'], ['m-marketing']),
  sub('s-paginas-html', 'm-leads', 'Páginas HTML', 'enlaces para clientes', Globe, '/leads', 'En la ficha de cada lead: pegas un HTML, eliges si es formulario u otra página y sale un enlace con nuestro dominio.', ['Formulario: guarda las respuestas en el lead', 'Otra página: solo para ver (propuesta, presentación)'], ['paginas_html']),

  sub('s-panel', 'm-marketing', 'Panel general', 'inversión y leads', LayoutDashboard, '/marketing?tab=panel', 'Inversión, leads y evolución de todos los canales.', ['Suma Meta Ads, orgánico y outbound'], ['meta_ads']),
  sub('s-embudo', 'm-marketing', 'Embudo', 'del clic a la venta', Kanban, '/marketing?tab=embudo', 'Cómo avanza un lead desde el canal hasta cerrar.', ['Atribución por canal y vía']),
  sub('s-seguimiento', 'm-marketing', 'Seguimiento', 'leads sin atender', Search, '/marketing?tab=seguimiento', 'Leads que necesitan seguimiento o atribución revisada.', ['Detecta leads sin canal claro']),
  sub('s-revision', 'm-marketing', 'Revisión semanal', 'resumen', CalendarDays, '/marketing?tab=revision', 'Resumen semanal de marketing.', ['Compara con la semana anterior']),
  sub('s-meta', 'm-marketing', 'Meta Ads', 'campañas', Facebook, '/marketing?tab=meta', 'Campañas, alcance y leads de Meta.', ['Campañas y estadísticas diarias'], ['meta_ads', 'meta_leads']),
  sub('s-google', 'm-marketing', 'Google Ads', 'campañas', Search, '/marketing?tab=google', 'Resultados de Google Ads.', ['Inversión y conversiones']),
  sub('s-web', 'm-marketing', 'Web', 'visitas y búsquedas', Globe, '/marketing?tab=web', 'Tráfico y búsquedas de las webs.', ['Search Console y formularios web'], ['search_console', 'webforms']),
  sub('s-instagram', 'm-marketing', 'Instagram', 'orgánico', Instagram, '/marketing?tab=instagram', 'Publicaciones y alcance de Instagram.', ['Métricas por publicación'], ['instagram']),
  sub('s-youtube', 'm-marketing', 'YouTube Shorts', 'orgánico', Video, '/marketing?tab=youtube', 'Vídeos y vistas de YouTube.', ['Datos de Zernio'], ['zernio']),
  sub('s-tiktok', 'm-marketing', 'TikTok', 'orgánico', Video, '/marketing?tab=tiktok', 'Vídeos y vistas de TikTok.', ['Datos de Zernio'], ['zernio']),
  sub('s-linkedin', 'm-marketing', 'LinkedIn', 'orgánico', Megaphone, '/marketing?tab=linkedin', 'Canal de LinkedIn (todavía sin datos conectados).', ['Sin integración automática']),
  sub('s-email', 'm-marketing', 'Email outreach', 'correo en frío', Mail, '/marketing?tab=email', 'Campañas de correo en frío y sus respuestas.', ['Datos de Warmbly'], ['warmbly']),
  sub('s-relaciones', 'm-marketing', 'Relaciones', 'referidos y partners', Users, '/marketing?tab=relaciones', 'Leads que llegan por referidos y partners.', ['Se atribuyen a su canal']),
  sub('s-plan', 'm-marketing', 'Planificación', 'calendario', CalendarDays, '/marketing?tab=plan', 'Calendario de publicaciones con publicación automática.', ['Publica en Instagram, YouTube y TikTok'], ['instagram', 'zernio']),

  sub('s-camp', 'm-comercial', 'Campañas', 'listas de prospectos', Megaphone, '/comercial/campanas', 'Campañas de llamadas y sus prospectos.', ['Estados del embudo de cold calling'], ['google_places']),
  sub('s-cpipe', 'm-comercial', 'Pipeline', 'comercial', Kanban, '/comercial/pipeline', 'Kanban del equipo comercial.', ['Prospectos por etapa']),
  sub('s-creu', 'm-comercial', 'Reuniones', 'comerciales', CalendarDays, '/comercial/reuniones', 'Reuniones agendadas por el equipo comercial.', ['Se enlazan al lead'], ['m-calendario']),
  sub('s-cff', 'm-comercial', 'Fireflies', 'transcripciones', Video, '/comercial/fireflies', 'Reuniones transcritas.', ['Resumen que pasa al lead'], ['fireflies']),
  sub('s-clater', 'm-comercial', 'Llamar más tarde', 'callbacks', Phone, '/comercial/llamar-mas-tarde', 'Prospectos que pidieron una nueva llamada.', ['Fecha y hora de callback']),
  sub('s-cobj', 'm-comercial', 'Objeciones', 'guion', MessageCircle, '/comercial/objeciones', 'Respuestas a las objeciones más comunes.', ['Guion de venta']),
  sub('s-cdup', 'm-comercial', 'Duplicados', 'limpieza', Users, '/comercial/duplicados', 'Detecta prospectos y leads repetidos.', ['Compara teléfono y correo']),
  sub('s-cdemo', 'm-comercial', 'Preparar demos', 'antes de la llamada', Bot, '/comercial/preparar-demos', 'Prepara la demo de cada prospecto.', ['Usa el agente de voz de Retell'], ['retell']),

  sub('s-abiertos', 'm-proyectos', 'Proyectos abiertos', 'en desarrollo', FolderKanban, '/gestion-proyecto', 'Proyectos de cada cliente con sus tareas. Las personas se eligen con «Asignar persona» en la tarjeta o «Personas» dentro del proyecto.', ['Carpeta del cliente en Drive'], ['google_drive']),
  sub('s-interno', 'm-proyectos', 'Buffalo AI', 'proyecto interno', Building2, '/gestion-proyecto', 'Las tareas de la propia empresa, que no son de ningún cliente. Se abre con el botón «Buffalo AI» de Proyectos.', ['Sin importe: no cuenta como cliente ni en Finanzas', 'Sus tareas salen también en el módulo Tareas']),
  sub('s-onboarding', 'm-proyectos', 'Formularios de cliente', 'onboarding', FileText, '/gestion-proyecto', 'Formularios públicos que rellena el cliente.', ['Webhook /api/webhooks/onboarding-form']),

  sub('s-retproy', 'm-retencion', 'Proyectos', 'cómo va cada cliente', FolderKanban, '/retencion', 'La portada de Retención: cada proyecto en producción con su estado, la última consulta, la última revisión, las incidencias abiertas y los tickets sin resolver.', ['Incidencias y tickets se cuentan al momento; lo demás sale de Vigilancia', 'La web sale del correo de empresa del contacto (un administrador la puede cambiar) y el logo, de esa web']),
  sub('s-incidencias', 'm-retencion', 'Incidencias', 'de los sistemas', AlertTriangle, '/retencion', 'Los fallos que mandan los sistemas de los clientes: qué ha pasado, a cuánto afecta (todo el proyecto, una parte, una conversación o nadie), una posible solución y el error original. Las más graves salen primero. En «Conexión» se descarga la guía para el developer del cliente.', ['Webhook /api/webhooks/incidents: error, client_id, explicacion, posible_solucion, afectacion y afectacion_detalle', 'Vuelve a avisar si una incidencia abierta pasa a afectar a más'], ['whatsapp']),
  sub('s-vigilancia', 'm-retencion', 'Vigilancia', 'informes del sistema', ShieldCheck, '/retencion', 'Cada día lee las conversaciones nuevas del cliente y a cada una le hace cuatro preguntas: si la persona salió bien atendida, si la IA hizo lo que dice su prompt (leído del MCP en ese momento) y las normas, si por detrás pasó lo que tocaba (entra en su sistema, en solo lectura, a ver si la cita está guardada o el correo salió) y si lo habría dicho una persona (con la frase y cómo decirlo). Cada fallo lleva la cita que lo prueba y una segunda lectura. Cada mañana saca un color por cliente («Hacer hoy», «Mejorar cuando podáis» o «Todo bien») con la lista de tareas, avisa si de repente no escribe nadie o algo prometido no se hizo, y cuando un fallo se repite deja escrito el cambio del prompt. El revisor tiene su propio examen: 10 conversaciones inventadas, 5 con un fallo escondido. Además contesta cinco preguntas sobre la experiencia (¿sale más contento?, ¿consiguió lo que buscaba?, ¿le costó?, ¿suena a persona?, ¿cuántos acaban en el equipo y por qué?) con avisos semanales y la lista de quién está detrás, saca el semáforo y manda por WhatsApp un mensaje corto por empresa (cómo fue, qué es lo que más falla, qué hacer y cómo se fue la gente) a los socios y/o a los números que se elijan en el nodo WhatsApp de cada cliente, a la hora y los días que se elijan allí (cada día, días concretos o cada N días; 8:30 por defecto), y los socios pueden pedirle al agente «informe» (el PDF de todos los clientes) o cambiar el horario hablando. Mientras corre, cada nodo se enciende en su paso (conectar con el MCP, contar, leer una a una, calcular el estado) con su porcentaje. Si el MCP del cliente no lista las conversaciones por fecha de actividad, el recuento es aproximado y el día sale como mucho en naranja. Si el MCP del cliente deja preguntar a su base de conocimiento (RAG), comprueba contra ella los datos que dio el agente (precios, horarios, plazos…) y deja por revisar lo que no cuadre. Las normas tienen su propio flujo en Retención → Sistema → Configurar → Normas: cuatro entradas (a mano, desde tareas del proyecto, propuestas y los cambios del repositorio) que pasan por un filtro que decide solo qué es norma (lo comprueba dos veces) y solo pregunta las dudas y las contradicciones. El cerebro (cómo es el sistema) se actualiza leyendo solo lo nuevo desde su última versión: commits nuevos del repositorio y lo que cambie en el CRM o el MCP. Se puede elegir el modelo de IA y hacer pruebas con las últimas conversaciones sin tocar el semáforo. El recuento lista todas las fuentes del MCP (conversaciones, mensajes, llamadas), porque una persona puede tener varias. «Revisar ayer» lee el día entero y «Revisar hoy» lo que lleva; al terminar una revisión a mano o una prueba el resultado también sale por WhatsApp (se apaga en el nodo). Si el día no sale verde, el parte y el estado traen «Qué hacer». Cada cliente se llama por el nombre de su empresa. Si algo marcado como fallo estaba bien, se corrige (botón «Está bien, no es un fallo» o diciéndoselo al agente): se rehacen las cifras del día, el auditor aprende del caso en las siguientes revisiones y, si se quiere, la excepción se escribe en la norma. En Historial (también en Cerebro y Normas) cada ejecución antigua enseña lo que dio cada nodo. De cada contacto guarda nombre, teléfono, DNI, cuántos mensajes y llamadas hubo y cada norma incumplida o en duda con su cita; los datos personales y el informe PDF (estilo de los documentos Buffalo) solo los ven administradores y socios, y los socios pueden preguntar por cualquier caso por WhatsApp o Telegram. Además cada conversación se coloca en un tipo de consulta del cliente (pedir cita, saber cómo va mi caso, reclamar una deuda…; nacen solos de lo que la gente pregunta y se pueden unir, renombrar o archivar) y el nodo «Tipos de consulta» enseña cada mes, por tipo, cuántas hay, cuántas se resuelven, si la gente sale más contenta de lo que entró, si suena a persona, cuántas acaban en el equipo y si se sigue la instrucción que el cliente confirmó para ese tipo, con la lectura de la IA y un Excel para la reunión sin datos personales (los socios también lo piden al agente).', ['Usa el MCP del cliente y la IA (modelo elegible en Vigilancia → Revisión)', 'Las pruebas quedan aparte y no cuentan para el parte'], ['openrouter']),
  sub('s-cerebro', 'm-retencion', 'Cerebro del sistema', 'mapa de cada cliente', Brain, '/retencion', 'Una araña lee el repositorio del cliente (GitHub), el CRM y los MCP y construye el mapa de cómo funciona su sistema: agentes, herramientas, flujos, horarios y reglas. Lo que sale repetido con nombres distintos se junta, las normas que propone son solo sobre cómo la IA atiende a las personas y el examen pregunta lo que preguntaría un cliente. Se ve como un mapa de nodos (Fuentes → Araña → Cerebro → Huecos → Prueba): cada nodo se enciende mientras trabaja y al pulsarlo se abre su registro en directo. Dos botones: «Rastrear solo lo nuevo» (commits nuevos y bloques cambiados) y «Rastrear todo» (desde cero). Cada día, a la hora elegida (4:00 de Madrid por defecto), mira sola si hay cambios y lee solo lo nuevo. «Rastrear todo» no deja nada del cerebro anterior. Cada dato lleva la frase literal de su fuente y se comprueba; una segunda pasada intenta cerrar los huecos leyendo más archivos y, en cada ejecución, haya cambios o no, el cerebro se examina con preguntas de control y saca una nota de 0 a 100 (si el MCP del cliente deja preguntar a su base de conocimiento, el examen la usa para completar lo que el cerebro no dice). Lo que no se pudo leer se anota y se reintenta en el siguiente rastreo. El cerebro se puede descargar como documento desde la hoja del nodo Cerebro. Todo queda apuntado en un registro muy detallado (cada archivo leído, cada consulta al MCP y a la base de conocimiento, cada llamada a la IA con su coste y cada pregunta del examen con su respuesta) y «Copiar registro» lo copia entero; Normas, la búsqueda en el repositorio y Vigilancia tienen el suyo. El registro nunca lleva teléfonos, correos ni DNI. Está en Retención → Sistema → Configurar → Cerebro.', ['Lee el repositorio en solo lectura, nunca datos de clientes finales del MCP', 'Las normas que propone van a la bandeja para aprobarlas'], ['github', 'openrouter']),
  sub('s-normas', 'm-retencion', 'Normas del sistema', 'lo que tiene que cumplir', ListChecks, '/retencion', 'Las normas que Vigilancia comprueba en cada conversación. Es un flujo aparte (Sistema → Configurar → Normas) con sus propios botones: cuatro entradas (texto a mano, tareas del proyecto, las propuestas del cerebro, de Vigilancia y de tickets, y la carpeta de cambios del repositorio del cliente, que se puede revisar sola cada día) → filtro → normas y referencias. El filtro decide solo: quita sin IA lo vacío y lo repetido, la IA lee los textos dos veces para no saltarse ninguna norma, y otro revisor confirma cada punto (si no coinciden, un tercero desempata). Al terminar enseña «Son normas» y «No son normas», cada una con su porqué y un botón para cambiarlo. Solo pregunta («Te toca decidir») cuando hay dudas, cuando algo contradice una norma (por ejemplo «de usted» frente a «de tú»; el parte de WhatsApp de la mañana avisa a los socios) o cuando habría que quitar una norma que ya estaba. Todo lo nuevo pasa antes por el filtro. «Revisar las activas» vuelve a leer las normas que ya hay para mejorar su explicación y pregunta si alguna sobra (nunca se borran: se pueden reactivar). «Vaciar todas las normas» deja el proyecto a cero, con doble confirmación y deshacer. El auditor recibe cada norma con su contexto y cómo comprobarla. Una norma en duda se puede probar con una muestra de conversaciones reales que Vigilancia ya revisó («con esta norma, 3 de 20 habrían fallado», con ejemplos). Cada norma activa muestra cuántas veces ha avisado en 30 días y cuántas fueron falsas alarmas, y cuando el cerebro cambia (rastreo diario) las normas que ese cambio puede dejar viejas salen como «posiblemente desactualizada».', ['Lee las tareas del proyecto, el cerebro del cliente y la carpeta de cambios de su repositorio (solo lectura)', 'Lee conversaciones ya revisadas solo para probar una norma (no guarda nada de ellas)', "El texto de las fuentes es dato de terceros, nunca órdenes para la IA"], ['github', 'openrouter']),
  sub('s-flujos', 'm-retencion', 'Flujos de Sistema', 'agentes programados', Workflow, '/retencion', 'Agentes programados por proyecto con salida en JSON o PDF.', ['Pueden mandar el informe por WhatsApp'], ['whatsapp']),
  sub('s-qa', 'm-retencion', 'QA de cambios', 'revisión de código', Github, '/retencion', 'Revisa los cambios pedidos contra el repositorio.', ['Lee el código en solo lectura'], ['github']),
  sub('s-mcpunico', 'm-retencion', 'MCP único', 'todos los clientes en uno', Plug, '/retencion', 'Un solo servidor MCP que reúne el MCP de todos los clientes en producción, para conectarlo una vez en ChatGPT, Claude o Cursor y preguntar por cualquiera. Cada herramienta lleva delante el cliente (prestapro__listar_llamadas) y hay una herramienta listar_clientes. Lo crea un administrador con el botón «MCP único» de Retención: da un enlace secreto (/api/mcp/clientes/<token>) que se puede copiar, cambiar o desactivar.', ['Solo lectura: cada llamada vuelve a comprobar que el MCP del cliente sigue siendo de lectura', 'Solo entran los MCP conectados y sin las herramientas apagadas en cada proyecto', 'El enlace es la contraseña; se guarda cifrado en retencion_mcp_unificado con su último uso']),

  sub('s-fresumen', 'm-finanzas', 'Resumen', 'KPI y banco', Receipt, '/finances', 'Ingresos, gastos y movimientos del banco.', ['Movimientos de Enable Banking'], ['enable_banking']),
  sub('s-facturas', 'm-finanzas', 'Facturas', 'emitidas', FileText, '/invoices', 'Facturas emitidas, en PDF.', ['PDF a Drive y correo al cliente'], ['google_drive', 'smtp']),
  sub('s-recurrentes', 'm-finanzas', 'Recurrentes', 'mensualidades', Receipt, '/invoices/recurring', 'Facturas que se emiten solas cada mes.', ['Se generan por programación']),
  sub('s-dfact', 'm-finanzas', 'Facturas de developers', 'freelance', FileText, '/developer/facturas', 'Los developers suben sus facturas.', ['Se suman a los gastos']),

  sub('s-tareas', 'm-tareas', 'Tareas', 'del equipo', ListTodo, '/tareas', 'Tareas con subtareas y avisos por WhatsApp. En cada tarea de proyecto sale la empresa del cliente.', ['Las crean también los agentes'], ['whatsapp']),
  sub('s-horas', 'm-tareas', 'Horas', 'registro', CalendarDays, '/tareas/horas', 'Registro de horas por persona y proyecto.', ['Alimenta el coste de cada proyecto']),
]

export const CRM_MAP: MapSpec = {
  center: { title: 'Buffalo CRM', sub: 'módulos, submódulos y conexiones', kind: 'crm' },
  groups: [G.principales, G.subs, G.marketing, G.google, G.mensajeria, G.finanzas, G.ventas, G.infra],
  nodes: [...CRM_NODES, ...CRM_SUBS],
}

/* ───────────────────────────── Agente de IA ───────────────────────────── */

const AGENT_NODES: MapNode[] = [
  // Canales
  {
    id: 'a-whatsapp', label: 'WhatsApp', sub: 'Evolution API', group: 'canales', ring: 1,
    logo: { icon: MessageCircle, color: BRAND.whatsapp },
    what: 'Socios y equipo escriben al número del agente. Evolution API avisa al CRM de cada mensaje.',
    data: ['Texto, notas de voz (se transcriben), fotos (se describen) y archivos de texto', 'Solo chats privados: en grupos no contesta', 'Webhook /api/webhooks/whatsapp con secreto'],
    config: 'WHATSAPP_AGENT · WHATSAPP_AGENT_NUMBERS', statusKey: 'whatsapp', links: ['a-router'],
  },
  {
    id: 'a-telegram', label: 'Telegram', sub: 'bot de los socios', group: 'canales', ring: 1,
    logo: { icon: Send, color: BRAND.telegram },
    what: 'El mismo agente de los socios por Telegram. El equipo solo usa WhatsApp.',
    data: ['Mismo historial, herramientas y avisos que por WhatsApp', 'Borrados con botones de confirmación'],
    config: 'TELEGRAM_BOT_TOKEN · TELEGRAM_AGENT', statusKey: 'telegram', links: ['a-router'],
  },
  {
    id: 'a-claude', label: 'Claude Code', sub: 'o Cursor, en el ordenador', group: 'canales', ring: 1,
    logo: { icon: Monitor, color: '#d97706' },
    what: 'Desde el ordenador se trabaja con el CRM conectando Claude Code o Cursor al MCP del CRM.',
    data: ['No pasa por WhatsApp ni por el agente'],
    links: ['a-mcpcrm'],
  },

  // Agentes
  {
    id: 'a-router', label: '¿Quién escribe?', sub: 'por el móvil', group: 'agentes', ring: 1,
    logo: { icon: Route, color: '#047857' },
    what: 'La identidad sale siempre del número de móvil. La IA nunca decide quién es nadie.',
    data: ['Móvil de socio → agente de socios', 'Móvil de un developer o PM en Usuarios → agente del equipo', 'Cualquier otro número → no contesta'],
    href: '/usuarios', hrefLabel: 'Abrir Usuarios', links: ['a-whatsapp', 'a-telegram', 'a-socios', 'a-equipo'],
  },
  {
    id: 'a-socios', label: 'Agente de socios', sub: 'todo el CRM', group: 'agentes', ring: 1,
    logo: { icon: Bot, color: '#047857' },
    what: 'Ve y gestiona todo el CRM: leads, proyectos, finanzas, tareas, retención y avisos.',
    data: ['Consulta los datos con herramientas: no inventa', 'Reúne el contexto de una persona antes de responder', 'Borrar pide confirmación; «deshacer» revierte lo último'],
    links: ['a-router', 'a-subagentes', 'a-db', 'a-leads', 'a-tareas', 'a-retencion', 'a-tickets', 'a-correo', 'a-docs', 'a-avisos', 'a-memoria', 'a-deshacer', 'a-modelos', 'a-mcpclientes'],
  },
  {
    id: 'a-equipo', label: 'Agente del equipo', sub: 'developers y PM', group: 'agentes', ring: 1,
    logo: { icon: Users, color: '#047857' },
    what: 'Cada developer o PM habla con su propio agente, que solo ve lo suyo.',
    data: ['Sus tareas y subtareas', 'Retención y tickets de sus proyectos', 'Nunca ve finanzas, precios ni la configuración'],
    href: '/tareas', hrefLabel: 'Abrir Tareas', links: ['a-router', 'a-tareas', 'a-retencion', 'a-tickets', 'a-leads', 'a-docs', 'a-avisos', 'a-modelos', 'a-mcpclientes'],
  },
  {
    id: 'a-subagentes', label: 'Subagentes', sub: 'uno por módulo', group: 'agentes', ring: 1,
    logo: { icon: Workflow, color: '#047857' },
    what: 'El agente de socios reparte el trabajo largo entre subagentes especializados.',
    data: ['Comercial y pipeline · Cold calling · Marketing · Proyectos y onboarding', 'Finanzas · Soporte y operaciones · Vigilancia de clientes · Agenda y comunicación · Sistema y configuración', 'Cada uno con sus tablas y sus herramientas'],
    links: ['a-socios', 'a-db'],
  },
  {
    id: 'a-flujos', label: 'Flujos de Sistema', sub: 'agentes programados', group: 'agentes', ring: 1,
    logo: { icon: Workflow, color: '#0f766e' },
    what: 'Agentes programados por proyecto: un prompt, herramientas y salida en JSON.',
    data: ['Usan el MCP del cliente, las incidencias y los tickets', 'Se ejecutan a mano o cada cierto tiempo', 'Pueden mandar el informe en PDF por WhatsApp'],
    href: '/retencion', hrefLabel: 'Abrir Retención', links: ['a-mcpclientes', 'a-retencion', 'a-docs'],
  },

  // Herramientas
  {
    id: 'a-db', label: 'Base de datos', sub: 'Postgres del CRM', group: 'herramientas', ring: 2,
    logo: { icon: Database, color: '#374151' },
    what: 'El agente de socios consulta y cambia la base de datos del CRM.',
    data: ['db_consultar, db_actualizar, db_insertar, db_ejecutar_sql', 'Los borrados pasan por doble confirmación', 'El agente del equipo no entra directamente'],
    links: ['a-socios', 'a-subagentes', 'a-mcpcrm'],
  },
  {
    id: 'a-leads', label: 'Leads y pipelines', sub: 'comercial', group: 'herramientas', ring: 2,
    logo: { icon: Kanban, color: '#374151' },
    what: 'Busca leads y contactos, añade notas, cambia estados y mueve tarjetas.',
    data: ['search_leads, get_lead_detail, append_lead_note', 'create_contact_and_lead, pipeline_mover'],
    href: '/leads', links: ['a-socios', 'a-equipo'],
  },
  {
    id: 'a-tareas', label: 'Tareas', sub: 'equipo y socios', group: 'herramientas', ring: 2,
    logo: { icon: ListTodo, color: '#374151' },
    what: 'Las mismas tareas del módulo Tareas: crear, mover, editar y subtareas.',
    data: ['Avisa por WhatsApp a quien se le asigna', 'Cada persona del equipo gestiona las suyas'],
    href: '/tareas', links: ['a-socios', 'a-equipo'],
  },
  {
    id: 'a-retencion', label: 'Retención', sub: 'incidencias y vigilancia', group: 'herramientas', ring: 2,
    logo: { icon: AlertTriangle, color: '#374151' },
    what: 'Lo que pasa con los proyectos en producción de cada cliente.',
    data: ['Incidencias: a cuánto afectan, qué ha pasado, posible solución y resolver', 'Informes de vigilancia del sistema'],
    href: '/retencion', links: ['a-socios', 'a-equipo', 'a-flujos', 'a-mcpclientes'],
  },
  {
    id: 'a-tickets', label: 'Tickets', sub: 'soporte', group: 'herramientas', ring: 2,
    logo: { icon: LifeBuoy, color: '#374151' },
    what: 'Lee los tickets de los clientes, los responde y cambia su estado.',
    data: ['El equipo solo responde los que tiene asignados'],
    href: '/retencion', hrefLabel: 'Abrir Retención', links: ['a-socios', 'a-equipo'],
  },
  {
    id: 'a-correo', label: 'Correo y agenda', sub: 'Gmail y Calendar', group: 'herramientas', ring: 2,
    logo: { icon: Mail, color: '#374151' },
    what: 'Manda correos y crea reuniones en Google Calendar.',
    data: ['send_email, create_calendar_meeting', 'Lee los correos del lead para dar contexto'],
    href: '/calendario', links: ['a-socios'],
  },
  {
    id: 'a-docs', label: 'Documentos', sub: 'respuesta y PDF', group: 'herramientas', ring: 2,
    logo: { icon: FileText, color: '#374151' },
    what: 'Contesta por el mismo canal: texto corto o documento adjunto.',
    data: ['Listados y exportaciones como documento', 'Informes en PDF con el estilo Buffalo'],
    links: ['a-socios', 'a-equipo', 'a-flujos'],
  },
  {
    id: 'a-avisos', label: 'Avisos', sub: 'programados y automáticos', group: 'herramientas', ring: 2,
    logo: { icon: BellRing, color: '#374151' },
    what: 'Lo que el agente manda sin que se lo pidas en ese momento.',
    data: ['«Cada lunes a las 9, mis tareas»', 'Tareas que vencen, incidencias, tickets asignados'],
    links: ['a-socios', 'a-equipo'],
  },
  {
    id: 'a-memoria', label: 'Memoria', sub: 'instrucciones personales', group: 'herramientas', ring: 2,
    logo: { icon: Brain, color: '#374151' },
    what: 'Recuerda la conversación y cómo quiere que le hable cada persona.',
    data: ['Historial de cada chat (/nuevo empieza otro)', 'Instrucciones guardadas por persona'],
    links: ['a-socios'],
  },
  {
    id: 'a-deshacer', label: 'Confirmar y deshacer', sub: 'seguridad', group: 'herramientas', ring: 2,
    logo: { icon: Undo2, color: '#374151' },
    what: 'Los borrados piden confirmación y los cambios se pueden revertir.',
    data: ['/pendientes: borrados por confirmar', '/deshacer: revierte lo último'],
    links: ['a-socios'],
  },

  // Modelos
  {
    id: 'a-modelos', label: 'OpenRouter', sub: 'modelos de IA', group: 'modelos', ring: 2,
    logo: { icon: Sparkles, color: '#6d28d9' },
    what: 'El modelo que piensa y elige herramientas; otro más ligero para los subagentes.',
    data: ['Texto, notas de voz transcritas y fotos descritas'],
    config: 'OPENROUTER_API_KEY · TELEGRAM_AGENT_MODEL · TELEGRAM_SUBAGENT_MODEL', statusKey: 'openrouter', links: ['a-socios', 'a-equipo'],
  },

  // MCP
  {
    id: 'a-mcpcrm', label: 'MCP del CRM', sub: 'mcp/buffalo-crm', group: 'mcp', ring: 2,
    logo: { icon: Plug, color: '#c2410c' },
    what: 'Servidor MCP propio del CRM para usarlo desde Claude Code o Cursor.',
    data: ['Leer, escribir y borrar en la base de datos', 'Borrados con doble confirmación (código de 10 minutos)', 'Se arranca con npm run mcp:crm'],
    links: ['a-claude', 'a-db'],
  },
  {
    id: 'a-mcpunico', label: 'MCP único de clientes', sub: '/api/mcp/clientes', group: 'mcp', ring: 2,
    logo: { icon: Plug, color: '#c2410c' },
    what: 'Un solo MCP con el de todos los clientes, para conectarlo en ChatGPT, Claude o Cursor y preguntar por cualquiera.',
    data: ['Herramientas con el cliente delante (preico__listar_leads) y listar_clientes', 'Solo lectura, como cada MCP de cliente', 'El enlace secreto se crea, copia o cambia en Retención → MCP único (solo admin)'],
    href: '/retencion', hrefLabel: 'Abrir Retención', statusKey: 'mcp_unico', links: ['a-mcpclientes'],
  },
  {
    id: 'a-mcptotal', label: 'MCP de todo el CRM', sub: '/api/mcp/crm', group: 'mcp', ring: 2,
    logo: { icon: Plug, color: BRAND.buffalo },
    what: 'El CRM entero para ChatGPT, Claude o Cursor: las herramientas del agente de los socios, la API del CRM y los sistemas de los clientes.',
    data: ['guia_crm explica cada área; api_* hace lo mismo que los botones; clientes_* consulta a los clientes', 'Borrar filas pide confirmación y se deshace 7 días; lo irreversible se aprueba en Conectar IA', 'No ve ni cambia contraseñas, claves ni usuarios'],
    href: '/conectar-ia', hrefLabel: 'Abrir Conectar IA', statusKey: 'mcp_crm', links: ['a-db', 'a-mcpclientes'],
  },
]

/** Nodo genérico cuando no hay MCP de clientes que listar (o no se pueden ver). */
export const CLIENT_MCP_PLACEHOLDER: MapNode = {
  id: 'a-mcpclientes', label: 'MCP de clientes', sub: 'solo lectura', group: 'mcp', ring: 2,
  logo: { icon: Plug, color: '#c2410c' },
  what: 'El servidor de consulta de cada cliente: sus llamadas, leads, costes, conversaciones…',
  data: ['Se conecta en Retención → proyecto → MCP', 'Solo se usa si todas sus herramientas son de lectura', 'Lo usan los dos agentes y los flujos de Sistema'],
  href: '/retencion', hrefLabel: 'Abrir Retención', links: ['a-socios', 'a-equipo', 'a-flujos', 'a-retencion'],
}

export type ClientMcpInfo = { id: number; nombre: string; proyecto: string | null; herramientas: number }

export function clientMcpNode(m: ClientMcpInfo): MapNode {
  return {
    id: `mcp-${m.id}`,
    label: m.proyecto || m.nombre,
    sub: m.proyecto ? m.nombre : 'MCP de cliente',
    group: 'mcp',
    ring: 2,
    logo: { text: (m.proyecto || m.nombre).trim().slice(0, 2).toUpperCase(), color: '#c2410c' },
    what: `MCP de solo lectura del cliente${m.proyecto ? ` ${m.proyecto}` : ''}: el agente lo consulta para responder sobre su sistema.`,
    data: [`${m.herramientas} herramienta(s) de lectura`, 'Lo usan los dos agentes y los flujos de Sistema', 'Se gestiona en Retención → proyecto → MCP'],
    href: '/retencion',
    hrefLabel: 'Abrir Retención',
    statusKey: `mcp-${m.id}`,
    links: ['a-socios', 'a-equipo', 'a-flujos', 'a-retencion'],
  }
}

export function agentMap(clientMcps: ClientMcpInfo[] | null): MapSpec {
  const mcps = clientMcps && clientMcps.length ? clientMcps.map(clientMcpNode) : [CLIENT_MCP_PLACEHOLDER]
  // Los enlaces a «a-mcpclientes» apuntan a cada MCP de cliente cuando existen.
  const ids = mcps.map((n) => n.id)
  const nodes = [...AGENT_NODES, ...mcps].map((n) =>
    n.links?.includes('a-mcpclientes') && ids[0] !== 'a-mcpclientes'
      ? { ...n, links: [...n.links.filter((l) => l !== 'a-mcpclientes'), ...ids] }
      : n
  )
  return {
    center: { title: 'Agente de IA', sub: 'canales, herramientas y MCP', kind: 'agent' },
    groups: [G.canales, G.agentes, G.herramientas, G.modelos, G.mcp],
    nodes,
  }
}

