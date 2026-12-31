/**
 * MODO DEMO (solo local): responde a /api/ventas/* con datos INVENTADOS en el navegador,
 * para ver las pantallas reales sin base de datos. Nada sale del navegador ni se guarda:
 * al recargar vuelve a empezar.
 */
import { MEDIOS_CONTACTO, STAGE_BY_KEY, estaParada, sumaConceptos, type VentasStageKey } from '@/lib/ventas/config'
import type { VentasBoard, VentasCard, VentasPanel } from '@/lib/ventas/types'

const H = 3_600_000
const D = 24 * H
const ago = (d: number) => new Date(Date.now() - d * D).toISOString()
const at = (days: number, hour: number) => {
  const x = new Date(Date.now() + days * D)
  x.setHours(hour, 0, 0, 0)
  return x.toISOString()
}

type Base = Partial<VentasCard> & Pick<VentasCard, 'nombre' | 'empresa' | 'stage' | 'canal'>
let seq = 0
function card(b: Base): VentasCard {
  seq++
  const id = `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`
  return {
    id,
    contact_id: seq,
    lead_id: seq,
    email: `${b.nombre.split(' ')[0].toLowerCase()}@${(b.empresa || 'empresa').split(' ')[0].toLowerCase()}.es`,
    telefono: '+34 600 000 000',
    stage_name: STAGE_BY_KEY.get(b.stage)!.name,
    amount: 0,
    mensualidad: null,
    conceptos: [],
    notas: null,
    created_at: ago(10),
    dias_en_etapa: 1,
    ultimo_contacto: null,
    dias_ultimo_contacto: null,
    reunion: null,
    canal_detalle: b.canal === 'email' ? 'email' : b.canal === 'google' ? 'web' : b.canal === 'ia' ? 'ai_search' : b.canal === 'redes' ? 'instagram' : 'referral',
    canal_detalle_label: '',
    origen: b.canal === 'email' ? 'email' : b.canal === 'google' ? 'web-form' : 'whatsapp',
    via: null,
    herramienta: null,
    es_prueba: false,
    repite: false,
    motivo: null,
    motivo_nota: null,
    parada: false,
    dias_sin_tocar: b.dias_en_etapa ?? 1,
    proximo_paso: null,
    proximo_fecha: null,
    vencido: false,
    responsable: 'Sergi',
    tags: [],
    ...b,
  } as VentasCard
}

function recalcular(c: VentasCard): VentasCard {
  const hoy = new Date()
  hoy.setHours(0, 0, 0, 0)
  const vencido = !!c.proximo_fecha && new Date(c.proximo_fecha).getTime() < hoy.getTime() && c.stage !== 'ganado' && c.stage !== 'perdido'
  return { ...c, stage_name: STAGE_BY_KEY.get(c.stage)!.name, parada: estaParada(STAGE_BY_KEY.get(c.stage)!, c.dias_sin_tocar), vencido }
}
const dia = (d: number) => new Date(Date.now() + d * D).toISOString()

const contacto = (d: number, by = 'sergi@buffalo') => ({ ultimo_contacto: { at: ago(d), by, medio: 'whatsapp' }, dias_ultimo_contacto: d })

