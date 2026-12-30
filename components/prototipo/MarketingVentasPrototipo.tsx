/**
 * PROTOTIPO de «Marketing y ventas» con datos inventados.
 * No llama a ninguna API ni a la base de datos: todo sale de
 * lib/prototipo/marketing-ventas-ejemplo.ts. Los botones no guardan nada.
 */
import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  HelpCircle,
  Clock,
  FileText,
  Mail,
  MousePointerClick,
  Search,
  Settings2,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react'
import {
  BLOG,
  CALENDARIO,
  CANALES,
  EMAIL_HERRAMIENTAS,
  EMAIL_NICHOS,
  ETAPAS,
  GOOGLE_IA,
  HOY,
  KPIS,
  MOTIVOS,
  OBJETIVOS,
  POR_CANAL,
  RECOMIENDAN,
  REDES,
  TARJETAS,
  type Canal,
  type Tarjeta,
} from '@/lib/prototipo/marketing-ventas-ejemplo'

const VERDE = '#00a87e'
const eur = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €'
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)
const canalInfo = (c: Canal) => CANALES.find((x) => x.id === c)!

type Tab = 'panel' | 'pipeline' | 'canales' | 'contenido' | 'ajustes'
const TABS: { id: Tab; label: string; quien: string }[] = [
  { id: 'panel', label: 'Panel', quien: 'Todos · lunes' },
  { id: 'pipeline', label: 'Pipeline', quien: 'Sergi · Ekaitz' },
  { id: 'canales', label: 'Canales', quien: 'Cada responsable' },
  { id: 'contenido', label: 'Contenido', quien: 'Ekaitz' },
  { id: 'ajustes', label: 'Ajustes', quien: 'Una vez al mes' },
]

export default function MarketingVentasPrototipo() {
  const [tab, setTab] = useState<Tab>('panel')
  return (
    <div className="min-h-screen bg-[hsl(var(--main))] text-foreground">
      <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-8">
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <Sparkles className="h-4 w-4" />
          <span>
            <b>Prototipo con datos inventados.</b> No está conectado a la base de datos y ningún botón
            guarda nada.
          </span>
        </div>

        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.25em]" style={{ color: VERDE }}>
              Buffalo IA
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">Marketing y ventas</h1>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
            {KPIS.mes} · <span className="text-muted-foreground">datos fiables desde el 1 ene 2027</span>
          </div>
        </header>

        <nav className="mt-6 flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex min-w-[140px] flex-1 flex-col items-start rounded-lg px-4 py-2 text-left transition ${
                tab === t.id ? 'bg-foreground text-background' : 'hover:bg-muted'
              }`}
            >
              <span className="text-sm font-semibold">{t.label}</span>
              <span className={`text-[11px] ${tab === t.id ? 'opacity-70' : 'text-muted-foreground'}`}>
                {t.quien}
              </span>
            </button>
          ))}
        </nav>

        <main className="mt-6">
          {tab === 'panel' && <Panel />}
          {tab === 'pipeline' && <Pipeline />}
          {tab === 'canales' && <Canales />}
          {tab === 'contenido' && <Contenido />}
          {tab === 'ajustes' && <Ajustes />}
        </main>
      </div>
    </div>
  )
}

/* ---------- Piezas comunes ---------- */

function Caja({ titulo, sub, children, className = '' }: { titulo?: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-border bg-card p-5 shadow-sm ${className}`}>
      {titulo && <h2 className="text-base font-semibold">{titulo}</h2>}
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
      <div className={titulo || sub ? 'mt-4' : ''}>{children}</div>
    </section>
  )
}

