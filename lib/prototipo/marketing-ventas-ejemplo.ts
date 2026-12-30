/**
 * DATOS INVENTADOS para el prototipo de «Marketing y ventas» (enero 2027).
 * No salen de la base de datos ni se guardan en ningún sitio: solo sirven para
 * ver cómo quedaría la pantalla. Nombres y empresas son ficticios.
 */

export type Canal = 'email' | 'google' | 'ia' | 'redes' | 'red' | 'paid'

export const CANALES: { id: Canal; label: string; activo: boolean; color: string }[] = [
  { id: 'email', label: 'Email', activo: true, color: '#00a87e' },
  { id: 'google', label: 'Google (SEO y blog)', activo: true, color: '#2563eb' },
  { id: 'ia', label: 'IA (GEO)', activo: true, color: '#7c3aed' },
  { id: 'redes', label: 'Redes sociales', activo: true, color: '#db2777' },
  { id: 'red', label: 'Red y recomendación', activo: true, color: '#d97706' },
  { id: 'paid', label: 'Paid (Meta Ads)', activo: false, color: '#64748b' },
]

export const ETAPAS = [
  { id: 'nuevo', label: 'Nuevo', auto: 'Web y email entran solos', avisoDias: 2 },
  { id: 'contactado', label: 'Contactado', auto: 'Al escribir desde el CRM', avisoDias: 7 },
  { id: 'r1_agendada', label: 'R1 agendada', auto: 'Al aparecer en el calendario', avisoDias: null },
  { id: 'r1_hecha', label: 'R1 hecha', auto: 'Al pasar la hora + grabación', avisoDias: 4 },
  { id: 'r2_agendada', label: 'R2 agendada', auto: 'Al aparecer en el calendario', avisoDias: null },
  { id: 'propuesta', label: 'Propuesta presentada', auto: 'Al hacerse la R2', avisoDias: 5 },
  { id: 'negociacion', label: 'Negociación', auto: 'Lo decides tú', avisoDias: 7 },
  { id: 'ganado', label: 'Ganado', auto: 'Al firmar o cobrar', avisoDias: null },
] as const

export type EtapaId = (typeof ETAPAS)[number]['id'] | 'perdido'

export type Tarjeta = {
  id: number
  nombre: string
  empresa: string
  canal: Canal
  sub?: string
  etapa: EtapaId
  dias: number
  importe: number
  cuando?: string
  motivo?: string
  quien: 'Sergi' | 'Ekaitz'
}

export const TARJETAS: Tarjeta[] = [
  { id: 1, nombre: 'Laura Pons', empresa: 'Pons Advocats', canal: 'google', sub: 'Formulario web', etapa: 'nuevo', dias: 0, importe: 0, quien: 'Ekaitz' },
  { id: 2, nombre: 'Marc Vidal', empresa: 'Vidal Gestoría', canal: 'redes', sub: 'Instagram DM', etapa: 'nuevo', dias: 3, importe: 0, quien: 'Ekaitz' },
  { id: 3, nombre: 'Núria Font', empresa: 'Font & Associats', canal: 'email', sub: 'Warmbly', etapa: 'contactado', dias: 2, importe: 0, quien: 'Ekaitz' },
  { id: 4, nombre: 'Jorge Ruiz', empresa: 'Ruiz Asesores', canal: 'ia', sub: 'Le recomendó ChatGPT', etapa: 'contactado', dias: 8, importe: 0, quien: 'Ekaitz' },
  { id: 5, nombre: 'Elena Soto', empresa: 'Soto Inmobiliaria', canal: 'email', sub: 'Cavviar', etapa: 'r1_agendada', dias: 1, importe: 2200, cuando: 'Jue 14 · 10:00', quien: 'Sergi' },
  { id: 6, nombre: 'Pablo Mena', empresa: 'Mena Fincas', canal: 'email', sub: 'Cavviar', etapa: 'r1_agendada', dias: 2, importe: 2200, cuando: 'Vie 15 · 12:30', quien: 'Sergi' },
  { id: 7, nombre: 'Clara Ibáñez', empresa: 'Ibáñez Abogados', canal: 'red', sub: 'Recomendada por un cliente', etapa: 'r1_hecha', dias: 1, importe: 2600, quien: 'Sergi' },
  { id: 8, nombre: 'Andrés Gil', empresa: 'Gil Consulting', canal: 'google', sub: 'Blog', etapa: 'r1_hecha', dias: 6, importe: 2200, quien: 'Sergi' },
  { id: 9, nombre: 'Sara Molins', empresa: 'Molins Laboral', canal: 'email', sub: 'Cavviar', etapa: 'r2_agendada', dias: 2, importe: 3400, cuando: 'Mar 19 · 16:00', quien: 'Sergi' },
  { id: 10, nombre: 'Tomás Llull', empresa: 'Llull Fiscal', canal: 'red', sub: 'Partner', etapa: 'propuesta', dias: 3, importe: 4200, quien: 'Sergi' },
  { id: 11, nombre: 'Irene Blasco', empresa: 'Blasco Mediación', canal: 'redes', sub: 'LinkedIn', etapa: 'propuesta', dias: 7, importe: 2200, quien: 'Sergi' },
  { id: 12, nombre: 'David Prat', empresa: 'Prat Administradores', canal: 'email', sub: 'Warmbly', etapa: 'negociacion', dias: 4, importe: 5100, quien: 'Sergi' },
  { id: 13, nombre: 'Rosa Ferrer', empresa: 'Ferrer Penal', canal: 'red', sub: 'Te escribió directamente', etapa: 'ganado', dias: 0, importe: 2950, quien: 'Sergi' },
  { id: 14, nombre: 'Óscar Lara', empresa: 'Lara Inmobiliaria', canal: 'email', sub: 'Cavviar', etapa: 'ganado', dias: 0, importe: 2450, quien: 'Sergi' },
  { id: 15, nombre: 'Marta Sanz', empresa: 'Sanz Seguros', canal: 'google', sub: 'Formulario web', etapa: 'perdido', dias: 0, importe: 0, motivo: 'No es el momento · llamar en abril', quien: 'Sergi' },
  { id: 16, nombre: 'Luis Camps', empresa: 'Camps Patrimonial', canal: 'email', sub: 'Warmbly', etapa: 'perdido', dias: 0, importe: 0, motivo: 'Precio', quien: 'Sergi' },
]

