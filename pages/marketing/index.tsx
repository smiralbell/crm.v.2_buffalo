import { useState, useEffect, useMemo } from 'react'
import { GetServerSideProps } from 'next'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/router'
import { requireAuth } from '@/lib/auth'
import Layout from '@/components/Layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { RefreshCw, ChevronDown, ArrowLeft, Target } from 'lucide-react'
import WebMarketingTab from '@/components/WebMarketingTab'
import ColdCallingDashboard from '@/components/coldcall/ColdCallingDashboard'
import ColdCallTeamDashboard from '@/components/coldcall/ColdCallTeamDashboard'
import ColdCallingCampanasTab from '@/components/ColdCallingCampanasTab'
import ColdCallScopeToolbar from '@/components/coldcall/ColdCallScopeToolbar'
import ChannelCostsEditor from '@/components/leads/ChannelCostsEditor'
import MetaAdsDashboard from '@/components/marketing/MetaAdsDashboard'
import DateRangeFilter from '@/components/marketing/DateRangeFilter'
import { PLAN_PRESETS, periodOfRange, presetRange, rangeFromQuery, type DateRange, type RangePreset } from '@/lib/marketing/date-range'
import MarketingOverview from '@/components/marketing/MarketingOverview'
import MarketingPlanCalendar from '@/components/marketing/MarketingPlanCalendar'
import { AddLeadButton } from '@/components/marketing/LeadAttribution'
import SocialMedia from '@/components/marketing/SocialMedia'
import SyncConnect from '@/components/marketing/SyncConnect'
import MarkdownContextButton from '@/components/marketing/MarkdownContextButton'
import TutorialButton from '@/components/marketing/TutorialButton'
import { SOCIAL_TUTORIAL, WEB_TUTORIAL } from '@/components/marketing/socialTutorial'
import { EMAIL_TUTORIAL } from '@/components/marketing/emailTutorial'
import { META_TUTORIAL, type MetaHeader } from '@/components/marketing/MetaAdsDashboard'
import type { WebTabData } from '@/components/WebMarketingTab'
import { DEFAULT_WEB_SITES } from '@/lib/marketing/search-console.types'
import { buildWebContextMarkdown } from '@/lib/marketing/web-context'
import { buildSocialContextMarkdown } from '@/lib/marketing/social-context'
import type { SocialData } from '@/lib/marketing/social.types'
import EmailOutreach from '@/components/marketing/EmailOutreach'
import SalesFunnel from '@/components/marketing/SalesFunnel'
import FollowUps from '@/components/marketing/FollowUps'
import WeeklyReview from '@/components/marketing/WeeklyReview'
import MarketingChannelSection from '@/components/marketing/MarketingChannelSection'
import RelationsDashboard from '@/components/marketing/RelationsDashboard'
import { parseColdCallFilterParam } from '@/lib/coldcall/api-query'
import type { ColdCallFilter } from '@/lib/coldcall/scope'
import { useAuth } from '@/components/AuthContext'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { cn } from '@/lib/utils'

import VentasPanel from '@/components/ventas/VentasPanel'
import VentasPipeline from '@/components/ventas/VentasPipeline'
import VentasCanales from '@/components/ventas/VentasCanales'
import VentasContenido, { type ContenidoVista } from '@/components/ventas/VentasContenido'

const BlogWorkspace = dynamic(() => import('@/components/blog/BlogWorkspace'), {
  ssr: false,
  loading: () => <div className="flex justify-center py-24"><div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" /></div>,
})

// ── Estructura de Marketing ─────────────────────────────────────────────────
// Panel general · Paid · Orgánico · Outbound · Relaciones · Planificación

type SectionId =
  // Marketing y ventas 2027
  | 'v-panel'
  | 'v-pipeline'
  | 'v-canales'
  | 'v-contenido'
  // Pantallas anteriores (siguen disponibles)
  | 'panel'
  | 'embudo'
  | 'seguimiento'
  | 'revision'
  | 'meta'
  | 'google'
  | 'web'
  | 'redes'
  | 'instagram'
  | 'youtube'
  | 'tiktok'
  | 'linkedin'
  | 'blog'
  | 'coldcalling'
  | 'email'
  | 'relaciones'
  | 'plan'

