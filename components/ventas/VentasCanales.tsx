import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { cn } from '@/lib/utils'
import { periodOfRange, type DateRange } from '@/lib/marketing/date-range'
import { VENTAS_CANALES, type VentasCanal } from '@/lib/ventas/config'
import type { VentasPanel } from '@/lib/ventas/types'
import { eur } from '@/components/ventas/shared'
import EmailOutreach from '@/components/marketing/EmailOutreach'
import MarketingChannelSection from '@/components/marketing/MarketingChannelSection'
import RelationsDashboard from '@/components/marketing/RelationsDashboard'
import SocialMedia from '@/components/marketing/SocialMedia'

const WebMarketingTab = dynamic(() => import('@/components/WebMarketingTab'), { ssr: false })

/**
 * Canales: una ficha por canal activo. Arriba, las mismas 4 cifras de ventas para todos;
 * debajo, la pantalla de detalle que ya existía para ese canal (sin cambios).
 */
const DETALLE_DEMO: Record<string, string> = {
  email: 'Email outreach de siempre: campañas, Cavviar y Warmbly, respuestas, nichos y salud de los envíos.',
  google: 'La pantalla Web de siempre: visitas desde Google (Search Console), páginas y leads de la web.',
  ia: 'Lista de leads que dicen que les recomendó una IA, con la etiqueta para corregir el canal.',
  redes: 'La pantalla de redes de siempre: Instagram, TikTok, YouTube y LinkedIn, piezas y seguidores.',
  red: 'Referidos y partners: quién recomienda y cuántos clientes trae.',
  paid: 'Meta Ads y Google Ads (oculto hasta que vuelva a haber anuncios).',
}

export default function VentasCanales({ range, reloadToken = 0, demo = false }: { range: DateRange; reloadToken?: number; demo?: boolean }) {
  const [canal, setCanal] = useState<VentasCanal>('email')
  const [panel, setPanel] = useState<VentasPanel | null>(null)
  const [nicho, setNicho] = useState<string | null>(null)
  const [, setNichos] = useState<string[]>([])
  const period = periodOfRange(range)

  useEffect(() => {
    let alive = true
    fetch(`/api/ventas/panel?since=${range.since}&until=${range.until}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setPanel(d))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [range.since, range.until, reloadToken])

  const fila = panel?.canales.find((c) => c.canal === canal)
  const visibles = VENTAS_CANALES.filter((c) => c.activo && c.id !== 'otros')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {visibles.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCanal(c.id)}
            className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium', canal === c.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { l: 'Leads', v: fila ? String(fila.leads) : '—' },
          { l: 'R1 hechas', v: fila ? String(fila.r1) : '—' },
          { l: 'Ganados', v: fila ? String(fila.ganados) : '—' },
          {
            l: '€ / cliente (90 días)',
            v: !fila || fila.coste_trimestre == null ? '—' : fila.coste_trimestre === 0 ? 'Sin coste' : fila.clientes_trimestre ? eur(fila.coste_trimestre / fila.clientes_trimestre) : 'Sin clientes aún',
          },
        ].map((x) => (
          <div key={x.l} className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="text-xs text-gray-500">{x.l}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{x.v}</div>
          </div>
        ))}
      </div>

      {demo && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-500">
          <b className="text-gray-700">Aquí debajo va la pantalla de detalle que ya existe.</b> {DETALLE_DEMO[canal]} En la demo no se enseña porque no hay base de datos.
        </div>
      )}
      {!demo && canal === 'email' && (
        <div className="space-y-8">
          <EmailOutreach period={period} range={range} nicho={nicho} onNichos={setNichos} goalToken={0} reloadToken={reloadToken} />
          <MarketingChannelSection key={`email-${reloadToken}`} period={period} range={range} title="Leads del canal" description="Quién ha llegado por email en estas fechas. Pulsa la etiqueta para corregir el canal." channels={['email']} />
          {nicho && (
            <button onClick={() => setNicho(null)} className="text-xs text-gray-500 underline">
              Quitar filtro de nicho
            </button>
          )}
        </div>
      )}
      {!demo && canal === 'google' && <WebMarketingTab range={range} site="all" reloadToken={reloadToken} />}
      {!demo && canal === 'ia' && (
        <MarketingChannelSection
          key={`ia-${reloadToken}`}
          period={period}
          range={range}
          title="Leads que nos encontraron por una IA"
          description="Personas que dicen que ChatGPT, Gemini u otra IA les recomendó Buffalo. Pulsa la etiqueta para corregir el canal."
          channels={['ai_search']}
        />
      )}
      {!demo && canal === 'redes' && <SocialMedia range={range} network={null} reloadToken={reloadToken} />}
      {!demo && canal === 'red' && <RelationsDashboard range={range} reloadToken={reloadToken} />}
      {!demo && canal === 'paid' && (
        <MarketingChannelSection key={`paid-${reloadToken}`} period={period} range={range} title="Leads de anuncios" description="Leads de Meta Ads y Google Ads." channels={['meta_ads', 'google_ads']} />
      )}
    </div>
  )
}