/** Mes actual vs anterior */
export const KPIS = {
  mes: 'Enero 2027',
  leads: { valor: 34, antes: 26 },
  r1: { valor: 12, antes: 9 },
  ganados: { valor: 3, antes: 2 },
  euros: { setup: 7600, mrr: 750, antes: 5100 },
}

export type FilaCanal = {
  canal: Canal
  leads: number
  r1: number
  r2: number
  ganados: number
  euros: number
  costeMes: number | null
  clientesTrimestre: number
}

export const POR_CANAL: FilaCanal[] = [
  { canal: 'email', leads: 16, r1: 7, r2: 4, ganados: 1, euros: 2450, costeMes: 1450, clientesTrimestre: 2 },
  { canal: 'google', leads: 7, r1: 2, r2: 1, ganados: 0, euros: 0, costeMes: 120, clientesTrimestre: 1 },
  { canal: 'ia', leads: 3, r1: 1, r2: 0, ganados: 0, euros: 0, costeMes: 0, clientesTrimestre: 0 },
  { canal: 'redes', leads: 5, r1: 1, r2: 1, ganados: 0, euros: 0, costeMes: 0, clientesTrimestre: 0 },
  { canal: 'red', leads: 3, r1: 1, r2: 1, ganados: 2, euros: 5150, costeMes: 0, clientesTrimestre: 3 },
]

export const MOTIVOS = [
  { motivo: 'Dejó de responder', n: 6 },
  { motivo: 'No es el momento', n: 4 },
  { motivo: 'Precio', n: 3 },
  { motivo: 'No encaja con nosotros', n: 2 },
  { motivo: 'Eligió a otro', n: 1 },
  { motivo: 'Lo hará internamente', n: 1 },
]

export const HOY = [
  { tipo: 'aviso', texto: 'Marc Vidal lleva 3 días en Nuevo sin contactar', quien: 'Ekaitz' },
  { tipo: 'aviso', texto: 'Jorge Ruiz: 8 días en Contactado sin respuesta — segundo intento o Perdido', quien: 'Ekaitz' },
  { tipo: 'aviso', texto: 'Andrés Gil: R1 hecha hace 6 días y sin R2 agendada', quien: 'Sergi' },
  { tipo: 'aviso', texto: 'Irene Blasco: propuesta presentada hace 7 días sin respuesta', quien: 'Sergi' },
  { tipo: 'reunion', texto: 'R1 con Elena Soto (Soto Inmobiliaria) · jueves 10:00', quien: 'Sergi' },
  { tipo: 'pregunta', texto: '¿Clara Ibáñez se presentó a la R1? No ha llegado grabación', quien: 'Sergi' },
]

export const EMAIL_HERRAMIENTAS = [
  { herramienta: 'Cavviar', contactados: 1800, positivas: 22, r1: 5, ganados: 1, coste: 1200 },
  { herramienta: 'Warmbly (propio)', contactados: 2400, positivas: 14, r1: 2, ganados: 0, coste: 250 },
]

