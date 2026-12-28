/**
 * Cola de salida del grabador. Todo lo que se graba se escribe primero en el navegador (IndexedDB) y
 * solo se quita cuando el servidor confirma que lo tiene. Si se corta internet o se cierra la
 * pestaña, lo pendiente se manda al volver a abrir la sala.
 */

export type Envio = {
  n?: number
  reunionId: string
  metodo: 'POST' | 'PATCH'
  ruta: string
  json?: unknown
  audio?: ArrayBuffer
}

const BD = 'buffalo-auditorias'
const TABLA = 'salida'

const hecho = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })

let bd: Promise<IDBDatabase | null> | null = null
function abrir(): Promise<IDBDatabase | null> {
  bd ??= new Promise((ok) => {
    try {
      const r = indexedDB.open(BD, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(TABLA, { keyPath: 'n', autoIncrement: true })
      r.onsuccess = () => ok(r.result)
      r.onerror = () => ok(null)
      r.onblocked = () => ok(null)
    } catch {
      ok(null)
    }
  })
  return bd
}

/** Lo que no cabe en IndexedDB (navegación privada, disco lleno) se queda en memoria. */
const memoria: Envio[] = []
const oyentes = new Set<(p: Pendientes) => void>()
export type Pendientes = { cuantos: number; fallo: string | null }
let pendientes: Pendientes = { cuantos: 0, fallo: null }
const avisar = (p: Partial<Pendientes>) => {
  pendientes = { ...pendientes, ...p }
  oyentes.forEach((f) => f(pendientes))
}
export function alCambiarSalida(f: (p: Pendientes) => void): () => void {
  oyentes.add(f)
  f(pendientes)
  return () => void oyentes.delete(f)
}

// Se encola de uno en uno para que el orden en disco sea el orden en que ocurrió
let turno: Promise<unknown> = Promise.resolve()

export function encolar(e: Envio): Promise<void> {
  avisar({ cuantos: pendientes.cuantos + 1 })
  const p = turno.then(async () => {
    const d = memoria.length ? null : await abrir()
    try {
      if (!d) throw new Error('sin disco')
      await hecho(d.transaction(TABLA, 'readwrite').objectStore(TABLA).add(e))
    } catch {
      memoria.push(e)
    }
    void vaciar()
  })
  turno = p
  return p
}

async function primero(): Promise<Envio | null> {
  const d = await abrir()
  if (d) {
    const c = await hecho(d.transaction(TABLA).objectStore(TABLA).openCursor())
    if (c) return c.value as Envio
  }
  return memoria[0] ?? null
}

async function quitar(e: Envio) {
  if (e.n === undefined) memoria.splice(memoria.indexOf(e), 1)
  else {
    const d = await abrir()
    if (d) await hecho(d.transaction(TABLA, 'readwrite').objectStore(TABLA).delete(e.n))
  }
  avisar({ cuantos: Math.max(0, pendientes.cuantos - 1), fallo: null })
}

async function contar(): Promise<number> {
  const d = await abrir()
  return memoria.length + (d ? await hecho(d.transaction(TABLA).objectStore(TABLA).count()) : 0)
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
let vaciando = false

/** Manda lo pendiente por orden, insistiendo mientras no haya conexión. */
export async function vaciar(): Promise<void> {
  if (vaciando) return
  vaciando = true
  try {
    // Con dos pestañas abiertas, solo una vacía la cola
    if (navigator.locks) await navigator.locks.request('buffalo-auditorias-salida', bucle)
    else await bucle()
  } finally {
    vaciando = false
  }
  if (await primero().catch(() => null)) void vaciar()
}

async function bucle() {
  let espera = 1000
  for (;;) {
    const e = await primero()
    if (!e) {
      avisar({ cuantos: 0, fallo: null })
      return
    }
    let estado = 0
    try {
      const res = await fetch(`/api/auditorias/${e.reunionId}${e.ruta}`, {
        method: e.metodo,
        headers: { 'Content-Type': e.audio ? 'application/octet-stream' : 'application/json' },
        body: e.audio ?? JSON.stringify(e.json ?? {}),
        signal: AbortSignal.timeout(30_000),
      })
      estado = res.status
    } catch {
      /* sin conexión */
    }
    // 400, 404 y 410 no se arreglan insistiendo: la reunión o la grabación ya no existen
    if ((estado >= 200 && estado < 300) || estado === 400 || estado === 404 || estado === 410) {
      if (estado >= 400) console.warn('[auditorias] descartado', estado, e.ruta)
      await quitar(e)
      espera = 1000
      continue
    }
    avisar({ fallo: estado === 401 || estado === 403 ? 'Tu sesión ha caducado: entra otra vez en otra pestaña' : 'Sin conexión' })
    await esperar(espera)
    espera = Math.min(espera * 2, 15_000)
  }
}

/** Al abrir la sala: manda lo que quedó de otra vez. */
export async function reanudarSalida(): Promise<void> {
  const cuantos = await contar().catch(() => 0)
  avisar({ cuantos })
  if (cuantos) void vaciar()
}
