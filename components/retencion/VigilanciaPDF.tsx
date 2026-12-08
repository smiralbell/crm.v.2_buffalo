import React from 'react'
import { Document, Font, Image, Page, StyleSheet, Text as PdfText, View } from '@react-pdf/renderer'
import { casosDe, porQue, PREGUNTAS, preguntas } from '@/lib/retencion/vigilancia/experiencia'
import { ESTADO_LABEL, type ConvReview, type Hallazgo, type Pregunta, type TicketAbierto, type VigRun, type VigWeekly } from '@/lib/retencion/vigilancia/types'

/**
 * Los informes de la vigilancia con el diseño del kit de documentos Buffalo: portada, secciones
 * numeradas, tarjetas, fichas por caso y tabla con cabecera oscura. Solo blanco, negro y verde.
 * Es un documento interno: lleva nombres, teléfonos y DNI.
 * Las fuentes del kit son variables y el generador no las admite: se usa Helvetica.
 */

// Sin cortar palabras por la mitad («devol-vió»)
Font.registerHyphenationCallback((word) => [word])

const C = {
  text: '#1f2725',
  muted: '#5f6b67',
  heading: '#0b0f0e',
  accent: '#11927c',
  accentDark: '#0c7766',
  surface: '#ecf5f2',
  mint: '#cdeee3',
  border: '#e0e8e5',
  rowAlt: '#f7faf9',
}
const BOLD = 'Helvetica-Bold'
const X = 56