export const EMAIL_NICHOS = [
  { nicho: 'Administradores de fincas', contactados: 1300, r1: 3 },
  { nicho: 'Despachos de abogados', contactados: 1700, r1: 3 },
  { nicho: 'Inmobiliarias', contactados: 1200, r1: 1 },
]

export const GOOGLE_IA = {
  visitasGoogle: { valor: 1240, antes: 980 },
  menciones: [
    { pregunta: '«Agencia de IA para despachos en Barcelona»', chatgpt: true, gemini: false, perplexity: true },
    { pregunta: '«Automatizar la atención al cliente de un despacho»', chatgpt: true, gemini: true, perplexity: false },
    { pregunta: '«Asistente de voz con IA para empresas»', chatgpt: false, gemini: false, perplexity: false },
  ],
  articulos: [
    { titulo: 'Cómo atender el 100 % de las llamadas de un despacho', visitas: 410, leads: 2 },
    { titulo: 'Ley de Atención a la Clientela: qué cambia en 2027', visitas: 320, leads: 1 },
    { titulo: '5 preguntas antes de contratar un proveedor de IA', visitas: 190, leads: 0 },
  ],
}

export const REDES = [
  { red: 'Instagram', piezas: 12, conversaciones: 6, leads: 3, vistas: 3100 },
  { red: 'LinkedIn', piezas: 8, conversaciones: 4, leads: 2, vistas: 2400 },
  { red: 'TikTok', piezas: 10, conversaciones: 0, leads: 0, vistas: 6900 },
]

export const RECOMIENDAN = [
  { quien: 'Cliente · Ferrer Penal', tipo: 'Cliente', leads: 2, clientes: 1 },
  { quien: 'Partner · Llull Fiscal', tipo: 'Partner', leads: 1, clientes: 0 },
  { quien: 'Contacto personal de Sergi', tipo: 'Red personal', leads: 1, clientes: 1 },
]

export type Pieza = {
  fecha: string
  tipo: 'Post' | 'Carrusel' | 'Vídeo' | 'Blog'
  red: string
  titulo: string
  estado: 'Idea' | 'Guion' | 'Programado' | 'Publicado'
  resultado?: string
}

export const CALENDARIO: Pieza[] = [
  { fecha: 'Lun 5', tipo: 'Vídeo', red: 'Instagram · TikTok', titulo: '«¿Quién responde cuando todos escriben al mismo móvil?»', estado: 'Publicado', resultado: '1 lead' },
  { fecha: 'Mié 7', tipo: 'Blog', red: 'Web', titulo: 'Cómo atender el 100 % de las llamadas de un despacho', estado: 'Publicado', resultado: '410 visitas · 2 leads' },
  { fecha: 'Jue 8', tipo: 'Carrusel', red: 'LinkedIn', titulo: '5 preguntas antes de contratar IA', estado: 'Publicado', resultado: '1 lead' },
  { fecha: 'Lun 12', tipo: 'Post', red: 'LinkedIn', titulo: 'Lo que aprendimos en 2026', estado: 'Programado' },
  { fecha: 'Mié 14', tipo: 'Blog', red: 'Web', titulo: 'Ley de Atención a la Clientela: qué cambia en 2027', estado: 'Programado' },
  { fecha: 'Vie 16', tipo: 'Vídeo', red: 'Instagram · TikTok', titulo: 'Probamos el asistente con el cliente delante', estado: 'Guion' },
  { fecha: 'Mié 21', tipo: 'Blog', red: 'Web', titulo: 'Agentes de IA en WhatsApp: guía para despachos', estado: 'Idea' },
]

export const BLOG = [
  { titulo: 'Cómo atender el 100 % de las llamadas de un despacho', keyword: 'atender llamadas despacho', estado: 'Publicado', visitas: 410, leads: 2 },
  { titulo: 'Ley de Atención a la Clientela: qué cambia en 2027', keyword: 'ley atención clientela', estado: 'Programado', visitas: 0, leads: 0 },
  { titulo: 'Agentes de IA en WhatsApp: guía para despachos', keyword: 'agente ia whatsapp', estado: 'Idea', visitas: 0, leads: 0 },
]

export const OBJETIVOS = [
  { label: 'R1 hechas', objetivo: 16, valor: 12, quien: 'Ekaitz' },
  { label: 'Clientes ganados', objetivo: 4, valor: 3, quien: 'Sergi' },
  { label: 'Piezas publicadas', objetivo: 12, valor: 9, quien: 'Ekaitz' },
  { label: 'Artículos de blog', objetivo: 4, valor: 1, quien: 'Ekaitz' },
]