type GroupId = 'panel' | 'paid' | 'organic' | 'outbound' | 'relations' | 'plan'

/** Google Ads se muestra cuando haya campaña activa (NEXT_PUBLIC_GOOGLE_ADS=1). */
const SHOW_GOOGLE_ADS = process.env.NEXT_PUBLIC_GOOGLE_ADS === '1'

const GROUPS: { id: GroupId; label: string; sections: { id: SectionId; label: string }[] }[] = [
  { id: 'panel', label: 'Panel general', sections: [
      { id: 'panel', label: 'Resumen' },
      { id: 'embudo', label: 'Embudo' },
      { id: 'seguimiento', label: 'Leads parados' },
      { id: 'revision', label: 'Revisión del lunes' },
    ],
  },
  {
    id: 'paid',
    label: 'Paid',
    sections: [
      { id: 'meta', label: 'Meta Ads' },
      ...(SHOW_GOOGLE_ADS ? [{ id: 'google' as const, label: 'Google Ads' }] : []),
    ],
  },
  {
    id: 'organic',
    label: 'Orgánico',
    sections: [
      { id: 'redes', label: 'Total' },
      { id: 'web', label: 'Web' },
      { id: 'instagram', label: 'Instagram' },
      { id: 'youtube', label: 'YouTube Shorts' },
      { id: 'tiktok', label: 'TikTok' },
      { id: 'linkedin', label: 'LinkedIn' },
      { id: 'blog', label: 'Blog' },
    ],
  },
  {
    id: 'outbound',
    label: 'Outbound',
    sections: [
      { id: 'email', label: 'Email outreach' },
      { id: 'coldcalling', label: 'Cold calling' },
    ],
  },
  { id: 'relations', label: 'Relaciones', sections: [{ id: 'relaciones', label: 'Referidos y partners' }] },
  { id: 'plan', label: 'Planificación', sections: [{ id: 'plan', label: 'Calendario' }] },
]

/** Las 4 pestañas de Marketing y ventas */
const VENTAS_TABS: { id: SectionId; label: string }[] = [
  { id: 'v-panel', label: 'Panel' },
  { id: 'v-pipeline', label: 'Pipeline' },
  { id: 'v-canales', label: 'Canales' },
  { id: 'v-contenido', label: 'Contenido' },
]
const isVentas = (s: SectionId) => s.startsWith('v-')

const ALL_SECTIONS: SectionId[] = [
  'v-panel', 'v-pipeline', 'v-canales', 'v-contenido',
  'panel', 'embudo', 'seguimiento', 'revision', 'meta', 'google', 'web', 'redes', 'instagram', 'youtube', 'tiktok', 'linkedin', 'blog', 'coldcalling', 'email', 'relaciones', 'plan',
]
/** Secciones de Orgánico que son una red social concreta (página propia de esa red). */
const NETWORK_SECTIONS = ['instagram', 'youtube', 'tiktok', 'linkedin'] as const
type NetworkSection = (typeof NETWORK_SECTIONS)[number]
const isNetworkSection = (s: SectionId): s is NetworkSection => (NETWORK_SECTIONS as readonly string[]).includes(s)

const groupOf = (s: SectionId): GroupId =>
  GROUPS.find((g) => g.sections.some((x) => x.id === s))?.id ?? (s === 'google' ? 'paid' : 'panel')

const COLD_CALLING_SECTIONS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'equipo', label: 'Equipo' },
  { id: 'campanas', label: 'Campañas' },
] as const
type ColdCallingSection = typeof COLD_CALLING_SECTIONS[number]['id']

/**
 * Las pantallas anteriores de Marketing ya no se enseñan: cualquier enlace viejo (?tab=web, ?tab=blog…)
 * lleva a la pestaña nueva donde está ahora eso. El código sigue en el archivo, pero no se llega a él.
 */
