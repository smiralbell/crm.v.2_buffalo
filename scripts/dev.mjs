/**
 * `npm run dev`: arranca Next y, en cuanto está listo, va preparando en segundo plano las
 * pantallas del menú. Así, al pulsarlas, se abren al momento en vez de esperar a que compilen.
 *
 * Las peticiones van sin sesión: solo compilan la pantalla (acaban en /login), no leen datos.
 * DEV_WARMUP=0 lo desactiva. Los argumentos pasan a Next: `npm run dev -- -p 3005`.
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const PAGES = [
  '/login',
  '/api/auth/me',
  '/dashboard',
  '/leads',
  '/leads/0',
  '/finances',
  '/invoices',
  '/pipelines',
  '/marketing',
  '/gestion-proyecto',
  '/retencion',
  '/tareas',
  '/calendario',
]

const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next')
const child = spawn(process.execPath, [nextBin, 'dev', ...process.argv.slice(2)], {
  stdio: ['inherit', 'pipe', 'inherit'],
  env: { FORCE_COLOR: '1', ...process.env },
})

let baseUrl = ''
let started = false

child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk)
  if (started) return
  const text = chunk.toString()
  baseUrl ||= text.match(/http:\/\/localhost:\d+/)?.[0] ?? ''
  if (baseUrl && text.includes('Ready in')) {
    started = true
    if (process.env.DEV_WARMUP !== '0') void warmUp()
  }
})

/** De una en una y con una pausa entre medias, para dar paso a lo que se esté abriendo a mano. */
async function warmUp() {
  const start = Date.now()
  for (const page of PAGES) {
    try {
      const res = await fetch(baseUrl + page, { redirect: 'manual' })
      await res.arrayBuffer()
    } catch {
      // Una pantalla que falla al prepararse mostrará su error al abrirla.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  console.log(` ✓ Pantallas del menú listas en ${Math.round((Date.now() - start) / 1000)} s`)
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 0))