const s = StyleSheet.create({
  page: { paddingTop: 74, paddingBottom: 62, paddingHorizontal: X, fontFamily: 'Helvetica', fontSize: 10, color: C.text },
  header: { position: 'absolute', top: 26, left: X, right: X, height: 26, lineHeight: 1.2, borderBottomWidth: 1, borderBottomColor: C.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  headerLogo: { height: 14 },
  headerText: { fontSize: 8, color: C.muted },
  footer: { position: 'absolute', bottom: 22, left: X, right: X, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 7, flexDirection: 'row', justifyContent: 'space-between' },
  footerText: { fontSize: 7.5, color: C.muted },

  cover: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  coverLogo: { height: 62, width: 62, objectFit: 'contain', marginBottom: 24 },
  eyebrow: { fontSize: 9, fontFamily: BOLD, color: C.accent, letterSpacing: 1.6, textTransform: 'uppercase', marginBottom: 14 },
  h1: { fontSize: 25, fontFamily: BOLD, color: C.heading, textAlign: 'center', lineHeight: 1.22, maxWidth: 420 },
  rule: { width: 44, height: 3, borderRadius: 2, backgroundColor: C.accent, marginTop: 18, marginBottom: 18 },
  subtitle: { fontSize: 11, color: C.muted, textAlign: 'center', maxWidth: 380, marginBottom: 30 },
  meta: { flexDirection: 'row', width: '100%', borderTopWidth: 1, borderTopColor: C.border, paddingTop: 16 },
  metaCol: { flex: 1, paddingHorizontal: 6, alignItems: 'center' },
  metaLabel: { fontSize: 7.5, fontFamily: BOLD, color: C.muted, textTransform: 'uppercase', letterSpacing: 0.9, marginBottom: 4 },
  metaValue: { fontSize: 10, fontFamily: BOLD, color: C.heading, textAlign: 'center' },

  h2: { flexDirection: 'row', alignItems: 'center', marginTop: 22, marginBottom: 12 },
  num: { backgroundColor: C.accent, color: '#ffffff', fontSize: 8, lineHeight: 1.1, fontFamily: BOLD, borderRadius: 3, paddingTop: 3.5, paddingBottom: 2.5, paddingHorizontal: 6, marginRight: 9 },
  h2Text: { fontSize: 14, fontFamily: BOLD, color: C.heading, lineHeight: 1.2 },
  h3: { fontSize: 10, fontFamily: BOLD, color: C.accent, marginTop: 8, marginBottom: 6 },
  p: { marginBottom: 8 },
  small: { fontSize: 8, color: C.muted, marginTop: 4 },

  grid: { flexDirection: 'row', marginHorizontal: -4, marginBottom: 8 },
  cardWrap: { flex: 1, paddingHorizontal: 4 },
  card: { borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10 },
  cardTint: { borderWidth: 1, borderColor: C.surface, backgroundColor: C.surface, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10 },
  cardDark: { borderWidth: 1, borderColor: C.heading, backgroundColor: C.heading, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 10 },
  cardN: { fontSize: 19, fontFamily: BOLD, color: C.heading, lineHeight: 1.2 },
  cardT: { fontSize: 8, color: C.muted, lineHeight: 1.3 },

  highlight: { backgroundColor: C.accent, borderRadius: 6, paddingVertical: 12, paddingHorizontal: 16, marginBottom: 12 },
  highlightLabel: { fontSize: 7.5, fontFamily: BOLD, color: '#ffffff', opacity: 0.75, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 },
  highlightText: { fontSize: 11.5, fontFamily: BOLD, color: '#ffffff', lineHeight: 1.45 },
  callout: { backgroundColor: C.surface, borderLeftWidth: 3, borderLeftColor: C.accent, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 11, marginTop: 6 },
  calloutLabel: { fontSize: 7.5, fontFamily: BOLD, color: C.accent, textTransform: 'uppercase', letterSpacing: 0.9, marginBottom: 2 },

  caso: { borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 12, marginBottom: 10 },
  casoHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  casoName: { fontSize: 11.5, fontFamily: BOLD, color: C.heading, flex: 1, paddingRight: 8 },
  casoData: { fontSize: 8.5, color: C.muted, marginBottom: 6 },
  tagInc: { fontSize: 7, lineHeight: 1.1, fontFamily: BOLD, color: '#ffffff', backgroundColor: C.heading, borderRadius: 3, paddingTop: 3, paddingBottom: 2, paddingHorizontal: 6, textTransform: 'uppercase', letterSpacing: 0.8 },
  tagDud: { fontSize: 7, lineHeight: 1.1, fontFamily: BOLD, color: C.accentDark, backgroundColor: C.mint, borderRadius: 3, paddingTop: 3, paddingBottom: 2, paddingHorizontal: 6, textTransform: 'uppercase', letterSpacing: 0.8 },
  hallazgo: { borderTopWidth: 1, borderTopColor: C.border, paddingTop: 7, marginTop: 7 },
  hallazgoTitle: { fontSize: 8.5, fontFamily: BOLD, color: C.heading },
  regla: { fontSize: 8.5, color: C.muted, marginBottom: 3 },
  cita: { fontSize: 8.5, fontFamily: 'Helvetica-Oblique', color: C.accentDark, marginTop: 2 },

  item: { flexDirection: 'row', marginBottom: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 3, backgroundColor: C.accent, marginTop: 5, marginRight: 8 },
  step: { width: 17, height: 17, borderRadius: 9, borderWidth: 1.2, borderColor: C.accent, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  stepN: { fontSize: 8, fontFamily: BOLD, color: C.accent, lineHeight: 1 },
  flex: { flex: 1 },

  table: { borderWidth: 1, borderColor: C.border, borderRadius: 4 },
  tr: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.border },
  trAlt: { backgroundColor: C.rowAlt },
  th: { backgroundColor: C.heading, color: '#ffffff', lineHeight: 1.1, fontSize: 7, fontFamily: BOLD, textTransform: 'uppercase', letterSpacing: 0.7, paddingVertical: 6, paddingHorizontal: 6 },
  td: { fontSize: 8, paddingVertical: 5, paddingHorizontal: 6, lineHeight: 1.35 },
})

/** Helvetica solo escribe latín occidental: lo demás (flechas, emojis) saldría como basura. */
export function clean(v: unknown): string {
  return String(v ?? '')
    .replace(/\s*(→|⇒|->)\s*/g, ': ')
    .replace(/[✓✔]/g, 'sí')
    .replace(/−/g, '-')
    .replace(/[^\n\x20-\x7E -ÿ–—‘’“”•…€]/g, '')
}

const TZ = 'Europe/Madrid'
const hora = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '')
const fechaHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
export const diaLargo = (dayIso: string) => new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** «Sistema de atención para PREICO Jurídicos» se queda en «PREICO Jurídicos» (el nombre entero va en la portada). */
export function nombreCorto(name: string): string {
  const para = name.split(/\s+para\s+/i)
  const t = para.length > 1 && name.length > 34 ? para[para.length - 1] : name
  return t.length > 44 ? `${t.slice(0, 42).trim()}…` : t
}

type Brand = { logoHeader?: string; logoCover?: string }

