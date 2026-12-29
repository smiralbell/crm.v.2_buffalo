import type { GetServerSideProps } from 'next'
import Layout from '@/components/Layout'
import BibliotecaApis from '@/components/auditorias/apis/BibliotecaApis'
import { requireAuth } from '@/lib/auth'

export const getServerSideProps: GetServerSideProps = async (context) => {
  try {
    const user = await requireAuth(context)
    if (user.role !== 'admin' && user.role !== 'project_manager') return { redirect: { destination: '/', permanent: false } }
  } catch {
    return { redirect: { destination: '/login', permanent: false } }
  }
  return { props: {} }
}

export default function ApisPage() {
  return (
    <Layout>
      <BibliotecaApis />
    </Layout>
  )
}
