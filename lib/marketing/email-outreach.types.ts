/**
 * Email outreach (Warmbly): tipos, umbrales y cálculos puros (sin base de datos).
 * Lo que manda es lo que acaba en reunión; las aperturas no se usan (Apple y los filtros las inflan).
 */

export const REPLY_TYPES = [
  { id: 'positiva', label: 'Interesado', tone: 'good' },
  { id: 'ahora_no', label: 'Ahora no', tone: 'neutral' },
  { id: 'negativa', label: 'No interesa', tone: 'bad' },
  { id: 'fuera_oficina', label: 'Fuera de oficina', tone: 'neutral' },
  { id: 'baja', label: 'Baja', tone: 'neutral' },
  { id: 'otra', label: 'Otra', tone: 'neutral' },
] as const
export type ReplyType = (typeof REPLY_TYPES)[number]['id']

export type Tone = 'good' | 'warn' | 'bad' | 'neutral'

/** Umbrales del semáforo (propuestos; Warmbly pausa por defecto con un 8 % de rebotes). */
export const THRESHOLDS = {
  rebotes: { good: 2, warn: 5 }, // % de envíos: <2 verde, <5 ámbar, resto rojo
  bajas: { good: 1, warn: 2 }, // % de contactos
  personal: { good: 80, warn: 60 }, // % de contactos con email de persona (no info@)
  buzones: { good: 100, warn: 80 }, // % de buzones sanos
  positivaSinContestarHoras: 24,
} as const

export const lowerIsBetter = (v: number | null, t: { good: number; warn: number }): Tone =>
  v == null ? 'neutral' : v < t.good ? 'good' : v < t.warn ? 'warn' : 'bad'
export const higherIsBetter = (v: number | null, t: { good: number; warn: number }): Tone =>
  v == null ? 'neutral' : v >= t.good ? 'good' : v >= t.warn ? 'warn' : 'bad'

const GENERIC = /^(info|informacion|contact[oe]?|hola|hello|admin|administracion|oficina|office|recepcion|secretaria|comercial|ventas|sales|despacho|gestion|consultas|atencion(alcliente)?|clientes|soporte|support|mail|correo|noreply|no-reply|general|empresa|team|equipo)[0-9._-]*@/i
/** ¿Es el email de una persona (y no info@, oficina@…)? */
export const isPersonalEmail = (email: string) => !GENERIC.test(email.trim())

export const nichoOf = (campaign: string | null | undefined): string => {
  const c = (campaign || '').toLowerCase()
  if (/\b(af|fincas|administrador)/.test(c)) return 'Administradores de fincas'
  if (/\b(inm|inmobiliari)/.test(c)) return 'Inmobiliarias'
  return 'Otros'
}

// ——— Datos que llegan de Warmbly (formato de entrada) ———
export type DailyRow = {
  fecha: string // YYYY-MM-DD
  campaign_id: string
  campaign_name: string
  nicho?: string | null
  enviados: number
  contactos_nuevos: number
  respuestas: number
  positivas: number
  ahora_no?: number
  negativas?: number
  fuera_oficina?: number
  bajas: number
  rebotes: number
  quejas?: number
}
export type StepRow = { campaign_id: string; paso: number; variante: string; asunto?: string | null; enviados: number; respuestas: number; positivas: number; rebotes: number }
export type MailboxRow = { email: string; estado: 'sano' | 'aviso' | 'mal'; enviados_hoy: number; limite_dia: number; warmup_reply_rate?: number | null }
export type ContactRow = { email: string; campaign_id: string; nicho?: string | null; personal?: boolean | null; added_at?: string | null }
export type ReplyRow = { id: string; email: string; campaign_id: string; tipo: ReplyType; recibida_at: string; contestada_at?: string | null; nombre?: string | null; empresa?: string | null }

