import { query } from '@/lib/db'
import { localDay, zonedToUtc } from '@/lib/horas/formula'
import { brainDigest, extractJson, gravedadOf, upgradeBrain } from '@/lib/retencion/qa/brain-format'
import { qaChat, qaModel } from '@/lib/retencion/qa/llm'
import { addInbox, getBrainRow, listNormas } from '@/lib/retencion/qa/store'
import type { BrainUsage } from '@/lib/retencion/qa/types'
import { esNotable, experienciaLine, experienciaResumen, summarizeExperiencia } from './experiencia'
import { finishWeekly, getVigConfig, startWeekly, weekData } from './store'
import type { ConvReview, Estado, VigRun, WeeklyItem, WeeklyOutput } from './types'

const TZ = 'Europe/Madrid'

/** Lunes (AAAA-MM-DD, Madrid) de la semana anterior a `now`. */
export function lastWeekStart(now = new Date()): string {
  const today = localDay(now, TZ)
  const [y, m, d] = today.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const dow = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - dow - 7)
  return dt.toISOString().slice(0, 10)
}

export function addDays(dayIso: string, n: number): string {
  const [y, m, d] = dayIso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

const ORDER: Estado[] = ['verde', 'gris', 'naranja', 'rojo']

/** El estado de la semana: el peor de sus días (gris si no hay ninguno revisado). */
export function weekEstado(runs: VigRun[]): Estado {
  if (!runs.length) return 'gris'
  return runs.reduce<Estado>((w, r) => (r.estado && ORDER.indexOf(r.estado) > ORDER.indexOf(w) ? r.estado : w), 'verde')
}

function totals(runs: VigRun[], convs: ConvReview[]) {
  const leidas = convs.filter((c) => c.veredicto !== 'error')
  const notas = leidas.map((c) => c.nota).filter((n): n is number => n != null)
  const res = (k: string) => leidas.filter((c) => c.resultado === k).length
  return {
    dias_revisados: runs.length,
    conversaciones: runs.reduce((a, r) => a + (r.coverage?.total || 0), 0),
    leidas_enteras: leidas.length,
    bien: leidas.filter((c) => c.veredicto === 'bien').length,
    incumplimientos: leidas.filter((c) => c.veredicto === 'incumple').length,
    dudosas: leidas.filter((c) => c.veredicto === 'dudosa').length,
    nota_media: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : 0,
    citas: res('cita'),
    cualificados: res('cualificado'),
    perdidos: res('perdido') + res('abandonado'),
  }
}

const PROMPT = `Eres el consultor de Buffalo que revisa cada semana el sistema de IA de un cliente. Te paso TODO lo de la semana:
los números (ya calculados, no los cambies), el estado de cada día, cada incumplimiento y caso dudoso con su motivo,
las ideas de mejora que salieron al leer cada conversación, las incidencias y los tickets.

Escribe un informe claro para el CEO de Buffalo. Reglas:
- No inventes: apóyate en lo que te paso y cita las conversaciones por su id.
- No pongas nombres, teléfonos, correos ni DNI: quién es cada conversación se consulta aparte.
- Español de España, frases cortas y concretas.
- Mira también la experiencia de las personas: cuántas se van peor de lo que entraron, qué peticiones quedan sin resolver, dónde hay fricción (repiten, no les entienden, piden una persona, cuelgan), cuánto suena a robot y cuántas pasan a una persona y por qué. Separa las derivaciones evitables (el agente no supo, pidió persona por frustración) de las normales (cierre comercial) y propón mejoras para reducir las evitables.

Responde SOLO con JSON:
{"resumen":"3-5 frases: cómo ha ido la semana y lo más importante",
 "fallos":["qué ha fallado (incidencias, errores, conversaciones mal llevadas) y si está resuelto"],
 "calidad":["cómo cumple las normas: patrones de incumplimiento, con ejemplos"],
 "bien":["lo que funciona y conviene no tocar"],
 "mejoras":[{"titulo":"","detalle":"problema que se ve, propuesta y qué cambiaría","conversaciones":["id"],"impacto":"alta|media|baja","esfuerzo":"alta|media|baja","norma_propuesta":"regla de comportamiento en una línea, o null"}],
 "proximos_pasos":["acciones concretas para esta semana"]}
"mejoras" ordenadas por impacto.`

/** Informe semanal general (mejoras) de un proyecto. */
export async function runWeekly(proyectoId: string, weekStart: string): Promise<string | null> {
  const id = await startWeekly(proyectoId, weekStart)
  if (!id) return null
  void execWeekly(id, proyectoId, weekStart).catch(async (e) => {
    await finishWeekly(id, { status: 'error', output: null, usage: null, error: e instanceof Error ? e.message : String(e) }).catch(() => undefined)
  })
  return id
}

async function execWeekly(id: string, proyectoId: string, weekStart: string): Promise<void> {
  const model = (await getVigConfig(proyectoId).catch(() => null))?.model || qaModel()
  const usage: BrainUsage = { model, tokens_in: 0, tokens_out: 0, cost_usd: 0, calls: 0 }
  try {
    const weekEnd = addDays(weekStart, 7)
    const [cur, prev, row, normas, proj] = await Promise.all([
      weekData(proyectoId, weekStart, weekEnd),
      weekData(proyectoId, addDays(weekStart, -7), weekStart),
      getBrainRow(proyectoId),
      listNormas(proyectoId),
      query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId]),
    ])
    const [y, m, d] = weekStart.split('-').map(Number)
    const desde = zonedToUtc(y, m, d, 0, TZ)
    const [ey, em, ed] = weekEnd.split('-').map(Number)
    const hasta = zonedToUtc(ey, em, ed, 0, TZ)
    const [incs, tks] = await Promise.all([
      query<{ error_text: string; status: string; occurrences: number }>(
        `SELECT error_text, status, occurrences FROM retencion_incidents
          WHERE proyecto_id = $1 AND last_seen_at >= $2 AND created_at < $3 AND status <> 'deleted'
          ORDER BY occurrences DESC LIMIT 30`,
        [proyectoId, desde, hasta]
      ).catch(() => ({ rows: [] as { error_text: string; status: string; occurrences: number }[] })),
      query<{ title: string; status: string; priority: string }>(
        `SELECT title, status, priority FROM tickets WHERE project_id = $1 AND created_at >= $2 AND created_at < $3 ORDER BY created_at DESC LIMIT 30`,
        [proyectoId, desde, hasta]
      ).catch(() => ({ rows: [] as { title: string; status: string; priority: string }[] })),
    ])

    const t = totals(cur.runs, cur.convs)
    const p = totals(prev.runs, prev.convs)
    const vs = (a: number, b: number) => (prev.runs.length ? `${a} (semana anterior: ${b})` : a)
    const numeros: Record<string, string | number> = {
      dias_revisados: `${t.dias_revisados} de 7`,
      conversaciones: vs(t.conversaciones, p.conversaciones),
      leidas_enteras: t.leidas_enteras,
      bien: vs(t.bien, p.bien),
      incumplimientos: vs(t.incumplimientos, p.incumplimientos),
      dudosas: t.dudosas,
      nota_media: vs(t.nota_media, p.nota_media),
      citas: vs(t.citas, p.citas),
      cualificados: vs(t.cualificados, p.cualificados),
      perdidos_o_abandonados: vs(t.perdidos, p.perdidos),
      incidencias: incs.rows.length,
      tickets_nuevos: tks.rows.length,
    }
    // Experiencia de las personas (satisfacción, resuelto, fricción, naturalidad, paso a una persona)
    const ex = summarizeExperiencia(cur.convs)
    const exPrev = summarizeExperiencia(prev.convs)
    if (ex) {
      if (ex.pct_resueltas != null) numeros.resueltas_pct = exPrev?.pct_resueltas != null ? `${ex.pct_resueltas}% (semana anterior: ${exPrev.pct_resueltas}%)` : `${ex.pct_resueltas}%`
      numeros.pasan_a_una_persona = exPrev ? `${ex.derivadas} (semana anterior: ${exPrev.derivadas})` : ex.derivadas
      numeros.con_friccion = exPrev ? `${ex.con_friccion} (semana anterior: ${exPrev.con_friccion})` : ex.con_friccion
      if (ex.naturalidad_media != null) numeros.naturalidad_media = exPrev?.naturalidad_media != null ? `${ex.naturalidad_media} (semana anterior: ${exPrev.naturalidad_media})` : ex.naturalidad_media
    }
    const notable = cur.convs.filter((c) => esNotable(c.experiencia))

    const line = (c: ConvReview) => `- ${c.fuente} ${c.conv_id}${c.normas.length ? ` [${c.normas.join(', ')}]` : ''}: ${c.motivo}`
    const input = [
      `Cliente: ${proj.rows[0]?.name || 'Proyecto'} · semana del ${weekStart} al ${addDays(weekStart, 6)}`,
      `SISTEMA:\n${brainDigest(upgradeBrain(row.brain)).slice(0, 10_000)}`,
      `NORMAS ACTIVAS:\n${normas.filter((n) => n.estado === 'activa').map((n) => `- ${n.code} [${n.gravedad}]: ${n.regla}`).join('\n') || '(ninguna)'}`,
      `NÚMEROS (calculados):\n${JSON.stringify(numeros)}`,
      `CADA DÍA:\n${cur.runs.map((r) => `- ${r.day}: ${r.estado} · ${r.coverage?.revisadas ?? 0}/${r.coverage?.total ?? 0} leídas · ${r.razones.join('; ')}`).join('\n') || '(ningún día revisado)'}`,
      `INCUMPLIMIENTOS:\n${cur.convs.filter((c) => c.veredicto === 'incumple').map(line).join('\n').slice(0, 25_000) || '(ninguno)'}`,
      `DUDOSAS:\n${cur.convs.filter((c) => c.veredicto === 'dudosa').map(line).join('\n').slice(0, 10_000) || '(ninguna)'}`,
      `IDEAS DE MEJORA AL LEER CADA CONVERSACIÓN:\n${cur.convs.filter((c) => c.mejora).map((c) => `- ${c.conv_id}: ${c.mejora}`).join('\n').slice(0, 25_000) || '(ninguna)'}`,
      `EXPERIENCIA DE LAS PERSONAS (calculada, semana anterior entre paréntesis si la hay):\n${JSON.stringify(experienciaResumen(ex) || '(sin datos)')}${exPrev ? `\nSEMANA ANTERIOR: ${JSON.stringify(experienciaResumen(exPrev))}` : ''}`,
      `CONVERSACIONES CON FRICCIÓN, PASO A UNA PERSONA, SIN RESOLVER O ROBÓTICAS:\n${notable.map((c) => `- ${c.fuente} ${c.conv_id}: ${experienciaLine(c.experiencia)}`).join('\n').slice(0, 20_000) || '(ninguna)'}`,
      `RESULTADOS:\n${JSON.stringify(Object.fromEntries(Object.entries(cur.convs.reduce<Record<string, number>>((a, c) => ((a[c.resultado || 'sin dato'] = (a[c.resultado || 'sin dato'] || 0) + 1), a), {}))))}`,
      `INCIDENCIAS:\n${incs.rows.map((i) => `- [${i.status} · ${i.occurrences} veces] ${i.error_text.slice(0, 200)}`).join('\n') || '(ninguna)'}`,
      `TICKETS:\n${tks.rows.map((k) => `- [${k.status} · ${k.priority}] ${k.title}`).join('\n') || '(ninguno)'}`,
    ].join('\n\n')

    const r = await qaChat(
      [
        { role: 'system', content: PROMPT },
        { role: 'user', content: input },
      ],
      { json: true, maxTokens: 20_000, effort: 'low', model }
    )
    usage.tokens_in += r.usage.tokens_in
    usage.tokens_out += r.usage.tokens_out
    usage.calls++
    usage.cost_usd = r.usage.cost_usd
    const j = (extractJson(r.text) || {}) as Record<string, unknown>
    const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 30) : [])
    const mejoras: WeeklyItem[] = (Array.isArray(j.mejoras) ? j.mejoras : [])
      .map((m) => (m && typeof m === 'object' ? (m as Record<string, unknown>) : null))
      .filter((m): m is Record<string, unknown> => Boolean(m && m.titulo))
      .slice(0, 15)
      .map((m) => ({
        titulo: String(m.titulo).slice(0, 300),
        detalle: String(m.detalle || '').slice(0, 2000),
        conversaciones: strs(m.conversaciones).slice(0, 15),
        impacto: gravedadOf(m.impacto),
        esfuerzo: gravedadOf(m.esfuerzo),
        norma_propuesta: m.norma_propuesta && String(m.norma_propuesta).toLowerCase() !== 'null' ? String(m.norma_propuesta).slice(0, 500) : null,
      }))
    const output: WeeklyOutput = {
      estado: weekEstado(cur.runs),
      resumen: String(j.resumen || '').slice(0, 2000),
      numeros,
      fallos: strs(j.fallos),
      calidad: strs(j.calidad),
      bien: strs(j.bien),
      mejoras,
      proximos_pasos: strs(j.proximos_pasos),
    }

    // Las mejoras que son reglas de comportamiento van a «Normas» (la bandeja del Cerebro)
    for (let i = 0; i < mejoras.length; i++) {
      const it = mejoras[i]
      if (!it.norma_propuesta) continue
      await addInbox(proyectoId, {
        origen: 'mejora',
        origen_ref: `vig-semana:${id}#${i + 1}`,
        titulo: it.titulo,
        texto: `${it.detalle}\n\nConversaciones: ${it.conversaciones.join(', ') || '—'}`,
        propuesta: {
          accion: 'nueva',
          regla: it.norma_propuesta,
          area: 'Mejora',
          canal: '',
          gravedad: it.impacto,
          motivo: `Propuesta del informe semanal (impacto ${it.impacto}, esfuerzo ${it.esfuerzo}).`,
          norma: null,
          conflicto: null,
        },
      }).catch(() => null)
    }
    await finishWeekly(id, { status: 'ok', output, usage, error: null })
  } catch (e) {
    await finishWeekly(id, { status: 'error', output: null, usage, error: e instanceof Error ? e.message : String(e) })
  }
}
