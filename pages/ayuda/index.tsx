import { GetServerSideProps } from 'next'
import Head from 'next/head'
import HelpView from '@/components/help/HelpView'
import { requireAuth } from '@/lib/auth'

export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    await requireAuth(context)
    return { props: {} }
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
}

/** Ayuda: mapas del Agente de IA y del CRM (página sin menú lateral). */
export default function AyudaPage() {
  return (
    <>
      <Head>
        <title>Cómo funciona · Buffalo CRM</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <HelpView />
    </>
  )
}