// ——— Lo que ve la pantalla ———
export type CampaignStats = {
  campaign_id: string
  campaign_name: string
  nicho: string
  contactos: number
  enviados: number
  respuestas: number
  positivas: number
  rebotes: number
  bajas: number
  reuniones: number
  tasa_respuesta: number | null
  tasa_positiva: number | null
  coste_reunion: number | null
}
export type StepStats = StepRow & { tasa_respuesta: number | null }
export type EmailAlert = { tone: Tone; icon: 'alert' | 'mail' | 'calendar' | 'cost'; text: string }
export type EmailOutreachData = {
  period: string
  nicho: string | null
  nichos: string[]
  demo: boolean
  connected: boolean
  last_sync: string | null
  kpis: {
    reuniones: number
    reuniones_prev: number
    objetivo_reuniones: number | null
    positivas: number
    tasa_positiva: number | null
    gasto: number
    coste_reunion: number | null
    propuestas: number
    clientes: number
  }
  funnel: { contactados: number; respondieron: number; positivas: number; reunion: number; propuesta: number; reuniones_por_100: number | null }
  salud: {
    rebotes_pct: number | null
    bajas_pct: number | null
    buzones_sanos: number
    buzones_total: number
    envios_buzon_dia: number | null
    limite_buzon_dia: number | null
    personal_pct: number | null
  }
  campaigns: CampaignStats[]
  steps: Record<string, StepStats[]>
  replies: Record<ReplyType, number>
  respuesta_media_min: number | null
  alerts: EmailAlert[]
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)
const money = (n: number) => Math.round(n * 100) / 100

export function campaignStats(
  daily: DailyRow[],
  meetingsByCampaign: Map<string, number>,
  spendByCampaign: (c: string) => number
): CampaignStats[] {
  const by = new Map<string, CampaignStats>()
  for (const d of daily) {
    const c =
      by.get(d.campaign_id) ??
      ({
        campaign_id: d.campaign_id,
        campaign_name: d.campaign_name,
        nicho: d.nicho || nichoOf(d.campaign_name),
        contactos: 0,
        enviados: 0,
        respuestas: 0,
        positivas: 0,
        rebotes: 0,
        bajas: 0,
        reuniones: 0,
        tasa_respuesta: null,
        tasa_positiva: null,
        coste_reunion: null,
      } as CampaignStats)
    c.contactos += d.contactos_nuevos
    c.enviados += d.enviados
    c.respuestas += d.respuestas
    c.positivas += d.positivas
    c.rebotes += d.rebotes
    c.bajas += d.bajas
    c.campaign_name = d.campaign_name || c.campaign_name
    by.set(d.campaign_id, c)
  }
  return Array.from(by.values())
    .map((c) => {
      const reuniones = meetingsByCampaign.get(c.campaign_id) || 0
      const spend = spendByCampaign(c.campaign_id)
      return {
        ...c,
        reuniones,
        tasa_respuesta: pct(c.respuestas, c.contactos),
        tasa_positiva: pct(c.positivas, c.contactos),
        coste_reunion: spend > 0 && reuniones > 0 ? money(spend / reuniones) : null,
      }
    })
    .sort((a, b) => b.reuniones - a.reuniones || b.positivas - a.positivas || b.contactos - a.contactos)
}