/**
 * El interlineado se pone en cada texto y no en la página: si lo hereda, el número de página del pie
 * (un texto con `render`) hace que el pie entero deje de dibujarse.
 */
type TextStyle = ReturnType<typeof StyleSheet.create>[string]

function Text({ style, children }: { style?: TextStyle | TextStyle[]; children?: React.ReactNode }) {
  const own = Array.isArray(style) ? style : style ? [style] : []
  return <PdfText style={[{ fontSize: 10, lineHeight: 1.5 }, ...own]}>{children}</PdfText>
}

function Frame({ children, header, logoHeader }: { children: React.ReactNode; header: string; logoHeader?: string }) {
  return (
    <Page size="A4" style={s.page}>
      <View style={s.header} fixed>
        {logoHeader ? <Image src={logoHeader} style={s.headerLogo} /> : <Text style={s.headerText}>Buffalo AI</Text>}
        <Text style={s.headerText}>{header}</Text>
      </View>
      {children}
      <View style={s.footer} fixed>
        <PdfText style={s.footerText}>Documento confidencial · uso interno de Buffalo</PdfText>
        <PdfText style={s.footerText} render={({ pageNumber, totalPages }) => `buffaloia.com · ${pageNumber} / ${totalPages}`} />
      </View>
    </Page>
  )
}

function Cover({ eyebrow, title, subtitle, meta, logo, children }: { eyebrow: string; title: string; subtitle: string; meta: [string, string][]; logo?: string; children?: React.ReactNode }) {
  return (
    <View style={s.cover}>
      {logo ? <Image src={logo} style={s.coverLogo} /> : null}
      <Text style={s.eyebrow}>{eyebrow}</Text>
      <Text style={s.h1}>{clean(title)}</Text>
      <View style={s.rule} />
      <Text style={s.subtitle}>{clean(subtitle)}</Text>
      {children}
      <View style={s.meta}>
        {meta.map(([k, v]) => (
          <View key={k} style={s.metaCol}>
            <Text style={s.metaLabel}>{k}</Text>
            <Text style={s.metaValue}>{clean(v)}</Text>
          </View>
        ))}
      </View>
    </View>
  )
}

function H2({ n, children, brk }: { n: number; children: string; brk?: boolean }) {
  return (
    <View style={s.h2} wrap={false} minPresenceAhead={90} break={brk}>
      <Text style={s.num}>{String(n).padStart(2, '0')}</Text>
      <Text style={s.h2Text}>{clean(children)}</Text>
    </View>
  )
}

function Cards({ items }: { items: { n: string | number; t: string; tone?: 'tint' | 'dark' }[] }) {
  return (
    <View style={s.grid} wrap={false}>
      {items.map((c) => (
        <View key={c.t} style={s.cardWrap}>
          <View style={c.tone === 'dark' ? s.cardDark : c.tone === 'tint' ? s.cardTint : s.card}>
            <Text style={c.tone === 'dark' ? [s.cardN, { color: '#19b394' }] : s.cardN}>{String(c.n)}</Text>
            <Text style={c.tone === 'dark' ? [s.cardT, { color: '#ffffff' }] : s.cardT}>{c.t}</Text>
          </View>
        </View>
      ))}
    </View>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <View>
      {items.map((t, i) => (
        <View key={i} style={s.item} wrap={false}>
          <View style={s.dot} />
          <Text style={s.flex}>{clean(t)}</Text>
        </View>
      ))}
    </View>
  )
}

function Steps({ items }: { items: string[] }) {
  return (
    <View>
      {items.map((t, i) => (
        <View key={i} style={s.item} wrap={false}>
          <View style={s.step}>
            <Text style={s.stepN}>{i + 1}</Text>
          </View>
          <Text style={s.flex}>{clean(t)}</Text>
        </View>
      ))}
    </View>
  )
}

const quien = (c: ConvReview) => c.contacto?.nombre || c.conv_id