function Cambio({ valor, antes }: { valor: number; antes: number }) {
  if (!antes) return <span className="text-xs text-muted-foreground">sin mes anterior</span>
  const d = Math.round(((valor - antes) / antes) * 100)
  const up = d >= 0
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${up ? 'text-emerald-600' : 'text-red-600'}`}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      {up ? '+' : ''}
      {d} % vs mes anterior
    </span>
  )
}

function Kpi({ label, valor, detalle, ayuda, children }: { label: string; valor: string; detalle?: React.ReactNode; ayuda: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <span title={ayuda}>
          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
        </span>
      </div>
      <div className="mt-2 text-3xl font-bold tracking-tight">{valor}</div>
      <div className="mt-1">{detalle}</div>
      {children}
    </div>
  )
}

function ChipCanal({ c, sub }: { c: Canal; sub?: string }) {
  const info = canalInfo(c)
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: info.color + '18', color: info.color }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: info.color }} />
      {info.label}
      {sub ? <span className="opacity-70">· {sub}</span> : null}
    </span>
  )
}

function Barra({ valor, max, color = VERDE }: { valor: number; max: number; color?: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-muted">
      <div className="h-2 rounded-full" style={{ width: `${max ? Math.min(100, (valor / max) * 100) : 0}%`, background: color }} />
    </div>
  )
}

function Tabla({ cabeza, filas }: { cabeza: string[]; filas: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
            {cabeza.map((h, i) => (
              <th key={h} className={`pb-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-border/60 last:border-0">
              {f.map((c, j) => (
                <td key={j} className={`py-2.5 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/* ---------- 1. Panel ---------- */

function Panel() {
  const tasa = pct(KPIS.ganados.valor, KPIS.r1.valor)
  const tasaAntes = pct(KPIS.ganados.antes, KPIS.r1.antes)
  const tot = POR_CANAL.reduce(
    (a, f) => ({ leads: a.leads + f.leads, r1: a.r1 + f.r1, r2: a.r2 + f.r2, ganados: a.ganados + f.ganados }),
    { leads: 0, r1: 0, r2: 0, ganados: 0 }
  )
  const maxMot = Math.max(...MOTIVOS.map((m) => m.n))
  const totMot = MOTIVOS.reduce((a, m) => a + m.n, 0)

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Leads nuevos" valor={String(KPIS.leads.valor)} detalle={<Cambio {...KPIS.leads} />} ayuda="Personas reales que han entrado este mes. Pruebas y spam no cuentan." />
        <Kpi label="R1 hechas" valor={String(KPIS.r1.valor)} detalle={<Cambio {...KPIS.r1} />} ayuda="Reuniones de diagnóstico celebradas, vengan de Cal.com, de Muse o de una llamada." />
        <Kpi label="Tasa de cierre" valor={`${tasa} %`} detalle={<span className="text-xs text-muted-foreground">ganados ÷ R1 hechas · antes {tasaAntes} %</span>} ayuda="De cada 100 R1, cuántas acaban en cliente." />
        <Kpi label="€ ganados" valor={eur(KPIS.euros.setup)} detalle={<span className="text-xs text-muted-foreground">+ {eur(KPIS.euros.mrr)}/mes de mensualidad nueva</span>} ayuda="Setup de los clientes ganados este mes, y la mensualidad nueva aparte." />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Caja titulo="Por canal" sub="Qué canal trae clientes, no solo leads. Coste por cliente: coste del trimestre ÷ clientes del trimestre." className="xl:col-span-2">
          <Tabla
            cabeza={['Canal', 'Leads', 'R1', 'Ganados', 'Cierre', '€ ganados', '€ / cliente']}
            filas={POR_CANAL.map((f) => [
              <ChipCanal key="c" c={f.canal} />,
              f.leads,
              f.r1,
              f.ganados,
              `${pct(f.ganados, f.r1)} %`,
              f.euros ? eur(f.euros) : '—',
              f.costeMes == null ? '—' : f.costeMes === 0 ? 'Sin coste' : f.clientesTrimestre ? eur((f.costeMes * 3) / f.clientesTrimestre) : 'Sin clientes aún',
            ])}
          />
        </Caja>

        <Caja titulo="Dónde se cae la gente" sub="Embudo del mes, todos los canales">
          {[
            { l: 'Leads', v: tot.leads },
            { l: 'R1 hecha', v: tot.r1 },
            { l: 'R2 hecha', v: tot.r2 },
            { l: 'Ganados', v: tot.ganados },
          ].map((p, i, arr) => (
            <div key={p.l} className="mb-3">
              <div className="mb-1 flex justify-between text-sm">
                <span>{p.l}</span>
                <span className="tabular-nums">
                  <b>{p.v}</b>
                  {i > 0 && <span className="ml-2 text-xs text-muted-foreground">{pct(p.v, arr[i - 1].v)} % del paso anterior</span>}
                </span>
              </div>
              <Barra valor={p.v} max={tot.leads} />
            </div>
          ))}
        </Caja>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Caja titulo="Por qué no cerramos" sub={`${totMot} perdidos en los últimos 90 días`}>
          {MOTIVOS.map((m) => (
            <div key={m.motivo} className="mb-3">
              <div className="mb-1 flex justify-between text-sm">
                <span>{m.motivo}</span>
                <span className="tabular-nums text-muted-foreground">{m.n} · {pct(m.n, totMot)} %</span>
              </div>
              <Barra valor={m.n} max={maxMot} color="#ef4444" />
            </div>
          ))}
        </Caja>

        <Caja titulo="Lo que toca hoy" sub="Sale solo a partir de los avisos de cada etapa" className="xl:col-span-2">
          <ul className="divide-y divide-border">
            {HOY.map((h, i) => (
              <li key={i} className="flex items-start gap-3 py-2.5 text-sm">
                {h.tipo === 'aviso' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
                {h.tipo === 'reunion' && <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: VERDE }} />}
                {h.tipo === 'pregunta' && <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />}
                <span className="flex-1">{h.texto}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{h.quien}</span>
              </li>
            ))}
          </ul>
        </Caja>
      </div>

      <Caja titulo="Objetivos del mes" sub="Se fijan en Ajustes">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {OBJETIVOS.map((o) => (
            <div key={o.label}>
              <div className="mb-1 flex justify-between text-sm">
                <span>{o.label}</span>
                <span className="tabular-nums"><b>{o.valor}</b> / {o.objetivo}</span>
              </div>
              <Barra valor={o.valor} max={o.objetivo} />
              <p className="mt-1 text-[11px] text-muted-foreground">Responsable: {o.quien}</p>
            </div>
          ))}
        </div>
      </Caja>
    </div>
  )
}

/* ---------- 2. Pipeline ---------- */

function TarjetaPipeline({ t, avisoDias }: { t: Tarjeta; avisoDias: number | null }) {
  const parada = avisoDias != null && t.dias > avisoDias
  return (
    <div className={`rounded-xl border bg-card p-3 text-sm shadow-sm ${parada ? 'border-amber-400' : 'border-border'}`}>
      <div className="font-semibold leading-tight">{t.nombre}</div>
      <div className="text-xs text-muted-foreground">{t.empresa}</div>
      <div className="mt-2"><ChipCanal c={t.canal} sub={t.sub} /></div>
      {t.cuando && (
        <div className="mt-2 flex items-center gap-1 text-xs" style={{ color: VERDE }}>
          <CalendarClock className="h-3.5 w-3.5" /> {t.cuando}
        </div>
      )}
      {t.motivo && <div className="mt-2 text-xs text-red-600">Motivo: {t.motivo}</div>}
      <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
        <span className={`inline-flex items-center gap-1 ${parada ? 'font-semibold text-amber-600' : ''}`}>
          {parada ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          {t.dias === 0 ? 'hoy' : `${t.dias} d`}
        </span>
        <span>{t.importe ? eur(t.importe) : '—'}</span>
        <span className="rounded-full bg-muted px-1.5">{t.quien}</span>
      </div>
    </div>
  )
}

function Pipeline() {
  const [verPerdidos, setVerPerdidos] = useState(false)
  const [canal, setCanal] = useState<Canal | 'todos'>('todos')
  const tarjetas = useMemo(() => TARJETAS.filter((t) => canal === 'todos' || t.canal === canal), [canal])
  const abierto = tarjetas.filter((t) => !['ganado', 'perdido'].includes(t.etapa)).reduce((a, t) => a + t.importe, 0)
  const negociacion = tarjetas.filter((t) => t.etapa === 'negociacion').reduce((a, t) => a + t.importe, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select value={canal} onChange={(e) => setCanal(e.target.value as Canal | 'todos')} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <option value="todos">Todos los canales</option>
          {CANALES.filter((c) => c.activo).map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm">En juego: <b>{eur(abierto)}</b></div>
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-sm">Casi cerrado (Negociación): <b>{eur(negociacion)}</b></div>
        <div className="ml-auto flex items-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><Zap className="h-3.5 w-3.5" style={{ color: VERDE }} /> se mueve sola</span>
          <span className="inline-flex items-center gap-1"><MousePointerClick className="h-3.5 w-3.5 text-amber-500" /> un clic tuyo</span>
          <span className="inline-flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5 text-amber-500" /> parada</span>
        </div>
      </div>

      <div className="flex gap-3 overflow-x-auto pb-4">
        {ETAPAS.map((e) => {
          const col = tarjetas.filter((t) => t.etapa === e.id)
          const manual = e.id === 'negociacion'
          const reunion = e.id.startsWith('r1') || e.id.startsWith('r2')
          return (
            <div key={e.id} className={`w-[232px] shrink-0 rounded-2xl border p-2.5 ${e.id === 'ganado' ? 'border-emerald-300 bg-emerald-50/60' : reunion ? 'border-emerald-200/70 bg-emerald-50/30' : 'border-border bg-muted/40'}`}>
              <div className="px-1 pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{e.label}</span>
                  <span className="rounded-full bg-card px-2 text-xs tabular-nums">{col.length}</span>
                </div>
                <div className={`mt-1 inline-flex items-center gap-1 text-[11px] ${manual ? 'text-amber-600' : 'text-emerald-700'}`}>
                  {manual ? <MousePointerClick className="h-3 w-3" /> : <Zap className="h-3 w-3" />} {e.auto}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {e.avisoDias ? `Aviso a los ${e.avisoDias} días` : e.id === 'ganado' ? 'Este mes · pasa a Proyectos' : 'Aviso el día de la reunión'}
                </div>
              </div>
              <div className="space-y-2">
                {col.map((t) => (
                  <TarjetaPipeline key={t.id} t={t} avisoDias={e.avisoDias} />
                ))}
                {!col.length && <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Vacía</div>}
              </div>
            </div>
          )
        })}

        <div className="w-[232px] shrink-0 rounded-2xl border border-red-200 bg-red-50/40 p-2.5">
          <button onClick={() => setVerPerdidos((v) => !v)} className="flex w-full items-center justify-between px-1 pb-2 text-left">
            <span className="text-sm font-semibold text-red-700">Perdido</span>
            <span className="text-xs text-red-700">{verPerdidos ? 'ocultar' : 'ver'}</span>
          </button>
          <p className="px-1 text-[11px] text-muted-foreground">Siempre con motivo. «No es el momento» lleva fecha para volver a llamar.</p>
          {verPerdidos && (
            <div className="mt-2 space-y-2">
              {tarjetas.filter((t) => t.etapa === 'perdido').map((t) => (
                <TarjetaPipeline key={t.id} t={t} avisoDias={null} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------- 3. Canales ---------- */

function MiniKpis({ canal }: { canal: Canal }) {
  const f = POR_CANAL.find((x) => x.canal === canal)
  if (!f) return null
  const items = [
    { l: 'Leads', v: String(f.leads) },
    { l: 'R1 hechas', v: String(f.r1) },
    { l: 'Ganados', v: String(f.ganados) },
    { l: '€ / cliente (trim.)', v: f.costeMes === 0 ? 'Sin coste' : f.costeMes && f.clientesTrimestre ? eur((f.costeMes * 3) / f.clientesTrimestre) : '—' },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((i) => (
        <div key={i.l} className="rounded-xl border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">{i.l}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{i.v}</div>
        </div>
      ))}
    </div>
  )
}

function Canales() {
  const [c, setC] = useState<Canal>('email')
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {CANALES.map((x) => (
          <button
            key={x.id}
            onClick={() => x.activo && setC(x.id)}
            className={`rounded-full border px-3.5 py-1.5 text-sm ${!x.activo ? 'cursor-not-allowed border-dashed text-muted-foreground' : c === x.id ? 'border-transparent text-white' : 'border-border bg-card hover:bg-muted'}`}
            style={c === x.id && x.activo ? { background: x.color } : undefined}
            title={!x.activo ? 'Oculto: se activa en Ajustes cuando entre el media buyer' : undefined}
          >
            {x.label}
            {!x.activo && ' · oculto'}
          </button>
        ))}
      </div>

      <MiniKpis canal={c} />

      {c === 'email' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Caja titulo="Cavviar vs Warmbly" sub="Para decidir a cuál dedicar más">
            <Tabla
              cabeza={['Herramienta', 'Contactados', 'Positivas', 'R1', 'Ganados', '€ / R1']}
              filas={EMAIL_HERRAMIENTAS.map((h) => [
                <span key="h" className="inline-flex items-center gap-2 font-medium"><Mail className="h-4 w-4" style={{ color: VERDE }} />{h.herramienta}</span>,
                h.contactados.toLocaleString('es-ES'),
                h.positivas,
                h.r1,
                h.ganados,
                h.r1 ? eur(h.coste / h.r1) : '—',
              ])}
            />
          </Caja>
          <Caja titulo="Por nicho" sub="R1 por cada 1.000 contactos: qué nicho merece la pena">
            <Tabla
              cabeza={['Nicho', 'Contactados', 'R1', 'R1 / 1.000']}
              filas={EMAIL_NICHOS.map((n) => [n.nicho, n.contactados.toLocaleString('es-ES'), n.r1, (n.r1 / (n.contactados / 1000)).toFixed(1)])}
            />
          </Caja>
        </div>
      )}

      {(c === 'google' || c === 'ia') && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Caja titulo={c === 'google' ? 'Visitas desde Google' : '¿Nos nombran las IA?'} sub={c === 'google' ? 'Search Console' : 'Registro GEO: mismas preguntas cada mes'}>
            {c === 'google' ? (
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="text-3xl font-bold">{GOOGLE_IA.visitasGoogle.valor.toLocaleString('es-ES')}</span>
                  <Cambio {...GOOGLE_IA.visitasGoogle} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Si suben las visitas pero no los leads, el problema está en la página, no en Google.</p>
              </div>
            ) : (
              <Tabla
                cabeza={['Pregunta', 'ChatGPT', 'Gemini', 'Perplexity']}
                filas={GOOGLE_IA.menciones.map((m) => [m.pregunta, m.chatgpt ? '✓' : '—', m.gemini ? '✓' : '—', m.perplexity ? '✓' : '—'])}
              />
            )}
          </Caja>
          <Caja titulo="Artículos que traen leads" sub="Del blog, este mes">
            <Tabla cabeza={['Artículo', 'Visitas', 'Leads']} filas={GOOGLE_IA.articulos.map((a) => [a.titulo, a.visitas, a.leads])} />
          </Caja>
        </div>
      )}

      {c === 'redes' && (
        <Caja titulo="Por red" sub="Importa la conversación y el lead; las vistas van en pequeño">
          <Tabla
            cabeza={['Red', 'Piezas', 'Conversaciones', 'Leads', 'Vistas']}
            filas={REDES.map((r) => [r.red, r.piezas, r.conversaciones, <b key="l">{r.leads}</b>, <span key="v" className="text-xs text-muted-foreground">{r.vistas.toLocaleString('es-ES')}</span>])}
          />
          <p className="mt-3 text-xs text-muted-foreground">Ejemplo de decisión: TikTok da muchas vistas y 0 conversaciones → menos TikTok, más LinkedIn.</p>
        </Caja>
      )}

      {c === 'red' && (
        <Caja titulo="Quién nos recomienda" sub="A quién cuidar y a quién pedir más">
          <Tabla cabeza={['Quién', 'Tipo', 'Leads', 'Clientes']} filas={RECOMIENDAN.map((r) => [r.quien, r.tipo, r.leads, r.clientes])} />
        </Caja>
      )}
    </div>
  )
}

/* ---------- 4. Contenido ---------- */

const ESTADO_COLOR: Record<string, string> = {
  Idea: 'bg-zinc-100 text-zinc-600',
  Guion: 'bg-violet-100 text-violet-700',
  Programado: 'bg-sky-100 text-sky-700',
  Publicado: 'bg-emerald-100 text-emerald-700',
}

function Contenido() {
  return (
    <div className="space-y-6">
      <Caja titulo="Calendario de contenido" sub="El calendario actual se queda como está: aquí solo se suma el blog como un tipo de pieza más">
        <ul className="divide-y divide-border">
          {CALENDARIO.map((p, i) => (
            <li key={i} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span className="w-14 shrink-0 font-semibold tabular-nums">{p.fecha}</span>
              <span className={`inline-flex w-20 shrink-0 items-center justify-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${p.tipo === 'Blog' ? 'bg-blue-100 text-blue-700' : 'bg-muted text-muted-foreground'}`}>
                {p.tipo === 'Blog' && <FileText className="h-3 w-3" />}{p.tipo}
              </span>
              <span className="flex-1">{p.titulo}<span className="ml-2 text-xs text-muted-foreground">{p.red}</span></span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ESTADO_COLOR[p.estado]}`}>{p.estado}</span>
              <span className="w-40 text-right text-xs text-muted-foreground">{p.resultado || ''}</span>
            </li>
          ))}
        </ul>
      </Caja>

      <Caja titulo="Blog" sub="Cada artículo con la búsqueda que quiere ganar y lo que trae. Se escribe en el editor de blog que ya existe">
        <Tabla
          cabeza={['Artículo', 'Búsqueda objetivo', 'Estado', 'Visitas', 'Leads']}
          filas={BLOG.map((b) => [
            b.titulo,
            <span key="k" className="inline-flex items-center gap-1 text-muted-foreground"><Search className="h-3.5 w-3.5" />{b.keyword}</span>,
            <span key="e" className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ESTADO_COLOR[b.estado]}`}>{b.estado}</span>,
            b.visitas || '—',
            b.leads || '—',
          ])}
        />
      </Caja>
    </div>
  )
}

/* ---------- 5. Ajustes ---------- */

function Ajustes() {
  const [activos, setActivos] = useState(() => Object.fromEntries(CANALES.map((c) => [c.id, c.activo])) as Record<Canal, boolean>)
  const costes: Record<Canal, string> = { email: 'Cavviar 1.200 € + Warmbly y dominios 250 €', google: 'Herramientas 120 €', ia: '0 €', redes: '0 €', red: '0 €', paid: 'Anuncios aparte · cuota de agencia aparte' }
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Caja titulo="Canales" sub="Solo los activos salen en el Panel. Apagar no borra nada">
        <ul className="divide-y divide-border">
          {CANALES.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-3 text-sm">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
              <span className="flex-1 font-medium">{c.label}<span className="block text-xs font-normal text-muted-foreground">Coste fijo al mes: {costes[c.id]}</span></span>
              <button
                onClick={() => setActivos((a) => ({ ...a, [c.id]: !a[c.id] }))}
                className={`relative h-6 w-11 rounded-full transition ${activos[c.id] ? 'bg-emerald-500' : 'bg-zinc-300'}`}
                aria-label={`Activar ${c.label}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${activos[c.id] ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </li>
          ))}
        </ul>
      </Caja>
      <div className="space-y-6">
        <Caja titulo="Objetivos de enero" sub="Uno por responsable">
          <ul className="space-y-2 text-sm">
            {OBJETIVOS.map((o) => (
              <li key={o.label} className="flex justify-between"><span>{o.label} <span className="text-xs text-muted-foreground">· {o.quien}</span></span><b>{o.objetivo}</b></li>
            ))}
          </ul>
        </Caja>
        <Caja titulo="Quién ve qué">
          <ul className="space-y-2 text-sm">
            <li className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4" /> <span><b>Sergi:</b> todo</span></li>
            <li className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4" /> <span><b>Ekaitz:</b> Panel, Pipeline, Canales y Contenido</span></li>
            <li className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4" /> <span><b>Media buyer:</b> solo la ficha Paid, sin precios de clientes</span></li>
          </ul>
          <p className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground"><Settings2 className="h-3.5 w-3.5" /> En el prototipo los interruptores no guardan nada.</p>
        </Caja>
      </div>
    </div>
  )
}