export function buildEmailData(input: {
  period: string
  nicho: string | null
  demo?: boolean
  last_sync: string | null
  daily: DailyRow[]
  steps: StepRow[]
  mailboxes: MailboxRow[]
  contacts: ContactRow[]
  replies: ReplyRow[]
  /** Reuniones del canal email en el mes, con la campaña si se sabe */
  meetings: { lead_id: number | null; campaign_id: string | null; auto: boolean }[]
  reuniones_prev: number
  objetivo_reuniones: number | null
  propuestas: number
  clientes: number
  gasto: number
  now?: Date
}): EmailOutreachData {
  const now = input.now ?? new Date()
  const allNichos = Array.from(new Set(input.daily.map((d) => d.nicho || nichoOf(d.campaign_name)))).sort()
  const keep = (n: string | null | undefined, name?: string) => !input.nicho || (n || nichoOf(name)) === input.nicho
  const campaignNicho = new Map(input.daily.map((d) => [d.campaign_id, d.nicho || nichoOf(d.campaign_name)]))
  const daily = input.daily.filter((d) => keep(d.nicho, d.campaign_name))
  const inCampaigns = new Set(daily.map((d) => d.campaign_id))
  const replies = input.replies.filter((r) => !input.nicho || inCampaigns.has(r.campaign_id))
  const contacts = input.contacts.filter((c) => !input.nicho || keep(c.nicho ?? campaignNicho.get(c.campaign_id)))
  const meetings = input.meetings.filter((m) => !input.nicho || (m.campaign_id != null && inCampaigns.has(m.campaign_id)))

  const sum = (k: keyof DailyRow) => daily.reduce((s, d) => s + (Number(d[k]) || 0), 0)
  const contactados = sum('contactos_nuevos')
  const enviados = sum('enviados')
  const respuestas = sum('respuestas')
  const positivas = sum('positivas')
  const reunion = meetings.length
  // El gasto es del canal entero: con un nicho filtrado se reparte por contactos
  const totalContactos = input.daily.reduce((s, d) => s + d.contactos_nuevos, 0)
  const gasto = input.nicho && totalContactos > 0 ? money((input.gasto * contactados) / totalContactos) : input.gasto
  const spendShare = (cid: string) => {
    const c = input.daily.filter((d) => d.campaign_id === cid).reduce((s, d) => s + d.contactos_nuevos, 0)
    return totalContactos > 0 ? (input.gasto * c) / totalContactos : 0
  }
  const meetByCampaign = new Map<string, number>()
  for (const m of meetings) if (m.campaign_id) meetByCampaign.set(m.campaign_id, (meetByCampaign.get(m.campaign_id) || 0) + 1)

  const repliesByType = Object.fromEntries(
    (['positiva', 'ahora_no', 'negativa', 'fuera_oficina', 'baja', 'otra'] as ReplyType[]).map((t) => [t, 0])
  ) as Record<ReplyType, number>
  if (replies.length) for (const r of replies) repliesByType[r.tipo] = (repliesByType[r.tipo] || 0) + 1
  else {
    repliesByType.positiva = positivas
    repliesByType.ahora_no = sum('ahora_no')
    repliesByType.negativa = sum('negativas')
    repliesByType.fuera_oficina = sum('fuera_oficina')
    repliesByType.baja = sum('bajas')
  }
  const answered = replies.filter((r) => r.tipo === 'positiva' && r.contestada_at)
  const respuesta_media_min = answered.length
    ? Math.round(answered.reduce((s, r) => s + (Date.parse(r.contestada_at!) - Date.parse(r.recibida_at)) / 60000, 0) / answered.length)
    : null

  const sanos = input.mailboxes.filter((m) => m.estado === 'sano').length
  const envBuzon = input.mailboxes.length ? Math.round(input.mailboxes.reduce((s, m) => s + m.enviados_hoy, 0) / input.mailboxes.length) : null
  const limBuzon = input.mailboxes.length ? Math.round(input.mailboxes.reduce((s, m) => s + m.limite_dia, 0) / input.mailboxes.length) : null
  const personal = contacts.length
    ? pct(contacts.filter((c) => c.personal ?? isPersonalEmail(c.email)).length, contacts.length)
    : null

  const salud = {
    rebotes_pct: pct(sum('rebotes'), enviados),
    bajas_pct: pct(sum('bajas'), contactados),
    buzones_sanos: sanos,
    buzones_total: input.mailboxes.length,
    envios_buzon_dia: envBuzon,
    limite_buzon_dia: limBuzon,
    personal_pct: personal,
  }

  const alerts: EmailAlert[] = []
  const late = replies.filter(
    (r) => r.tipo === 'positiva' && !r.contestada_at && now.getTime() - Date.parse(r.recibida_at) > THRESHOLDS.positivaSinContestarHoras * 3_600_000
  )
  if (late.length) alerts.push({ tone: 'bad', icon: 'alert', text: `${late.length} ${late.length === 1 ? 'respuesta positiva' : 'respuestas positivas'} sin contestar desde hace más de 24 h` })
  if (lowerIsBetter(salud.rebotes_pct, THRESHOLDS.rebotes) === 'bad') alerts.push({ tone: 'bad', icon: 'mail', text: `Rebotes del ${salud.rebotes_pct} %: revisa la lista antes de seguir enviando` })
  for (const m of input.mailboxes.filter((x) => x.estado !== 'sano'))
    alerts.push({ tone: m.estado === 'mal' ? 'bad' : 'warn', icon: 'mail', text: `Buzón ${m.email} ${m.estado === 'mal' ? 'con mala salud: páralo o baja envíos' : 'con avisos: vigila los envíos'}` })
  if (higherIsBetter(personal, THRESHOLDS.personal) === 'bad') alerts.push({ tone: 'warn', icon: 'alert', text: `Solo el ${personal} % de los contactos son de una persona (no info@): busca decisores` })
  const auto = meetings.filter((m) => m.auto).length
  if (auto) alerts.push({ tone: 'neutral', icon: 'calendar', text: `${auto} ${auto === 1 ? 'reunión de Cal atribuida' : 'reuniones de Cal atribuidas'} sola${auto === 1 ? '' : 's'} a su campaña` })
  if (input.gasto <= 0 && (contactados > 0 || input.demo === false)) alerts.push({ tone: 'warn', icon: 'cost', text: 'Sin costes apuntados este mes: pon Evaboot, dominios y buzones en «Costes»' })

  const steps: Record<string, StepStats[]> = {}
  for (const s of input.steps.filter((x) => inCampaigns.has(x.campaign_id)))
    (steps[s.campaign_id] ||= []).push({ ...s, tasa_respuesta: pct(s.respuestas, s.enviados) })
  for (const k of Object.keys(steps)) steps[k].sort((a, b) => a.paso - b.paso || a.variante.localeCompare(b.variante))

  return {
    period: input.period,
    nicho: input.nicho,
    nichos: allNichos,
    demo: !!input.demo,
    connected: input.daily.length > 0 || input.mailboxes.length > 0,
    last_sync: input.last_sync,
    kpis: {
      reuniones: reunion,
      reuniones_prev: input.reuniones_prev,
      objetivo_reuniones: input.objetivo_reuniones,
      positivas,
      tasa_positiva: pct(positivas, contactados),
      gasto,
      coste_reunion: gasto > 0 && reunion > 0 ? money(gasto / reunion) : null,
      propuestas: input.propuestas,
      clientes: input.clientes,
    },
    funnel: { contactados, respondieron: respuestas, positivas, reunion, propuesta: input.propuestas, reuniones_por_100: contactados ? Math.round((reunion / contactados) * 1000) / 10 : null },
    salud,
    campaigns: campaignStats(daily, meetByCampaign, spendShare),
    steps,
    replies: repliesByType,
    respuesta_media_min,
    alerts,
  }
}

