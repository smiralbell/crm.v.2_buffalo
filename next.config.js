const path = require('path')
const { PHASE_DEVELOPMENT_SERVER } = require('next/constants')

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  // En esta imagen Docker arrancamos con `npm start` y node_modules completo,
  // así que no necesitamos que Next calcule file tracing (fase muy lenta en CI).
  outputFileTracing: false,
  // El deploy solo compila. Tipos y lint se comprueban en GitHub Actions
  // (.github/workflows/ci.yml) en cada push: así el build no tarda 5 minutos más.
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  // FullCalendar ESM: evita que webpack busque index.js en la raíz del paquete.
  transpilePackages: [
    '@fullcalendar/core',
    '@fullcalendar/react',
    '@fullcalendar/daygrid',
    '@fullcalendar/timegrid',
    '@fullcalendar/interaction',
  ],
  // Solo afecta a `npm run dev`: por defecto Next olvida cada pantalla al minuto y la vuelve a
  // compilar al volver a ella. Así se quedan listas mientras se trabaja.
  onDemandEntries: { maxInactiveAge: 2 * 60 * 60 * 1000, pagesBufferLength: 40 },
  // Tickets ya no tiene listado propio: se entra desde cada proyecto de Retención.
  async redirects() {
    return [
      { source: '/tickets', destination: '/retencion', permanent: false },
      { source: '/tickets/config', destination: '/retencion', permanent: false },
    ]
  },
  webpack: (config) => {
    // Apuntar al ESM (export default), no al CJS: el alias a index.cjs
    // rompe el import default en el bundle de producción → "Application error".
    config.resolve.alias = {
      ...config.resolve.alias,
      '@fullcalendar/react$': path.resolve(
        __dirname,
        'node_modules/@fullcalendar/react/dist/index.js'
      ),
    }
    return config
  },
}

// En local (`npm run dev`) los procesos de fondo no arrancan: ya los ejecuta el servidor real y
// duplicarlos publica o envía dos veces, además de frenar mucho la carga. LOCAL_JOBS=1 los activa.
module.exports = (phase) => ({
  ...nextConfig,
  env: {
    CRM_BACKGROUND_JOBS:
      phase === PHASE_DEVELOPMENT_SERVER && process.env.LOCAL_JOBS !== '1' ? '0' : '1',
    // Entrar con CRM_ADMIN_EMAIL / CRM_ADMIN_PASSWORD: solo con `npm run dev` (lib/auth-local.ts).
    CRM_LOCAL_LOGIN: phase === PHASE_DEVELOPMENT_SERVER ? '1' : '0',
  },
})