let CARDS: VentasCard[] = [
  card({ nombre: 'Laura Pons', empresa: 'Pons Advocats', stage: 'nuevo', canal: 'google', dias_en_etapa: 0, dias_sin_tocar: 0, proximo_paso: 'Llamar', proximo_fecha: dia(0) }),
  card({ nombre: 'Marc Vidal', empresa: 'Vidal Gestoría', stage: 'nuevo', canal: 'redes', dias_en_etapa: 3, dias_sin_tocar: 3, responsable: 'Ekaitz' }),
  card({ nombre: 'Núria Font', empresa: 'Font & Associats', stage: 'contactado', canal: 'email', herramienta: 'warmbly', dias_en_etapa: 4, dias_sin_tocar: 1, ...contacto(1), proximo_paso: 'Segundo WhatsApp', proximo_fecha: dia(2), responsable: 'Ekaitz' }),
  card({ nombre: 'Jorge Ruiz', empresa: 'Ruiz Asesores', stage: 'contactado', canal: 'ia', dias_en_etapa: 9, dias_sin_tocar: 8, ...contacto(8, 'ekaitz@buffalo'), proximo_paso: 'Llamar', proximo_fecha: dia(-3), responsable: 'Ekaitz' }),
  card({ nombre: 'Elena Soto', empresa: 'Soto Inmobiliaria', stage: 'r1_agendada', canal: 'email', herramienta: 'cavviar', amount: 2200, reunion: { tipo: 'R1', start: at(1, 10) } }),
  card({ nombre: 'Pablo Mena', empresa: 'Mena Fincas', stage: 'r1_agendada', canal: 'email', herramienta: 'cavviar', amount: 2200, reunion: { tipo: 'R1', start: at(2, 12) } }),
  card({ nombre: 'Clara Ibáñez', empresa: 'Ibáñez Abogados', stage: 'r1_hecha', canal: 'red', amount: 2600, dias_en_etapa: 1, dias_sin_tocar: 1, proximo_paso: 'Preparar propuesta', proximo_fecha: dia(1) }),
  card({ nombre: 'Andrés Gil', empresa: 'Gil Consulting', stage: 'r1_hecha', canal: 'google', amount: 2200, dias_en_etapa: 6, dias_sin_tocar: 6 }),
  card({ nombre: 'Sara Molins', empresa: 'Molins Laboral', stage: 'r2_agendada', canal: 'email', herramienta: 'cavviar', amount: 3400, reunion: { tipo: 'R2', start: at(4, 16) } }),
  card({ nombre: 'Tomás Llull', empresa: 'Llull Fiscal', stage: 'propuesta', canal: 'red', amount: 4200, dias_en_etapa: 3, dias_sin_tocar: 2, proximo_paso: 'Resolver dudas del contrato', proximo_fecha: dia(1) }),
  card({ nombre: 'Irene Blasco', empresa: 'Blasco Mediación', stage: 'propuesta', canal: 'redes', amount: 2200, dias_en_etapa: 7, dias_sin_tocar: 7, proximo_paso: 'Seguimiento', proximo_fecha: dia(-1) }),
  card({ nombre: 'Rosa Ferrer', empresa: 'Ferrer Penal', stage: 'propuesta', canal: 'red', amount: 1800, mensualidad: 150, repite: true, dias_en_etapa: 2, dias_sin_tocar: 1, proximo_paso: 'Ampliar el agente a llamadas', proximo_fecha: dia(2) }),
  card({ nombre: 'David Prat', empresa: 'Prat Administradores', stage: 'negociacion', canal: 'email', herramienta: 'warmbly', amount: 5100, mensualidad: 400, conceptos: [{ nombre: 'Agente WhatsApp · Prat Administradores', setup: 3300, mensual: 250 }, { nombre: 'Agente WhatsApp · Prat Fincas (otra empresa)', setup: 1800, mensual: 150 }], dias_en_etapa: 4, dias_sin_tocar: 1, proximo_paso: 'Enviar contrato', proximo_fecha: dia(3) }),
  card({ nombre: 'Rosa Ferrer', empresa: 'Ferrer Penal', stage: 'ganado', canal: 'red', amount: 2950, mensualidad: 250, dias_en_etapa: 2 }),
  card({ nombre: 'Óscar Lara', empresa: 'Lara Inmobiliaria', stage: 'ganado', canal: 'email', herramienta: 'cavviar', amount: 2450, mensualidad: 250, dias_en_etapa: 5 }),
  card({ nombre: 'Marta Sanz', empresa: 'Sanz Seguros', stage: 'perdido', canal: 'google', motivo: 'momento', motivo_nota: 'llamar en abril' }),
  card({ nombre: 'Luis Camps', empresa: 'Camps Patrimonial', stage: 'perdido', canal: 'email', motivo: 'precio' }),
].map(recalcular)

const HIST: Record<string, { id: string; kind: string; title: string; body: string | null; created_by: string | null; created_at: string }[]> = {}