/** Datos de ejemplo para ver la pantalla antes de conectar Warmbly. */
export function demoEmailData(period: string, nicho: string | null): EmailOutreachData {
  const [y, m] = period.split('-').map(Number)
  const day = (d: number) => `${period}-${String(d).padStart(2, '0')}`
  const camps = [
    { id: 'demo-af', name: 'AF · Cataluña · v2', nicho: 'Administradores de fincas', c: 164, r: 9, p: 5 },
    { id: 'demo-inm', name: 'INM · Cataluña · v1', nicho: 'Inmobiliarias', c: 208, r: 7, p: 2 },
  ]
  const daily: DailyRow[] = camps.flatMap((k) =>
    [3, 10, 17, 24].map((d, i) => ({
      fecha: day(d),
      campaign_id: k.id,
      campaign_name: k.name,
      nicho: k.nicho,
      enviados: Math.round((k.c * 2.4) / 4),
      contactos_nuevos: Math.round(k.c / 4) + (i === 0 ? k.c % 4 : 0),
      respuestas: Math.floor(k.r / 4) + (i === 0 ? k.r % 4 : 0),
      positivas: Math.floor(k.p / 4) + (i === 0 ? k.p % 4 : 0),
      ahora_no: i === 1 ? 1 : 0,
      negativas: i % 2 ? 1 : 0,
      fuera_oficina: 2,
      bajas: i === 2 ? 1 : 0,
      rebotes: 2,
    }))
  )
  const now = new Date(y, m - 1, 26, 12)
  const replies: ReplyRow[] = [
    { id: 'r1', email: 'ana@fincas-ejemplo.es', campaign_id: 'demo-af', tipo: 'positiva', recibida_at: new Date(now.getTime() - 30 * 3_600_000).toISOString(), contestada_at: null },
    { id: 'r2', email: 'jordi@fincas-ejemplo.es', campaign_id: 'demo-af', tipo: 'positiva', recibida_at: new Date(now.getTime() - 50 * 3_600_000).toISOString(), contestada_at: null },
    { id: 'r3', email: 'marta@inmo-ejemplo.es', campaign_id: 'demo-inm', tipo: 'positiva', recibida_at: new Date(now.getTime() - 90 * 3_600_000).toISOString(), contestada_at: new Date(now.getTime() - 86 * 3_600_000).toISOString() },
  ]
  return {
    ...buildEmailData({
      period,
      nicho,
      demo: true,
      last_sync: new Date(Date.now() - 12 * 60_000).toISOString(),
      daily,
      steps: [
        { campaign_id: 'demo-af', paso: 1, variante: 'A', asunto: '¿Cuántas llamadas de vecinos atendéis al día?', enviados: 82, respuestas: 4, positivas: 3, rebotes: 2 },
        { campaign_id: 'demo-af', paso: 1, variante: 'B', asunto: 'Una pregunta sobre la oficina', enviados: 82, respuestas: 2, positivas: 1, rebotes: 1 },
        { campaign_id: 'demo-af', paso: 2, variante: 'A', asunto: null, enviados: 150, respuestas: 2, positivas: 1, rebotes: 0 },
        { campaign_id: 'demo-af', paso: 3, variante: 'A', asunto: null, enviados: 80, respuestas: 1, positivas: 0, rebotes: 0 },
        { campaign_id: 'demo-inm', paso: 1, variante: 'A', asunto: 'Leads de portales sin contestar', enviados: 208, respuestas: 4, positivas: 1, rebotes: 4 },
        { campaign_id: 'demo-inm', paso: 2, variante: 'A', asunto: null, enviados: 190, respuestas: 2, positivas: 1, rebotes: 0 },
        { campaign_id: 'demo-inm', paso: 3, variante: 'A', asunto: null, enviados: 101, respuestas: 1, positivas: 0, rebotes: 0 },
      ],
      mailboxes: [1, 2, 3, 4, 5, 6].map((i) => ({ email: `ventas${i}@dominio-ejemplo.es`, estado: i === 3 ? 'aviso' : 'sano', enviados_hoy: 24, limite_dia: 30 })),
      contacts: Array.from({ length: 50 }, (_, i) => ({ email: i < 16 ? `info${i}@ejemplo.es` : `persona${i}@ejemplo.es`, campaign_id: i % 2 ? 'demo-af' : 'demo-inm', nicho: i % 2 ? 'Administradores de fincas' : 'Inmobiliarias' })),
      replies,
      meetings: [
        { lead_id: null, campaign_id: 'demo-af', auto: true },
        { lead_id: null, campaign_id: 'demo-af', auto: false },
        { lead_id: null, campaign_id: 'demo-af', auto: false },
        { lead_id: null, campaign_id: 'demo-inm', auto: false },
      ],
      reuniones_prev: 2,
      objetivo_reuniones: 6,
      propuestas: 2,
      clientes: 0,
      gasto: 284,
      now,
    }),
    respuesta_media_min: 200,
  }
}
