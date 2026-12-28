import type { AppProps } from 'next/app'
import dynamic from 'next/dynamic'
import Head from 'next/head'
import { useEffect } from 'react'
import { AuthProvider } from '@/components/AuthContext'
import { ThemeProvider } from '@/components/ThemeProvider'
import '@/styles/globals.css'
import '@/styles/day-picker.css'
import '@/styles/calendario.css'
import '@/styles/notebook.css'

// Solo se ve si hay una grabación en marcha y se ha salido de su sala
const AvisoGrabando = dynamic(() => import('@/components/auditorias/grabar/AvisoGrabando'), { ssr: false })

export default function App({ Component, pageProps }: AppProps) {
  // Service worker de la PWA (icono en el móvil + notificaciones push).
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])

  return (
    <ThemeProvider>
      <Head>
        {/* viewport-fit=cover: la app instalada usa toda la pantalla (notch y barra de gestos). */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
          key="viewport"
        />
      </Head>
      <AuthProvider>
        <Component {...pageProps} />
        <AvisoGrabando />
      </AuthProvider>
    </ThemeProvider>
  )
}
