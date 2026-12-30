import type { GetServerSideProps } from 'next'
import Head from 'next/head'
import MarketingVentasPrototipo from '@/components/prototipo/MarketingVentasPrototipo'

/**
 * Prototipo con datos inventados. Solo existe en local (npm run dev):
 * en producción devuelve 404. No lee ni escribe la base de datos.
 */
export const getServerSideProps: GetServerSideProps = async () => {
  if (process.env.NODE_ENV === 'production') return { notFound: true }
  return { props: {} }
}

export default function PrototipoMarketingVentasPage() {
  return (
    <>
      <Head>
        <title>Prototipo · Marketing y ventas</title>
      </Head>
      <MarketingVentasPrototipo />
    </>
  )
}
