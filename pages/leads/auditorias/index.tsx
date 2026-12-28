import type { GetServerSideProps } from 'next'
import Layout from '@/components/Layout'
import ListaAuditorias from '@/components/auditorias/ListaAuditorias'
import { requireAuth } from '@/lib/auth'

export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    await requireAuth(context)
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
  return { props: {} }
}

export default function AuditoriasPage() {
  return (
    <Layout>
      <ListaAuditorias />
    </Layout>
  )
}