function datosDe(c: ConvReview): string {
  const a = c.actividad
  return [
    c.contacto?.nombre ? `Tel. ${c.contacto.telefono || c.conv_id}` : c.contacto?.telefono ? 'Sin nombre en la ficha' : c.fuente,
    c.contacto?.dni ? `DNI ${c.contacto.dni}` : '',
    c.contacto?.email || '',
    hora(c.at) ? `último a las ${hora(c.at)}` : '',
    a?.mensajes ? plural(a.mensajes, 'mensaje', 'mensajes') : '',
    a?.llamadas ? plural(a.llamadas, 'llamada', 'llamadas') : '',
    c.nota ? `nota ${c.nota}/5` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Las revisiones antiguas no guardaban el detalle por norma: se reconstruye con lo que hay. */
function hallazgosDe(c: ConvReview, reglas: Record<string, string>): Hallazgo[] {
  if (c.hallazgos?.length) return c.hallazgos.map((h) => ({ ...h, regla: h.regla || reglas[h.codigo.toLowerCase()] || null }))
  return c.normas.map((codigo, i) => ({ codigo, regla: reglas[codigo.toLowerCase()] || null, resultado: 'incumple', porque: null, cita: i === 0 ? c.evidencia || null : null }))
}

function Caso({ c, reglas }: { c: ConvReview; reglas: Record<string, string> }) {
  const hallazgos = hallazgosDe(c, reglas)
  return (
    <View style={s.caso} wrap={hallazgos.length > 3}>
      <View style={s.casoHead} wrap={false}>
        <Text style={s.casoName}>{clean(quien(c))}</Text>
        <Text style={c.veredicto === 'incumple' ? s.tagInc : s.tagDud}>{c.veredicto === 'incumple' ? 'Incumple' : 'Dudosa'}</Text>
      </View>
      <Text style={s.casoData}>{clean(datosDe(c))}</Text>
      <Text>{clean(c.motivo)}</Text>
      {hallazgos.map((h) => (
        <View key={h.codigo} style={s.hallazgo} wrap={false}>
          <Text style={s.hallazgoTitle}>{`${h.resultado === 'incumple' ? 'Incumple' : 'Duda en'} la norma ${clean(h.codigo)}`}</Text>
          {h.regla ? <Text style={s.regla}>{clean(h.regla)}</Text> : null}
          {h.porque ? <Text>{clean(h.porque)}</Text> : null}
          {h.cita ? <Text style={s.cita}>{`«${clean(h.cita)}»`}</Text> : null}
        </View>
      ))}
      {!hallazgos.length && c.evidencia ? <Text style={s.cita}>{`«${clean(c.evidencia)}»`}</Text> : null}
      {c.verificacion ? <Text style={s.small}>{clean(c.verificacion)}</Text> : null}
      {c.mejora ? (
        <View style={s.callout} wrap={false}>
          <Text style={s.calloutLabel}>Qué cambiar</Text>
          <Text>{clean(c.mejora)}</Text>
        </View>
      ) : null}
    </View>
  )
}

const VEREDICTO: Record<ConvReview['veredicto'], string> = { bien: 'Bien', incumple: 'Incumple', dudosa: 'Dudosa', error: 'Sin revisar' }
const COLS = [
  { t: 'Persona', w: '31%' },
  { t: 'Teléfono', w: '19%' },
  { t: 'DNI', w: '14%' },
  { t: 'Msj / llam.', w: '13%' },
  { t: 'Resultado', w: '15%' },
  { t: 'Nota', w: '8%' },
]

function Tabla({ convs }: { convs: ConvReview[] }) {
  const row = (c: ConvReview) => [
    c.contacto?.nombre || 'Sin nombre',
    c.contacto?.telefono || c.conv_id,
    c.contacto?.dni || '-',
    c.actividad ? `${c.actividad.mensajes} / ${c.actividad.llamadas}` : '-',
    VEREDICTO[c.veredicto],
    c.nota ? `${c.nota}/5` : '-',
  ]
  return (
    <View style={s.table}>
      <View style={{ flexDirection: 'row' }} fixed>
        {COLS.map((c) => (
          <Text key={c.t} style={[s.th, { width: c.w }]}>
            {c.t}
          </Text>
        ))}
      </View>
      {convs.map((c, i) => (
        <View key={`${c.fuente}-${c.conv_id}`} style={i % 2 ? [s.tr, s.trAlt] : s.tr} wrap={false}>
          {row(c).map((v, j) => (
            <Text key={j} style={[s.td, { width: COLS[j].w }, j === 4 && c.veredicto === 'incumple' ? { fontFamily: BOLD } : {}]}>
              {clean(v)}
            </Text>
          ))}
        </View>
      ))}
    </View>
  )
}

/** Máximo de contactos que se nombran bajo cada pregunta */
const CASOS_POR_PREGUNTA = 8

/** Las cinco preguntas contestadas; con `convs`, debajo de cada una quién está detrás y por qué. */
function CincoPreguntasPdf({ items, convs }: { items: Pregunta[]; convs?: ConvReview[] }) {
  return (
    <View>
      {items.map((p) => {
        const casos = convs ? casosDe(p.id, convs) : []
        return (
          <View key={p.id} style={s.caso} wrap={casos.length > 3}>
            <View style={s.casoHead} wrap={false}>
              <Text style={s.casoName}>{clean(p.pregunta)}</Text>
              <Text style={[s.cardN, { fontSize: 14 }]}>{clean(p.valor)}</Text>
            </View>
            {p.detalle.map((d, i) => (
              <Text key={i} style={s.regla}>
                {clean(d)}
              </Text>
            ))}
            {p.antes ? <Text style={s.regla}>{clean(`Semana anterior: ${p.antes}`)}</Text> : null}
            {p.alerta ? (
              <View style={s.callout} wrap={false}>
                <Text style={s.calloutLabel}>Aviso</Text>
                <Text>{clean(p.alerta)}</Text>
              </View>
            ) : null}
            {casos.length ? (
              <View style={s.hallazgo}>
                <Text style={s.hallazgoTitle}>{clean(`${PREGUNTAS[p.id].verCuales} (${casos.length})`)}</Text>
                {casos.slice(0, CASOS_POR_PREGUNTA).map((c) => (
                  <Text key={`${c.fuente}-${c.conv_id}`} style={s.regla}>
                    {clean(`${quien(c)}${c.contacto?.nombre ? ` (${c.contacto.telefono || c.conv_id})` : ''}: ${porQue(p.id, c.experiencia!)}`)}
                  </Text>
                ))}
                {casos.length > CASOS_POR_PREGUNTA ? <Text style={s.regla}>{`Y ${casos.length - CASOS_POR_PREGUNTA} más: están en la pantalla de Vigilancia.`}</Text> : null}
              </View>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

export type DailyData = {
  run: VigRun
  convs: ConvReview[]
  proyecto: string
  /** código de norma (en minúsculas) → texto */
  reglas: Record<string, string>
  /** Tickets sin resolver al generar el informe */
  tickets: TicketAbierto[]
  generado: string
}

export function dailyTitle(run: VigRun): string {
  const m = run.metrics
  if (!m || !run.coverage) return 'La revisión no terminó'
  if (!run.coverage.verificable) return 'No se han podido contar las conversaciones'
  if (!run.coverage.total) return 'Sin actividad en el periodo'
  if (m.incumplen) return `${plural(m.incumplen, 'contacto', 'contactos')} con incumplimientos`
  if (m.dudosas) return `Sin incumplimientos claros, ${plural(m.dudosas, 'caso dudoso', 'casos dudosos')}`
  if (m.sin_leer) return `Sin fallos en lo revisado, quedan ${m.sin_leer} sin revisar`
  return 'Todo correcto: ningún incumplimiento'
}

export function DailyReport({ run, convs, proyecto, reglas, tickets, generado, logoHeader, logoCover }: DailyData & Brand) {
  const c = run.coverage
  const m = run.metrics
  const corto = nombreCorto(proyecto)
  const header = `Informe de vigilancia · ${corto} × Buffalo AI`
  const incumplen = convs.filter((x) => x.veredicto === 'incumple')
  const dudosas = convs.filter((x) => x.veredicto === 'dudosa')
  const errores = convs.filter((x) => x.veredicto === 'error')
  const mejoras = Array.from(new Set([...incumplen, ...dudosas].map((x) => x.mejora).filter((x): x is string => Boolean(x)))).slice(0, 12)
  const periodo = c?.desde && c.hasta ? `Del ${fechaHora(c.desde)} al ${fechaHora(c.hasta)}` : diaLargo(run.day)
  const experiencia = preguntas(m?.experiencia)
  const a = m?.actividad
  let n = 0
  return (
    <Document title={`Vigilancia ${run.day} · ${corto}`} author="Buffalo AI">
      <Frame header={header} logoHeader={logoHeader}>
        <Cover
          eyebrow={`Informe de vigilancia · ${diaLargo(run.day)}`}
          title={dailyTitle(run)}
          subtitle={`${proyecto}. ${periodo}.`}
          logo={logoCover}
          meta={[
            ['Cliente', corto],
            ['Estado', run.estado ? ESTADO_LABEL[run.estado] : 'Sin terminar'],
            ['Normas', String(m?.normas_comprobadas ?? 0)],
            ['Generado', generado],
          ]}
        >
          {c && m ? (
            <View style={{ width: '100%', marginBottom: 22 }}>
              <Cards
                items={[
                  { n: c.total, t: 'contactos con actividad', tone: 'tint' },
                  { n: c.revisadas, t: 'revisados', tone: 'tint' },
                  { n: m.incumplen, t: 'incumplen', tone: 'dark' },
                  { n: m.dudosas, t: 'dudosas', tone: 'tint' },
                ]}
              />
            </View>
          ) : null}
        </Cover>

        <H2 n={++n} brk>
          Resumen del periodo
        </H2>
        <View style={s.highlight}>
          <Text style={s.highlightLabel}>En una frase</Text>
          <Text style={s.highlightText}>{clean(`${(run.razones.length ? run.razones.join('. ') : dailyTitle(run)).replace(/\.$/, '')}.`)}</Text>
        </View>
        {c && m ? (
          <>
            <Text style={s.h3}>Lo que hubo</Text>
            <Cards
              items={[
                { n: c.total, t: 'contactos' },
                { n: a?.conversaciones ?? '-', t: 'conversaciones' },
                { n: a?.mensajes ?? '-', t: 'mensajes' },
                { n: a?.llamadas ?? '-', t: 'llamadas' },
              ]}
            />
            <Text style={s.h3}>Cómo salió la revisión</Text>
            <Cards
              items={[
                { n: m.bien, t: 'bien' },
                { n: m.incumplen, t: 'incumplen' },
                { n: m.dudosas, t: 'dudosas' },
                { n: m.sin_leer, t: 'sin revisar' },
                { n: m.nota_media ?? '-', t: 'nota media (1 a 5)' },
              ]}
            />
            {c.recortado ? <Text style={s.small}>{`Había ${c.encontradas} contactos: se han revisado los ${c.total} más recientes.`}</Text> : null}
            {c.sin_conversacion ? <Text style={s.small}>{`Además salían ${c.sin_conversacion} teléfonos sin ninguna conversación (aviso vacío de WhatsApp): no cuentan.`}</Text> : null}
            {!c.verificable || c.motivo ? <Text style={s.small}>{clean(c.motivo)}</Text> : null}
            <Text style={s.small}>
              {clean(
                `Incidencias abiertas: ${m.incidencias_abiertas}. Tickets sin resolver ahora: ${tickets.length}${
                  tickets.length ? ` (${tickets.slice(0, 5).map((t) => t.titulo).join('; ')})` : ''
                }.`
              )}
            </Text>
          </>
        ) : null}

        <H2 n={++n}>{incumplen.length ? `Incumplimientos: ${plural(incumplen.length, 'contacto', 'contactos')}` : 'Ningún incumplimiento'}</H2>
        {incumplen.length ? (
          incumplen.map((x) => <Caso key={`${x.fuente}-${x.conv_id}`} c={x} reglas={reglas} />)
        ) : (
          <Text style={s.p}>Ninguna conversación revisada rompe una norma con una prueba que lo demuestre.</Text>
        )}

        {dudosas.length ? (
          <>
            <H2 n={++n}>{`Casos dudosos: mirar ${plural(dudosas.length, 'contacto', 'contactos')}`}</H2>
            {dudosas.map((x) => (
              <Caso key={`${x.fuente}-${x.conv_id}`} c={x} reglas={reglas} />
            ))}
          </>
        ) : null}

        {mejoras.length ? (
          <>
            <H2 n={++n}>Qué cambiar para que no se repita</H2>
            <Steps items={mejoras} />
          </>
        ) : null}

        {experiencia ? (
          <>
            <H2 n={++n}>Cómo lo vivieron las personas</H2>
            <CincoPreguntasPdf items={experiencia} convs={convs} />
          </>
        ) : null}

        <H2 n={++n}>Todos los contactos revisados</H2>
        {convs.length ? <Tabla convs={convs} /> : <Text style={s.p}>No hubo actividad en el periodo.</Text>}
        {errores.length ? (
          <Text style={s.small}>{clean(`Sin revisar (${errores.length}). Motivo más repetido: ${errores[0].motivo}`)}</Text>
        ) : null}
        <Text style={s.small}>
          {clean(
            `Cómo se hace: el sistema lista por el MCP del cliente quién tuvo actividad (sin IA), lee a cada uno y comprueba las ${m?.normas_comprobadas ?? 0} normas. Un incumplimiento solo cuenta con una cita literal que exista en la conversación y que confirme una segunda lectura.${run.usage ? ` Modelo: ${run.usage.model}.` : ''}`
          )}
        </Text>
      </Frame>
    </Document>
  )
}

export type WeeklyData = { weekly: VigWeekly; proyecto: string; generado: string }

export function WeeklyReport({ weekly, proyecto, generado, logoHeader, logoCover }: WeeklyData & Brand) {
  const o = weekly.output
  const corto = nombreCorto(proyecto)
  const semana = `Semana del ${diaLargo(weekly.week_start)}`
  const numeros = Object.entries(o?.numeros || {})
  let n = 0
  return (
    <Document title={`Informe semanal ${weekly.week_start} · ${corto}`} author="Buffalo AI">
      <Frame header={`Informe semanal · ${corto} × Buffalo AI`} logoHeader={logoHeader}>
        <Cover
          eyebrow="Informe semanal de vigilancia"
          title={o?.mejoras.length ? `${plural(o.mejoras.length, 'mejora propuesta', 'mejoras propuestas')} para esta semana` : 'Cómo ha ido la semana'}
          subtitle={`${proyecto}. ${semana}.`}
          logo={logoCover}
          meta={[
            ['Cliente', corto],
            ['Estado', o ? ESTADO_LABEL[o.estado] : 'Sin terminar'],
            ['Generado', generado],
          ]}
        />
        <H2 n={++n} brk>
          Resumen de la semana
        </H2>
        <View style={s.highlight}>
          <Text style={s.highlightText}>{clean(o?.resumen || weekly.error || 'El informe no terminó.')}</Text>
        </View>
        {numeros.length ? (
          <View style={s.table}>
            {numeros.map(([k, v], i) => (
              <View key={k} style={[s.tr, i % 2 ? s.trAlt : {}, i ? {} : { borderTopWidth: 0 }]} wrap={false}>
                <Text style={[s.td, { width: '45%', color: C.muted }]}>{k.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())}</Text>
                <Text style={[s.td, { width: '55%', fontFamily: BOLD }]}>{clean(v)}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {o?.preguntas?.length ? (
          <>
            <H2 n={++n}>Cómo lo vivieron las personas</H2>
            <CincoPreguntasPdf items={o.preguntas} />
          </>
        ) : null}
        {o?.mejoras.length ? (
          <>
            <H2 n={++n}>Mejoras, de más a menos impacto</H2>
            {o.mejoras.map((it, i) => (
              <View key={i} style={s.caso} wrap={false}>
                <View style={s.casoHead}>
                  <Text style={s.casoName}>{clean(`${i + 1}. ${it.titulo}`)}</Text>
                  <Text style={it.impacto === 'alta' ? s.tagInc : s.tagDud}>{`Prioridad ${it.impacto}`}</Text>
                </View>
                <Text style={s.casoData}>{clean([`Esfuerzo ${it.esfuerzo}`, it.conversaciones.length ? `conversaciones: ${it.conversaciones.join(', ')}` : ''].filter(Boolean).join(' · '))}</Text>
                <Text>{clean(it.detalle)}</Text>
                {it.norma_propuesta ? (
                  <View style={s.callout}>
                    <Text style={s.calloutLabel}>Norma propuesta</Text>
                    <Text>{clean(it.norma_propuesta)}</Text>
                  </View>
                ) : null}
              </View>
            ))}
          </>
        ) : null}
        {o?.fallos.length ? (
          <>
            <H2 n={++n}>Qué ha fallado</H2>
            <Bullets items={o.fallos} />
          </>
        ) : null}
        {o?.calidad.length ? (
          <>
            <H2 n={++n}>Calidad de las respuestas</H2>
            <Bullets items={o.calidad} />
          </>
        ) : null}
        {o?.bien.length ? (
          <>
            <H2 n={++n}>Lo que funciona</H2>
            <Bullets items={o.bien} />
          </>
        ) : null}
        {o?.proximos_pasos.length ? (
          <>
            <H2 n={++n}>Próximos pasos</H2>
            <Steps items={o.proximos_pasos} />
          </>
        ) : null}
      </Frame>
    </Document>
  )
}
