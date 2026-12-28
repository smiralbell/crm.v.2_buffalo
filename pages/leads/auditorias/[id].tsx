import type { GetServerSideProps } from 'next'
import Layout from '@/components/Layout'
import Sala from '@/components/auditorias/Sala'
import { requireAuth } from '@/lib/auth'
import { leerReunion } from '@/lib/auditoria/store'
import type { Reunion } from '@/lib/auditoria/types'

export const getServerSideProps: GetServerSideProps<{ reunion: Reunion }> = async (context) => {
  try {
    const user = await requireAuth(context)
    if (user.role !== 'admin' && user.role !== 'project_manager') return { redirect: { destination: '/', permanent: false } }
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
  const reunion = await leerReunion(String(context.params?.id || ''))
  return reunion ? { props: { reunion } } : { notFound: true }
}

export default function AuditoriaPage({ reunion }: { reunion: Reunion }) {
  return (
    <Layout>
      <Sala key={reunion.id} inicial={reunion} />
    </Layout>
  )
}
