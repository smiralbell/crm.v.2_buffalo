import type { GetServerSideProps } from 'next'
import Head from 'next/head'
import Layout from '@/components/Layout'
import ConectarIA from '@/components/conectar-ia/ConectarIA'
import { requireAuth } from '@/lib/auth'

export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    const user = await requireAuth(context)
    if (user.role !== 'admin') return { redirect: { destination: '/dashboard', permanent: false } }
    return { props: {} }
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
}

/** Conectar IA: el MCP de todo el CRM para ChatGPT, Claude o Cursor. Solo admin. */
export default function ConectarIAPage() {
  return (
    <Layout>
      <Head>
        <title>Conectar IA · Buffalo CRM</title>
      </Head>
      <ConectarIA />
    </Layout>
  )
}
