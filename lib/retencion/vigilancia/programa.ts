/**
 * Cuándo se envía el parte de la Vigilancia. Es una sola programación para todos los clientes
 * (el parte de los socios es un único mensaje con todos), sin tocar la base de datos para poder probarla.
 *
 * La revisión del día anterior empieza sola a las 5:30. El parte sale a la hora elegida, solo los días que toquen:
 *  - diaria: todos los días;
 *  - dias: solo los días de la semana marcados (1 = lunes … 7 = domingo);
 *  - cada_n: cada N días, contando desde `parte_ancla`.
 */

export type ParteModo = 'diaria' | 'dias' | 'cada_n'

export type VigPrograma = {
  /** Apagado = se sigue revisando cada día, pero no se manda el parte */
  parte_activo: boolean
  parte_modo: ParteModo
  /** 1 = lunes … 7 = domingo (solo en modo «dias») */
  parte_dias: number[]
  /** De 2 a 30 (solo en modo «cada_n») */
  parte_cada: number
  /** Primer día de la cuenta de «cada N días» (AAAA-MM-DD) */
  parte_ancla: string
  /** HH:MM, hora de Madrid */
  parte_hora: string
  /** Día de la semana en que se escribe el informe semanal (1 = lunes) */
  semanal_dia: number
}

export const PARTE_HORA_MIN = '06:00'
export const DEFAULT_PROGRAMA: VigPrograma = {
  parte_activo: true,
  parte_modo: 'diaria',
  parte_dias: [1, 2, 3, 4, 5, 6, 7],
  parte_cada: 2,
  parte_ancla: '2026-01-01',
  parte_hora: '08:30',
  semanal_dia: 1,
}

export const DIAS_NOMBRE = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
export const DIAS_LETRA = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

/** «8:5», «08:30» → «08:30»; si no vale, null. */
export function cleanHora(v: unknown): string | null {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(String(v ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h > 23 || mi > 59) return null
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`
}

export function horaAMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number)
  return h * 60 + m
}

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

/** Cualquier cosa (la base de datos o un formulario) → una programación válida. */
export function normalizaPrograma(raw: unknown): VigPrograma {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_PROGRAMA
  const modo: ParteModo = r.parte_modo === 'dias' || r.parte_modo === 'cada_n' ? r.parte_modo : 'diaria'
  const dias = Array.from(
    new Set((Array.isArray(r.parte_dias) ? r.parte_dias : d.parte_dias).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))
  ).sort((a, b) => a - b)
  const cada = Math.round(Number(r.parte_cada))
  const semanal = Math.round(Number(r.semanal_dia))
  // Antes de las 6:00 la revisión del día anterior aún no ha terminado
  let hora = cleanHora(r.parte_hora) ?? d.parte_hora
  if (horaAMinutos(hora) < horaAMinutos(PARTE_HORA_MIN)) hora = PARTE_HORA_MIN
  return {
    parte_activo: r.parte_activo !== false,
    parte_modo: modo,
    parte_dias: dias.length ? dias : d.parte_dias,
    parte_cada: Number.isFinite(cada) ? Math.min(30, Math.max(2, cada)) : d.parte_cada,
    parte_ancla: isDay(r.parte_ancla) ? r.parte_ancla.slice(0, 10) : d.parte_ancla,
    parte_hora: hora,
    semanal_dia: Number.isInteger(semanal) && semanal >= 1 && semanal <= 7 ? semanal : d.semanal_dia,
  }
}

const MS_DIA = 86_400_000
const utc = (dayIso: string) => Date.UTC(Number(dayIso.slice(0, 4)), Number(dayIso.slice(5, 7)) - 1, Number(dayIso.slice(8, 10)))

/** Días que hay de `a` a `b` (b − a), con fechas AAAA-MM-DD. */
export function diasEntre(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / MS_DIA)
}

/** Día de la semana de una fecha: 1 = lunes … 7 = domingo. */
export function diaSemana(dayIso: string): number {
  return ((new Date(utc(dayIso)).getUTCDay() + 6) % 7) + 1
}

/** ¿Hoy toca mandar el parte? (`hoy` = fecha de Madrid, AAAA-MM-DD). */
export function parteToca(p: VigPrograma, hoy: string): boolean {
  if (!p.parte_activo) return false
  if (p.parte_modo === 'diaria') return true
  if (p.parte_modo === 'dias') return p.parte_dias.includes(diaSemana(hoy))
  const n = diasEntre(p.parte_ancla, hoy)
  return n >= 0 && n % p.parte_cada === 0
}

/** Cuándo es el próximo parte a partir de `desde` (hoy incluido si aún no ha pasado la hora): { dia, hora } o null si está apagado. */
export function proximoParte(p: VigPrograma, hoy: string, minutosAhora: number): { dia: string; hora: string } | null {
  if (!p.parte_activo) return null
  for (let i = 0; i <= 62; i++) {
    const dia = new Date(utc(hoy) + i * MS_DIA).toISOString().slice(0, 10)
    if (!parteToca(p, dia)) continue
    if (i === 0 && minutosAhora >= horaAMinutos(p.parte_hora)) continue
    return { dia, hora: p.parte_hora }
  }
  return null
}

const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/** La programación en una frase: «Cada día a las 08:30», «Lunes, miércoles y viernes a las 09:00»… */
export function describePrograma(p: VigPrograma): string {
  if (!p.parte_activo) return 'Parte apagado'
  const cuando =
    p.parte_modo === 'diaria'
      ? 'Cada día'
      : p.parte_modo === 'cada_n'
        ? `Cada ${p.parte_cada} días`
        : p.parte_dias.length === 7
          ? 'Cada día'
          : p.parte_dias.length === 5 && p.parte_dias.every((d, i) => d === i + 1)
            ? 'De lunes a viernes'
            : p.parte_dias.length === 1
              ? `Cada ${DIAS_NOMBRE[p.parte_dias[0] - 1]}`
              : lista(p.parte_dias.map((d) => DIAS_NOMBRE[d - 1]))
  const frase = `${cuando} a las ${p.parte_hora}`
  return frase.charAt(0).toUpperCase() + frase.slice(1)
}
