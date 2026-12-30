import { useState } from 'react'
import type { GetServerSideProps } from 'next'
import Head from 'next/head'
import Layout from '@/components/Layout'
import { cn } from '@/lib/utils'
import { presetRange, type DateRange, type RangePreset } from '@/lib/marketing/date-range'
import DateRangeFilter from '@/components/marketing/DateRangeFilter'
import { instalarDemo } from '@/lib/prototipo/ventas-demo'
import VentasPanel from '@/components/ventas/VentasPanel'
import VentasPipeline from '@/components/ventas/VentasPipeline'
import VentasCanales from '@/components/ventas/VentasCanales'
import VentasContenido, { type ContenidoVista } from '@/components/ventas/VentasContenido'

// Demo: las llamadas al CRM se responden en el navegador con datos inventados
if (typeof window !== 'undefined') instalarDemo()

/** Solo en local: en producción no existe (404). */
export const getServerSideProps: GetServerSideProps = async () => {
  if (process.env.NODE_ENV === 'production') return { notFound: true }
  return { props: {} }
}

const TABS = [
  { id: 'panel', label: 'Panel' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'canales', label: 'Canales' },
  { id: 'contenido', label: 'Contenido' },
] as const

export default function VentasDemoPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('panel')
  const [vista, setVista] = useState<ContenidoVista>('plan')
  const [preset, setPreset] = useState<RangePreset>('30d')
  const [range, setRange] = useState<DateRange>(presetRange('30d'))
  return (
    <Layout>
      <Head>
        <title>Demo · Marketing y ventas</title>
      </Head>
      <div className="space-y-5">
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <b>Demo con datos inventados.</b> Son las pantallas de verdad, pero no hay base de datos: puedes mover tarjetas, abrir fichas y apuntar contactos; al recargar vuelve a empezar.
        </p>
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-gray-200">
          <div className="flex">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn('border-b-2 px-4 py-2.5 text-sm font-medium', tab === t.id ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-700')}
            >
              {t.label}
            </button>
          ))}
          </div>
          {(tab === 'panel' || tab === 'canales') && (
            <div className="pb-2">
              <DateRangeFilter preset={preset} range={range} ventas onChange={(p, r) => { setPreset(p); setRange(r) }} />
            </div>
          )}
        </div>
        {tab === 'panel' && <VentasPanel range={range} />}
        {tab === 'pipeline' && <VentasPipeline />}
        {tab === 'canales' && <VentasCanales range={range} demo />}
        {tab === 'contenido' && <VentasContenido range={range} vista={vista} onVista={setVista} demo />}
      </div>
    </Layout>
  )
}