function aVentas(t: string | undefined): SectionId {
  if (!t || t === 'global' || t === 'panel' || t === 'embudo' || t === 'seguimiento' || t === 'revision') return 'v-panel'
  if (t === 'blog' || t === 'plan') return 'v-contenido'
  if (t.startsWith('v-') && ALL_SECTIONS.includes(t as SectionId)) return t as SectionId
  return 'v-canales'
}

function resolveSection(queryTab: string | string[] | undefined): SectionId {
  return aVentas(Array.isArray(queryTab) ? queryTab[0] : queryTab)
}

function resolveColdCallingSection(queryCc: string | string[] | undefined): ColdCallingSection {
  const cc = Array.isArray(queryCc) ? queryCc[0] : queryCc
  if (cc === 'campanas') return 'campanas'
  if (cc === 'equipo') return 'equipo'
  return 'dashboard'
}

const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
function periodLabel(p: string) {
  const [y, m] = p.split('-')
  return `${MONTHS[parseInt(m) - 1]} ${y}`
}
function currentPeriod() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
/** Secciones que no dependen de fechas: el blog, cold calling (tiene su propio filtro), seguimiento y revisión semanal */
function sectionUsesRange(s: SectionId): boolean {
  return s !== 'blog' && s !== 'coldcalling' && s !== 'seguimiento' && s !== 'revision' && s !== 'v-pipeline'
}

function rangeQuery(preset: RangePreset, range: DateRange): Record<string, string> {
  return preset === 'custom' ? { rango: 'custom', desde: range.since, hasta: range.until } : { rango: preset }
}

function ComingSoon({ name }: { name: string }) {
  return (
    <div className="flex flex-col items-center justify-center space-y-3 py-24">
      <div className="space-y-1 text-center">
        <h3 className="text-base font-semibold text-gray-700">{name}</h3>
        <p className="max-w-xs text-sm text-gray-400">
          Este canal todavía no tiene datos. Cuando empiece a generar métricas aparecerán aquí automáticamente.
        </p>
      </div>
      <Badge variant="outline" className="rounded-full border-gray-200 text-xs text-gray-400">
        Próximamente
      </Badge>
    </div>
  )
}