const PANEL: VentasPanel = {
  desde: '',
  hasta: '',
  period: '2027-01',
  kpis: { leads: { valor: 34, antes: 26 }, r1: { valor: 12, antes: 9 }, ganados: { valor: 3, antes: 2 }, euros: { setup: 7600, mrr: 750, antes: 5100 }, repite: { ganados: 1, setup: 1800, mrr: 150 } },
  embudo: { leads: 34, r1: 12, r2: 7, ganados: 3 },
  canales: [
    { canal: 'email', label: 'Email', leads: 16, r1: 7, r2: 4, ganados: 1, euros: 2450, coste_trimestre: 4350, clientes_trimestre: 2 },
    { canal: 'google', label: 'Google (SEO y blog)', leads: 7, r1: 2, r2: 1, ganados: 0, euros: 0, coste_trimestre: 360, clientes_trimestre: 1 },
    { canal: 'ia', label: 'IA (GEO)', leads: 3, r1: 1, r2: 0, ganados: 0, euros: 0, coste_trimestre: 0, clientes_trimestre: 0 },
    { canal: 'redes', label: 'Redes sociales', leads: 5, r1: 1, r2: 1, ganados: 0, euros: 0, coste_trimestre: 0, clientes_trimestre: 0 },
    { canal: 'red', label: 'Red y recomendación', leads: 3, r1: 1, r2: 1, ganados: 2, euros: 5150, coste_trimestre: 0, clientes_trimestre: 3 },
  ],
  motivos: [
    { id: 'no_contesta', label: 'Dejó de contestar', n: 6 },
    { id: 'momento', label: 'No es el momento', n: 4 },
    { id: 'precio', label: 'Precio', n: 3 },
    { id: 'no_encaja', label: 'No encaja', n: 2 },
    { id: 'competencia', label: 'Se fue con otro', n: 1 },
  ],
  objetivos: [
    { clave: 'leads', label: 'Leads nuevos', objetivo: 40, valor: 34 },
    { clave: 'r1', label: 'R1 hechas', objetivo: 16, valor: 12 },
    { clave: 'ganados', label: 'Clientes ganados', objetivo: 4, valor: 3 },
    { clave: 'euros', label: '€ ganados (setup)', objetivo: 9000, valor: 7600 },
  ],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function board(): VentasBoard {
  return {
    pipeline_id: 'demo',
    stages: Array.from(STAGE_BY_KEY.values()).map((s) => ({ key: s.key, name: s.name, avisoDias: s.avisoDias, como: s.como, manual: s.manual })),
    cards: CARDS.filter((c) => !c.es_prueba),
    pruebas: CARDS.filter((c) => c.es_prueba).length,
  }
}

function log(c: VentasCard, title: string, body: string | null = null) {
  ;(HIST[c.id] ||= []).unshift({ id: String(Math.random()), kind: 'note', title, body, created_by: 'sergi', created_at: new Date().toISOString() })
}

/** Leads inventados que están en la base pero no en el pipeline (para probar el buscador) */
const BASE_LEADS = [
  { lead_id: 501, nombre: 'Laura Pérez', empresa: 'Despacho Pérez Abogados', email: 'laura@ejemplo.com', telefono: '600 000 001', estado: 'frio' },
  { lead_id: 502, nombre: 'Marc Soler', empresa: 'Gestoría Soler', email: 'marc@ejemplo.com', telefono: null, estado: 'caliente' },
  { lead_id: 503, nombre: 'Núria Vidal', empresa: 'Clínica Vidal', email: null, telefono: '600 000 003', estado: 'frio' },
]

async function handle(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method || 'GET').toUpperCase()
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  const p = url.pathname
  if (p === '/api/auth/me') return json({ user: { id: 1, email: 'demo@local', name: 'Sergi (demo)', role: 'admin' } })
  if (p === '/api/ventas/board') return json(board())
  if (p === '/api/ventas/panel') {
    if (method === 'PUT') {
      PANEL.objetivos = PANEL.objetivos.map((o) => (o.clave === body.clave ? { ...o, objetivo: body.valor } : o))
      return json({ ok: true })
    }
    return json({ ...PANEL, desde: url.searchParams.get('since') || '', hasta: url.searchParams.get('until') || '' })
  }
  if (p === '/api/ventas/migracion') {
    if (method === 'POST') return json({ copiadas: (body.items || []).length })
    return json({
      items: [
        { card_id: '10000000-0000-4000-8000-000000000001', nombre: 'Cliente anterior A', empresa: 'Despacho A', etapa_antigua: 'REUNIÓN', etapa_nueva: 'r1_hecha', etapa_nueva_label: 'R1 hecha', importe: 3350, dias_sin_mover: 20, ya_cliente: false, sugerida: true, ya_copiada: false },
        { card_id: '10000000-0000-4000-8000-000000000002', nombre: 'Cliente anterior B', empresa: 'Gestoría B', etapa_antigua: 'PROPUESTA ENVIADA', etapa_nueva: 'propuesta', etapa_nueva_label: 'Propuesta presentada', importe: 790, dias_sin_mover: 45, ya_cliente: false, sugerida: true, ya_copiada: false },
        { card_id: '10000000-0000-4000-8000-000000000003', nombre: 'Cliente anterior C', empresa: 'Empresa C', etapa_antigua: 'EN DESARROLLO', etapa_nueva: 'ganado', etapa_nueva_label: 'Ganado', importe: 5220, dias_sin_mover: 120, ya_cliente: true, sugerida: false, ya_copiada: false },
      ],
    })
  }
  if (p === '/api/ventas/buscar') {
    const q = (url.searchParams.get('q') || '').toLowerCase()
    // Como en el servidor: una persona sale una vez; si tiene una tarjeta abierta se abre esa, y si solo tiene
    // tarjetas cerradas en Ganado es cliente (entra como «cliente que repite»)
    const porNombre = new Map<string, VentasCard[]>()
    for (const c of CARDS) porNombre.set(c.nombre, [...(porNombre.get(c.nombre) ?? []), c])
    const enPipeline = Array.from(porNombre.values()).map((cs) => {
      const abierta = cs.find((c) => c.stage !== 'ganado' && c.stage !== 'perdido')
      const c = abierta ?? cs[0]
      return { lead_id: 9000 + CARDS.indexOf(c), nombre: c.nombre, empresa: c.empresa, email: c.email, telefono: c.telefono, estado: 'reunion', etapa: abierta ? abierta.stage_name : null, card_id: abierta ? abierta.id : null, cliente: cs.some((x) => x.stage === 'ganado') }
    })
    const fuera = BASE_LEADS.filter((l) => !CARDS.some((c) => c.nombre === l.nombre)).map((l) => ({ ...l, etapa: null, card_id: null, cliente: false }))
    return json({ leads: [...fuera, ...enPipeline].filter((l) => [l.nombre, l.empresa, l.email, l.telefono].some((x) => (x || '').toLowerCase().includes(q))).slice(0, 30) })
  }
  if (p === '/api/ventas/cards' && method === 'POST' && body.lead_id) {
    const deCard = CARDS[body.lead_id - 9000]
    const l = BASE_LEADS.find((x) => x.lead_id === body.lead_id) ?? (deCard ? { nombre: deCard.nombre, empresa: deCard.empresa, email: deCard.email, telefono: deCard.telefono } : null)
    if (!l) return json({ error: 'Ese lead ya no existe' }, 409)
    const c = recalcular(
      card({
        nombre: l.nombre,
        empresa: l.empresa,
        stage: (body.etapa || 'nuevo') as VentasStageKey,
        canal: 'otros',
        email: l.email,
        telefono: l.telefono,
        amount: body.amount || 0,
        repite: !!body.repite,
        responsable: body.responsable || 'Sergi',
        proximo_paso: body.proximo_paso || null,
        proximo_fecha: body.proximo_fecha ? new Date(body.proximo_fecha).toISOString() : null,
        dias_en_etapa: 0,
        dias_sin_tocar: 0,
        created_at: new Date().toISOString(),
      })
    )
    CARDS = [...CARDS, c]
    log(c, body.repite ? 'Añadido como cliente que repite' : 'Añadido al pipeline desde la base de leads')
    return json({ card: c, ya_existia: false })
  }
  if (p === '/api/ventas/cards' && method === 'POST') {
    if (!body.nombre) return json({ error: 'Pon el nombre' }, 400)
    const map: Record<string, VentasCard['canal']> = { ai_search: 'ia', email: 'email', web: 'google', instagram: 'redes', linkedin: 'redes', tiktok: 'redes', referral: 'red', event: 'red', whatsapp: 'red' }
    const c = recalcular(
      card({
        nombre: body.nombre,
        empresa: body.empresa || null,
        stage: (body.etapa || 'nuevo') as VentasStageKey,
        canal: map[body.canal] || 'otros',
        email: body.email || null,
        telefono: body.telefono || null,
        amount: body.amount || 0,
        responsable: body.responsable || 'Sergi',
        proximo_paso: body.proximo_paso || null,
        proximo_fecha: body.proximo_fecha ? new Date(body.proximo_fecha).toISOString() : null,
        dias_en_etapa: 0,
        dias_sin_tocar: 0,
        created_at: new Date().toISOString(),
      })
    )
    CARDS = [...CARDS, c]
    log(c, 'Lead creado a mano')
    return json({ card: c, ya_existia: false })
  }
  const m = p.match(/^\/api\/ventas\/cards\/([^/]+)$/)
  if (m) {
    const i = CARDS.findIndex((c) => c.id === m[1])
    if (i < 0) return json({ error: 'Tarjeta no encontrada' }, 404)
    let c = CARDS[i]
    if (method === 'PATCH') {
      const map: Record<string, string> = { ai_search: 'ia', email: 'email', web: 'google', instagram: 'redes', linkedin: 'redes', tiktok: 'redes', youtube: 'redes', referral: 'red', event: 'red' }
      c = { ...c, ...Object.fromEntries(Object.entries(body).filter(([k]) => !['canal', 'via'].includes(k))) } as VentasCard
      if (body.canal) c = { ...c, canal_detalle: body.canal, canal: (map[body.canal] as VentasCard['canal']) || 'otros' }
      if ('via' in body) c = { ...c, via: body.via }
      if ('proximo_fecha' in body) c = { ...c, proximo_fecha: body.proximo_fecha ? new Date(body.proximo_fecha).toISOString() : null }
      if (Array.isArray(body.conceptos) && body.conceptos.length) {
        const t = sumaConceptos(body.conceptos)
        c = { ...c, amount: t.setup, mensualidad: t.mensual || null }
      }
      c = { ...c, dias_sin_tocar: 0 }
      log(c, 'Datos editados')
    }
    if (method === 'POST') {
      if (body.action === 'move') {
        const to = body.to as VentasStageKey
        if (to === 'perdido' && !body.motivo) return json({ error: 'Elige el motivo' }, 409)
        log(c, `Ventas: ${c.stage_name} → ${STAGE_BY_KEY.get(to)!.name}`, body.motivo ? `Motivo: ${body.motivo}${body.nota ? ` · ${body.nota}` : ''}` : null)
        c = { ...c, stage: to, dias_en_etapa: 0, dias_sin_tocar: 0, motivo: to === 'perdido' ? body.motivo : null, motivo_nota: to === 'perdido' ? body.nota ?? null : null }
      }
      if (body.action === 'contacto') {
        const medio = MEDIOS_CONTACTO.find((x) => x.id === body.medio)?.label || body.medio
        log(c, `Contacto por ${medio} · Sergi`, body.nota || null)
        c = { ...c, ultimo_contacto: { at: new Date().toISOString(), by: 'sergi@buffalo', medio: body.medio }, dias_ultimo_contacto: 0, dias_sin_tocar: 0 }
        if (body.proximo_paso !== undefined || body.proximo_fecha !== undefined) {
          c = { ...c, proximo_paso: body.proximo_paso || null, proximo_fecha: body.proximo_fecha ? new Date(body.proximo_fecha).toISOString() : null }
        }
        if (c.stage === 'nuevo') c = { ...c, stage: 'contactado', dias_en_etapa: 0 }
      }
      if (body.action === 'prueba') c = { ...c, es_prueba: !!body.value }
      if (body.action === 'quitar') {
        CARDS.splice(i, 1)
        return json({ ok: true })
      }
    }
    c = recalcular(c)
    CARDS[i] = c
    if (method === 'GET') return json({ card: c, historial: HIST[c.id] || [{ id: 'x', kind: 'note', title: 'Lead creado (demo)', body: null, created_by: 'sistema', created_at: c.created_at }] })
    return json({ card: c })
  }
  return json({ error: 'En la demo esta pantalla no tiene datos' }, 503)
}

let installed = false
/** Sustituye fetch en el navegador solo para las rutas del CRM */
export function instalarDemo(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  const real = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw, window.location.origin)
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) return handle(url, init)
    return real(input, init)
  }
}