export default function MarketingPage() {
  const router = useRouter()
  const { user } = useAuth()
  // Project manager: ve lo invertido, no lo cobrado a clientes
  const showClientPrices = canSeeClientPrices(user?.role)
  const sectionFromUrl = resolveSection(router.query.tab)
  const ccFromUrl = resolveColdCallingSection(router.query.cc)
  const ccFilterFromUrl = parseColdCallFilterParam(router.query.ccUser, user?.id ?? 0)
  const chatSectionOpen = router.query.section === 'chat' || router.query.tab === 'chat'

  const [section, setSection] = useState<SectionId>(sectionFromUrl)
  const [ccSection, setCcSection] = useState<ColdCallingSection>(ccFromUrl)
  const [ccFilter, setCcFilter] = useState<ColdCallFilter>(ccFilterFromUrl)
  const [coldCallLoading, setColdCallLoading] = useState(false)
  const [coldCallReload, setColdCallReload] = useState(0)
  const [period] = useState(currentPeriod())
  // Paid: rango de fechas (7 días, 30 días… o personalizado), guardado en la URL
  // Planificación mira hacia delante: sin fechas en la URL, el mes entero
  const contenidoVista: ContenidoVista = router.query.vista === 'blog' || router.query.tab === 'blog' ? 'blog' : 'plan'
  const planDefault = (sectionFromUrl === 'plan' || (sectionFromUrl === 'v-contenido' && contenidoVista === 'plan')) && !router.query.rango
  const rangeFromUrl = useMemo(
    () =>
      planDefault
        ? { preset: 'mes_entero' as RangePreset, range: presetRange('mes_entero') }
        : rangeFromQuery({ rango: router.query.rango, desde: router.query.desde, hasta: router.query.hasta }),
    [planDefault, router.query.rango, router.query.desde, router.query.hasta]
  )
  const [paidPreset, setPaidPreset] = useState<RangePreset>(rangeFromUrl.preset)
  const [paidRange, setPaidRange] = useState<DateRange>(rangeFromUrl.range)
  useEffect(() => {
    setPaidPreset(rangeFromUrl.preset)
    setPaidRange((cur) => (cur.since === rangeFromUrl.range.since && cur.until === rangeFromUrl.range.until ? cur : rangeFromUrl.range))
  }, [rangeFromUrl])
  // Datos de la pantalla de redes que se está viendo (para sacar el contexto en Markdown)
  const [socialData, setSocialData] = useState<SocialData | null>(null)
  const [metaHeader, setMetaHeader] = useState<MetaHeader | null>(null)
  const [webData, setWebData] = useState<WebTabData | null>(null)
  const [socialSyncing, setSocialSyncing] = useState(false)
  // Email outreach: nicho y objetivo se eligen en la cabecera
  const [emailNicho, setEmailNicho] = useState<string | null>(null)
  const [emailNichos, setEmailNichos] = useState<string[]>([])
  const [emailGoal, setEmailGoal] = useState(0)
  // Web: qué web se mira (toda, buffaloia.com, Academy o Creative), guardado en la URL
  const webSite = typeof router.query.sitio === 'string' ? router.query.sitio : 'all'
  const [metaSync, setMetaSync] = useState(0)
  const [metaSyncing, setMetaSyncing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  // Al añadir un lead o pulsar Actualizar se recarga también la bandeja de canales
  const [addKey, setAddKey] = useState(0)

  useEffect(() => {
    if (sectionFromUrl !== section) setSection(sectionFromUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionFromUrl])
  useEffect(() => {
    if (ccFromUrl !== ccSection) setCcSection(ccFromUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ccFromUrl])
  useEffect(() => {
    setCcFilter(ccFilterFromUrl)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [String(ccFilterFromUrl)])

  const ventas = isVentas(section)
  const group = groupOf(section)
  const groupDef = GROUPS.find((g) => g.id === group)!
  // Panel general es la portada: ahí está la barra de grupos. Cada grupo (Paid, Orgánico…) es su propia página con flecha para volver.
  const isHub = group === 'panel'

  const go = (to: SectionId, cc?: ColdCallingSection) => {
    const s = aVentas(to)
    setSection(s)
    const query: Record<string, string> = { tab: s }
    if (s === 'coldcalling') {
      const c = cc || ccSection
      setCcSection(c)
      query.cc = c
      query.ccUser = ccFilter === 'team' ? 'team' : String(ccFilter)
    }
    // Todas las secciones con fechas comparten el rango; a Planificación solo se lleva si es un rango hacia delante o personalizado
    const forward = PLAN_PRESETS.some((p) => p.id === paidPreset) || paidPreset === 'custom'
    if (sectionUsesRange(s) && (s !== 'plan' || forward)) Object.assign(query, rangeQuery(paidPreset, paidRange))
    router.push({ pathname: '/marketing', query }, undefined, { shallow: true })
  }

  const setPaidDates = (preset: RangePreset, range: DateRange) => {
    setPaidPreset(preset)
    setPaidRange(range)
    router.push(
      {
        pathname: '/marketing',
        query: {
          tab: section,
          ...rangeQuery(preset, range),
          ...(section === 'web' && webSite !== 'all' ? { sitio: webSite } : {}),
          ...(section === 'v-contenido' ? { vista: contenidoVista } : {}),
        },
      },
      undefined,
      { shallow: true }
    )
  }

  const setWebSite = (id: string) => {
    router.push({ pathname: '/marketing', query: { tab: 'web', ...rangeQuery(paidPreset, paidRange), ...(id !== 'all' ? { sitio: id } : {}) } }, undefined, { shallow: true })
  }

  const setColdCallFilter = (filter: ColdCallFilter) => {
    setCcFilter(filter)
    router.push(
      { pathname: '/marketing', query: { tab: 'coldcalling', cc: ccSection, ccUser: filter === 'team' ? 'team' : String(filter) } },
      undefined,
      { shallow: true }
    )
  }

  const refresh = () => {
    if (section === 'coldcalling') {
      setColdCallLoading(true)
      setColdCallReload((n) => n + 1)
      return
    }
    if (section === 'meta') {
      setMetaSync((n) => n + 1)
      return
    }
    if (section === 'email') {
      // Actualizar en Email outreach = traer ya los datos de Warmbly y recargar
      setSocialSyncing(true)
      void fetch('/api/marketing/warmbly', { method: 'POST' }).finally(() => {
        setSocialSyncing(false)
        setReloadKey((n) => n + 1)
        setAddKey((n) => n + 1)
      })
      return
    }
    if (section === 'redes' || isNetworkSection(section)) {
      // Actualizar en redes = traer ya los datos de Instagram (Meta) y de YouTube/TikTok (Zernio) y recargar
      const sources = section === 'redes' ? ['instagram', 'zernio'] : section === 'instagram' ? ['instagram'] : section === 'linkedin' ? [] : ['zernio']
      setSocialSyncing(true)
      void Promise.allSettled(sources.map((s) => fetch(`/api/marketing/${s}`, { method: 'POST' }))).finally(() => {
        setSocialSyncing(false)
        setReloadKey((n) => n + 1)
      })
      return
    }
    setReloadKey((n) => n + 1)
    setAddKey((n) => n + 1)
  }

  const isPaid = group === 'paid'
  const isSocial = section === 'redes' || isNetworkSection(section)
  // Paid y las redes van por rango de fechas (7 días, 30 días… o personalizado); el resto, por mes
  // Todo Marketing va por rango de fechas (7 días, 30 días… o personalizado) salvo lo que no depende de fechas
  const usesRange = sectionUsesRange(section)
  // Costes es mensual: se usa el mes en el que acaba el rango
  const costsPeriod = usesRange ? periodOfRange(paidRange) : period

  // En móvil las secciones van en su propia línea y se deslizan de lado; en pantallas grandes, en la fila de la cabecera
  const sectionPills = (
    <div className="hide-scrollbar -mx-1 flex w-full items-center gap-1.5 overflow-x-auto px-1 py-0.5 md:mx-0 md:w-auto md:min-w-0 md:px-0 md:pr-6 md:[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]">
      {groupDef.sections.length > 1 &&
        groupDef.sections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => go(s.id)}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
              section === s.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            )}
          >
            {s.label}
          </button>
        ))}
      {section === 'coldcalling' && (
        <div className="ml-1 inline-flex rounded-full border border-gray-200 bg-white p-0.5">
          {COLD_CALLING_SECTIONS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => go('coldcalling', c.id)}
              className={cn('rounded-full px-3 py-1 text-xs font-medium', ccSection === c.id ? 'bg-gray-100 text-gray-900' : 'text-gray-500 hover:text-gray-800')}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )

  const controls = (
    <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:shrink-0 md:flex-nowrap md:justify-end">
      {section === 'coldcalling' && ccSection === 'dashboard' && (
        <ChannelCostsEditor period={period} periodLabel={periodLabel(period)} filterChannel="cold_calling" triggerLabel="Costes" dialogTitle="Costes Cold calling" />
      )}
      {section === 'coldcalling' && ccSection !== 'equipo' && (
        <ColdCallScopeToolbar filter={ccFilter} onFilterChange={setColdCallFilter} onRefresh={refresh} loading={coldCallLoading} />
      )}
      {usesRange && <DateRangeFilter preset={paidPreset} range={paidRange} onChange={setPaidDates} planning={section === 'plan'} />}
      {(section === 'meta' || section === 'google' || section === 'email') && (
        <ChannelCostsEditor
          period={costsPeriod}
          periodLabel={periodLabel(costsPeriod)}
          filterChannel={section === 'meta' ? 'meta' : section === 'google' ? 'google' : 'email'}
          triggerLabel="Costes"
          dialogTitle={section === 'meta' ? 'Costes Meta Ads' : section === 'google' ? 'Costes Google Ads' : 'Costes Email outreach'}
        />
      )}
      {section === 'web' && (
        <div className="relative">
          <select
            value={webSite}
            onChange={(e) => setWebSite(e.target.value)}
            aria-label="Web"
            className="h-9 cursor-pointer appearance-none rounded-xl border border-gray-200 bg-white px-3 pr-8 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200"
          >
            {(webData?.gsc.sites ?? DEFAULT_WEB_SITES.map((s) => ({ ...s, available: true }))).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
                {webData?.gsc.connected && !s.available ? ' (sin Search Console)' : ''}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
        </div>
      )}
      {section === 'email' && (
        <>
          {emailNichos.length > 0 && (
            <div className="relative">
              <select
                value={emailNicho ?? ''}
                onChange={(e) => setEmailNicho(e.target.value || null)}
                aria-label="Nicho"
                className="h-9 max-w-[220px] cursor-pointer appearance-none truncate rounded-xl border border-gray-200 bg-white px-3 pr-8 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200"
              >
                <option value="">Todos los nichos</option>
                {emailNichos.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-2.5 h-4 w-4 text-gray-400" />
            </div>
          )}
          <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl" onClick={() => setEmailGoal((n) => n + 1)}>
            <Target className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Objetivo</span>
          </Button>
          <SyncConnect source="warmbly" compact onlyIfProblem onSynced={() => setReloadKey((n) => n + 1)} />
          <TutorialButton title="Cómo funciona Email outreach" intro="Cinco pasos para entender el cold email en el CRM." steps={EMAIL_TUTORIAL} />
        </>
      )}
      {section === 'meta' && metaHeader && (
        <>
          <MarkdownContextButton disabled={!metaHeader.ready} filename={`meta-ads_${paidRange.since}_${paidRange.until}.md`} title="Contexto de Meta Ads en Markdown" build={metaHeader.build} />
          <TutorialButton title="Cómo funciona Meta Ads" intro="Seis pasos para entender esta pantalla." steps={META_TUTORIAL} />
        </>
      )}
      {section === 'web' && (
        <>
          <MarkdownContextButton
            disabled={!webData}
            filename={`web-${webSite}_${paidRange.since}_${paidRange.until}.md`}
            title="Contexto de la web en Markdown"
            build={() => (webData ? buildWebContextMarkdown(webData.gsc, webData.web, webData.gsc.site.label) : '')}
          />
          <TutorialButton title="Cómo funciona Web" intro="Cinco pasos para entender la web en el CRM." steps={WEB_TUTORIAL} />
        </>
      )}
      {/* Las fuentes de redes solo se enseñan si algo falla o está sin conectar; el botón de actualizar ya las sincroniza */}
      {(section === 'redes' || section === 'instagram') && <SyncConnect source="instagram" compact onlyIfProblem onSynced={() => setReloadKey((n) => n + 1)} />}
      {(section === 'redes' || section === 'youtube' || section === 'tiktok') && <SyncConnect source="zernio" compact onlyIfProblem onSynced={() => setReloadKey((n) => n + 1)} />}
      {isSocial && (
        <>
          <MarkdownContextButton
            disabled={!socialData}
            filename={`redes-${section === 'redes' ? 'total' : section}_${paidRange.since}_${paidRange.until}.md`}
            title="Contexto de redes sociales en Markdown"
            build={() => (socialData ? buildSocialContextMarkdown(socialData) : '')}
          />
          <TutorialButton title="Cómo funciona Orgánico" intro="Seis pasos para entender las redes en el CRM." steps={SOCIAL_TUTORIAL} />
        </>
      )}
      {!isPaid && !isSocial && section !== 'web' && section !== 'blog' && section !== 'plan' && section !== 'coldcalling' && (
        <AddLeadButton
          onAdded={() => {
            setReloadKey((n) => n + 1)
            setAddKey((n) => n + 1)
          }}
        />
      )}
      {(section !== 'coldcalling' || ccSection === 'equipo') && section !== 'blog' && (
        <Button
          variant="outline"
          size="sm"
          className="h-9 rounded-xl"
          onClick={refresh}
          disabled={coldCallLoading || metaSyncing || socialSyncing}
          title={
            section === 'meta'
              ? 'Traer de Meta los datos de estas fechas'
              : isSocial
                ? 'Traer ya los datos de las redes'
                : section === 'web'
                  ? 'Volver a pedir los datos a Search Console'
                  : 'Actualizar'
          }
        >
          <RefreshCw className={cn('h-4 w-4', (coldCallLoading || metaSyncing || socialSyncing) && 'animate-spin')} />
        </Button>
      )}
    </div>
  )

  const setContenidoVista = (v: ContenidoVista) => {
    router.push({ pathname: '/marketing', query: { tab: 'v-contenido', vista: v } }, undefined, { shallow: true })
  }

  // ── Marketing y ventas 2027: Panel · Pipeline · Canales · Contenido ──
  if (ventas) {
    const conFechas = section !== 'v-pipeline' && !(section === 'v-contenido' && contenidoVista === 'blog')
    return (
      <Layout>
        <div className="space-y-5">
          <div className="flex flex-col gap-3 border-b border-gray-200 md:flex-row md:items-end md:justify-between">
            <div className="hide-scrollbar flex gap-0 overflow-x-auto">
              {VENTAS_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => go(t.id)}
                  className={cn(
                    'whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                    section === t.id ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 pb-2">
              {conFechas && <DateRangeFilter preset={paidPreset} range={paidRange} onChange={setPaidDates} planning={section === 'v-contenido'} ventas={section !== 'v-contenido'} />}
              {(section === 'v-panel' || section === 'v-pipeline') && (
                <AddLeadButton
                  onAdded={() => {
                    setReloadKey((n) => n + 1)
                    setAddKey((n) => n + 1)
                  }}
                />
              )}
              {!(section === 'v-contenido' && contenidoVista === 'blog') && (
                <Button variant="outline" size="sm" className="h-9 rounded-xl" onClick={() => setReloadKey((n) => n + 1)} title="Actualizar">
                  <RefreshCw className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {section === 'v-panel' &&
            (showClientPrices ? (
              <VentasPanel range={paidRange} reloadToken={reloadKey + addKey} />
            ) : (
              <p className="rounded-xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">El panel incluye lo cobrado a clientes y solo lo ven los administradores.</p>
            ))}
          {section === 'v-pipeline' && <VentasPipeline reloadToken={reloadKey + addKey} />}
          {section === 'v-canales' && <VentasCanales range={paidRange} reloadToken={reloadKey} />}
          {section === 'v-contenido' && <VentasContenido range={paidRange} vista={contenidoVista} onVista={setContenidoVista} reloadToken={reloadKey} />}

        </div>
      </Layout>
    )
  }

  return (
    <Layout>
      <div className="space-y-5">
        <div className="text-right">
          <button type="button" onClick={() => go('v-panel')} className="text-xs text-gray-500 underline hover:text-gray-800">
            ← Volver a Marketing y ventas
          </button>
        </div>
        {/* Nivel 1: grupos (solo en la portada) */}
        {isHub && (
          <div className="hide-scrollbar overflow-x-auto border-b border-gray-200">
            <div className="flex min-w-max gap-0 sm:justify-center">
              {GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => go(g.sections[0].id)}
                  className={cn(
                    'whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4',
                    group === g.id ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Nivel 2: cabecera. En la portada: secciones + controles. En cada grupo: volver + título + controles, y debajo sus secciones */}
        {isHub ? (
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">{sectionPills}</div>
            {controls}
          </div>
        ) : (
          // Todo en una fila: volver, título, secciones (o el resumen de Meta Ads) a la izquierda y los controles a la derecha
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 md:flex-nowrap">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 md:flex-1 md:flex-nowrap">
              <button
                type="button"
                onClick={() => go('panel')}
                aria-label="Volver a Marketing"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 transition-colors hover:bg-gray-50 hover:text-gray-900"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <h2 className="mr-2 shrink-0 whitespace-nowrap text-lg font-semibold text-gray-900">{groupDef.label}</h2>
              {section === 'meta' && metaHeader && (
                <div className="min-w-0 border-l border-gray-200 pl-3 leading-tight">
                  <p className="truncate text-sm font-semibold text-gray-900">{metaHeader.title}</p>
                  <p className="flex items-center gap-1 text-xs text-gray-400">
                    {metaHeader.syncing ? (
                      <>
                        <RefreshCw className="h-3 w-3 animate-spin" /> Trayendo datos de Meta…
                      </>
                    ) : (
                      <>Última sincronización con Meta: {metaHeader.syncedAgo || 'nunca'}</>
                    )}
                  </p>
                </div>
              )}
              {sectionPills}
            </div>
            {controls}
          </div>
        )}

        {/* ── Panel general ── */}
        {section === 'panel' && (
          <div className="space-y-6">
            {showClientPrices ? (
              <MarketingOverview key={`ov-${reloadKey}`} range={paidRange} onOpenPlan={() => go('plan')} />
            ) : (
              <p className="rounded-xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
                El panel general incluye lo cobrado a clientes y solo lo ven los administradores. Tienes acceso a cada canal y a Planificación.
              </p>
            )}
          </div>
        )}

        {section === 'embudo' && <SalesFunnel key={`em-${reloadKey}`} range={paidRange} />}
        {section === 'seguimiento' && <FollowUps key={`se-${reloadKey}`} />}
        {section === 'revision' && <WeeklyReview key={`re-${reloadKey}`} />}

        {/* ── Paid ── */}
        {section === 'meta' && (
          <MetaAdsDashboard range={paidRange} preset={paidPreset} syncToken={metaSync} onSyncingChange={setMetaSyncing} onHeader={setMetaHeader} />
        )}
        {section === 'google' && <ComingSoon name="Google Ads" />}

        {/* ── Orgánico ── */}
        {section === 'web' && <WebMarketingTab range={paidRange} site={webSite} reloadToken={reloadKey} onData={setWebData} />}
        {isSocial && (
          <SocialMedia
            key={`so-${section}`}
            range={paidRange}
            network={section === 'redes' ? null : (section as NetworkSection)}
            reloadToken={reloadKey}
            onData={setSocialData}
          />
        )}
        {section === 'blog' && <BlogWorkspace />}

        {/* ── Outbound ── */}
        {section === 'coldcalling' && ccSection === 'equipo' && (
          <ColdCallTeamDashboard reloadToken={coldCallReload} onLoadingChange={setColdCallLoading} />
        )}
        {section === 'coldcalling' && ccSection === 'dashboard' && (
          <ColdCallingDashboard
            filter={ccFilter}
            onFilterChange={setColdCallFilter}
            reloadToken={coldCallReload}
            hideToolbar
            onLoadingChange={setColdCallLoading}
          />
        )}
        {section === 'coldcalling' && ccSection === 'campanas' && (
          <ColdCallingCampanasTab
            filter={ccFilter}
            onFilterChange={setColdCallFilter}
            reloadToken={coldCallReload}
            hideToolbar
            onLoadingChange={setColdCallLoading}
          />
        )}
        {section === 'email' && (
          <div className="space-y-8">
            <EmailOutreach period={periodOfRange(paidRange)} range={paidRange} nicho={emailNicho} onNichos={setEmailNichos} goalToken={emailGoal} reloadToken={reloadKey} />
            <MarketingChannelSection
              key={`email-${reloadKey}`}
              period={periodOfRange(paidRange)}
              range={paidRange}
              title="Leads del canal"
              description="Quién ha llegado por email en estas fechas. Pulsa la etiqueta para corregir el canal. Los costes (Evaboot, dominios, buzones) se apuntan en «Costes»."
              channels={['email']}
            />
          </div>
        )}

        {/* ── Relaciones ── */}
        {section === 'relaciones' && <RelationsDashboard range={paidRange} reloadToken={reloadKey + addKey} />}

        {/* ── Planificación ── */}
        {section === 'plan' && <MarketingPlanCalendar key={`plan-${reloadKey}`} range={paidRange} />}
      </div>
    </Layout>
  )
}

export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    await requireAuth(context)
    return { props: {} }
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
}
