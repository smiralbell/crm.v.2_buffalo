/**
 * Orquestador del módulo Blog.
 *
 * Cada pocos minutos (tick):
 *  1. Planifica los huecos aleatorios de las próximas semanas.
 *  2. Asigna un tema a cada hueco futuro vacío (calendario de Sergi,
 *     propuestas aceptadas, temas manuales o, en los huecos de
 *     actualidad, una noticia). La asignación no espera al piloto automático.
 *  3. Hace avanzar cada artículo: brief (N días antes) → borrador,
 *     control SEO e imágenes (M días antes) → revisión → publicación
 *     en su hora.
 * Todo se puede lanzar también a mano desde el panel.
 */
import { getRules, getSettings, migrateRulesIfNeeded, migrateSettingsIfNeeded } from './config'
import { calendarTopics } from './calendar-seed'
import { findNews, proposeTopics } from './research'
import { ensurePlanned, isoWeek, nextPublishAt, slotOnDay, zonedDay } from './schedule'
import { uploadSite } from './publish'
import { CancelledError, jobContext } from './ai'
import { blockingFailures, runChecks } from './seo'
import * as store from './store'
import type { BlogRules, BlogSettings, Post, RunLog, Slot, Topic } from './types'
import { checkAndFix, hasSergiPlaceholders, log, makeBrief, makeDraft, makeImages, stripSergiPlaceholders } from './writer'
import { alertBlogReadyForReview, alertBlogReviewDigest } from './alerts'
import { notify } from '@/lib/notifications/notify'

const DAY = 24 * 3600 * 1000
const nowIso = () => new Date().toISOString()

/* ---------------- Registro y gasto ---------------- */

export async function record(kind: string, ok: boolean, message: string, extra: Partial<RunLog> = {}) {
  await store.put<RunLog>('runs', { id: store.newId('run-'), at: nowIso(), kind, ok, message, ...extra })
}

export async function monthSpend(): Promise<number> {
  const month = nowIso().slice(0, 7)
  const runs = await store.list<RunLog>('runs')
  return Math.round(runs.filter((r) => r.at.startsWith(month)).reduce((n, r) => n + (r.usd || 0), 0) * 100) / 100
}

/* ---------------- Arranque ---------------- */

export async function bootstrap() {
  const topics = await store.list<Topic>('topics')
  if (!topics.some((t) => t.source === 'calendario')) await store.putMany('topics', calendarTopics())
  await migrateRulesIfNeeded()
  await migrateSettingsIfNeeded()
}

export function emptyPost(t: Partial<Topic> & { title: string; theme: Topic['theme'] }, s: BlogSettings): Post {
  const now = nowIso()
  return {
    id: store.newId('post-'),
    topicId: t.id,
    status: 'idea',
    kind: t.kind || 'articulo',
    theme: t.theme,
    title: t.title,
    h1: t.title,
    slug: '',
    metaDescription: '',
    keyword: t.keyword || '',
    secondary: [],
    excerpt: '',
    body: '',
    faq: [],
    internalLinks: [],
    externalLinks: [],
    images: [],
    author: s.site.authorName,
    updatedAt: now,
    createdAt: now,
    history: [{ at: now, event: 'Creado', detail: t.source ? `Tema de ${t.source}` : undefined }],
  }
}

/* ---------------- Asignación de temas a huecos ---------------- */

function nextTopic(topics: Topic[], s: BlogSettings, kind: Slot['kind']): Topic | null {
  const queue = topics.filter((t) => t.status === 'pendiente').sort((a, b) => a.order - b.order)
  if (kind === 'actualidad') return queue.find((t) => t.source === 'noticia') || null
  const chosen = queue.filter((t) => t.source === 'propuesta' || t.source === 'manual')
  const cal = queue.filter((t) => t.source === 'calendario')
  if (s.topics.source === 'calendario') return cal[0] || chosen[0] || null
  if (s.topics.source === 'propuestas') return chosen[0] || null
  return chosen[0] || cal[0] || null // mixto: primero lo que elegís, luego el calendario
}

/**
 * Pone un artículo en el calendario.
 * - slotId: ese hueco concreto.
 * - at / date: ese día (reutiliza un hueco libre o crea uno fijado).
 * - si no se indica nada: el siguiente hueco libre, o uno nuevo en el próximo laborable.
 * Devuelve null solo si se pide explícitamente no programar.
 */
export async function placePost(
  post: Post,
  opts: { slotId?: string; at?: string; date?: string; time?: string; schedule?: boolean } = {}
): Promise<Slot | null> {
  if (opts.schedule === false) {
    delete post.scheduledAt
    await store.put('posts', post)
    return null
  }

  const slots = (await store.list<Slot>('slots')).sort((a, b) => a.at.localeCompare(b.at))
  for (const other of slots) {
    if (other.postId === post.id && other.id !== opts.slotId) {
      delete other.postId
      await store.put('slots', other)
    }
  }

  let slot: Slot | undefined
  if (opts.slotId) {
    slot = slots.find((s) => s.id === opts.slotId)
    if (!slot) throw new Error('Hueco no encontrado')
  } else if (opts.date || opts.at) {
    const day = opts.date || zonedDay(opts.at!)
    const time = opts.time || (opts.at ? new Date(opts.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid', hour12: false }) : '10:00')
    slot = await slotOnDay(day, time)
  } else {
    slot = slots.find((s) => !s.postId && s.at > nowIso())
    if (!slot) {
      const at = nextPublishAt()
      slot = { id: store.newId('slot-'), at: at.toISOString(), week: isoWeek(at), kind: 'normal', locked: true }
    }
  }

  slot.postId = post.id
  post.scheduledAt = slot.at
  await store.put('slots', slot)
  await store.put('posts', post)
  return slot
}

/** Rellena cada hueco futuro vacío con el siguiente tema de la cola. No escribe: solo asigna. */
export async function assignSlots(s: BlogSettings, slots: Slot[], opts: { fetchNews?: boolean; ignoreHorizon?: boolean } = {}) {
  const newsHorizon = Date.now() + (s.leadTimes.briefDaysBefore + 4) * DAY
  const topics = await store.list<Topic>('topics')
  for (const slot of [...slots].sort((a, b) => a.at.localeCompare(b.at))) {
    if (slot.postId || new Date(slot.at).getTime() < Date.now()) continue
    // La actualidad espera a acercarse la fecha para coger una noticia reciente
    if (slot.kind === 'actualidad' && !opts.ignoreHorizon && new Date(slot.at).getTime() > newsHorizon) continue
    let topic = nextTopic(topics, s, slot.kind)
    if (!topic && slot.kind === 'actualidad' && opts.fetchNews) {
      try {
        const posts = await store.list<Post>('posts')
        const { topics: news, usd } = await findNews(s, 3, posts)
        await record('noticias', true, `${news.length} noticias relevantes encontradas para el hueco del ${slot.at.slice(0, 10)}`, { usd })
        news.forEach((n, i) => (n.status = i === 0 ? 'pendiente' : 'sugerido'))
        await store.putMany('topics', news)
        topics.push(...news)
        topic = news[0] || null
      } catch (e) {
        await record('noticias', false, e instanceof Error ? e.message : String(e))
      }
      if (!topic) {
        slot.kind = 'normal'
        topic = nextTopic(topics, s, 'normal')
      }
    }
    if (!topic) continue
    const post = emptyPost(topic, s)
    post.scheduledAt = slot.at
    if (topic.source === 'noticia') post.kind = 'actualidad'
    topic.status = 'usado'
    slot.postId = post.id
    await store.put('posts', post)
    await store.put('topics', topic)
    await store.put('slots', slot)
  }
}

/** Reserva fechas de las próximas semanas y pone un tema en cada hueco vacío. */
export async function planAndAssign(): Promise<Slot[]> {
  const s = await getSettings()
  const slots = await ensurePlanned(s)
  await assignSlots(s, slots)
  await stripPlaceholdersFromPosts()
  await notifyPendingReviews()
  return store.list<Slot>('slots')
}

/* ---------------- Pasos de un artículo ---------------- */

async function saveImagesApart(post: Post) {
  for (const img of post.images || []) {
    if (!img.dataUrl) continue
    await store.put('images', { id: `${post.id}-${img.slot}`, dataUrl: img.dataUrl })
    // Nombre de referencia; al publicar se escribe en WebP (lib/blog/image-formats.ts)
    img.file = `${img.slot}.webp`
    delete img.dataUrl
  }
}

export type Step = 'brief' | 'borrador' | 'control' | 'imagenes' | 'todo'

const running = new Map<string, AbortController>()
export const isRunning = (postId: string) => running.has(postId)

/** Cancela el trabajo en curso de un artículo. La llamada a la IA en marcha se corta al momento. */
export function cancelJob(postId: string): boolean {
  const c = running.get(postId)
  if (!c) return false
  c.abort()
  return true
}

/** Coste acumulado de un artículo, sumando el gasto del trabajo en curso. */
function addSpent(post: Post, usd: number) {
  post.cost = { usd: Math.round(((post.cost?.usd || 0) + usd) * 10000) / 10000 }
}

/**
 * Ejecuta un trabajo de un artículo con su propio interruptor de cancelar y su
 * límite de gasto. Todo lo gastado se apunta, termine bien, mal o cancelado.
 */
async function withJob<T>(postId: string, label: string, fn: (job: { spent: () => number }) => Promise<T>): Promise<T> {
  if (running.has(postId)) throw new Error('Este artículo ya se está procesando')
  const controller = new AbortController()
  running.set(postId, controller)
  const s = await getSettings()
  const existing = (await store.get<Post>('posts', postId))?.cost?.usd || 0
  const ctx = { signal: controller.signal, spent: 0, limitUsd: Math.max(0.05, s.budget.perArticleUsd - existing) }
  try {
    return await jobContext.run(ctx, () => fn({ spent: () => ctx.spent }))
  } catch (e) {
    const cancelled = e instanceof CancelledError || controller.signal.aborted
    const message = cancelled ? 'Cancelado' : e instanceof Error ? e.message : String(e)
    // El error (o la cancelación) queda en el artículo para enseñarlo en su ficha, con lo gastado
    const post = await store.get<Post>('posts', postId)
    if (post) {
      addSpent(post, ctx.spent)
      if (cancelled) {
        delete post.lastError
        log(post, 'Cancelado', ctx.spent ? `Gastado hasta cancelar: ${ctx.spent.toFixed(3)} $` : undefined)
      } else {
        post.lastError = { at: nowIso(), step: label, message }
        log(post, 'Error', message)
      }
      await store.put('posts', post)
    }
    await record(label, false, message, { postId, usd: ctx.spent })
    throw e
  } finally {
    running.delete(postId)
  }
}

/**
 * «Que la IA elija»: busca qué tiene más demanda ahora relacionado con la web,
 * elige el tema con más potencial y lo escribe entero. El resto de ideas
 * encontradas se guardan como sugerencias en Temas → Buscar ideas.
 */
export function startAutoPost(postId: string, opts: { focus?: string; theme?: string }, by?: string) {
  if (running.has(postId)) throw new Error('Este artículo ya se está procesando')
  void withJob(postId, 'elegir tema', async (job) => {
    const s = await getSettings()
    const rules = await getRules()
    const [topics, posts] = await Promise.all([store.list<Topic>('topics'), store.list<Post>('posts')])
    const { topics: found } = await proposeTopics({ focus: opts.focus, theme: opts.theme || '', count: 5 }, s, rules, topics, posts)
    if (!found.length) throw new Error('No se encontró ningún tema con demanda suficiente. Prueba con un enfoque concreto.')
    const rank = { alta: 0, media: 1, baja: 2 } as const
    const best = [...found].sort((a, b) => rank[a.evidence?.demand || 'baja'] - rank[b.evidence?.demand || 'baja'])[0]
    best.status = 'usado'
    for (const t of found) if (t !== best) t.status = 'sugerido'
    await store.putMany('topics', found)
    const post = await store.get<Post>('posts', postId)
    if (!post) throw new Error('Artículo no encontrado')
    Object.assign(post, { topicId: best.id, title: best.title, h1: best.title, keyword: best.keyword, theme: best.theme, kind: best.kind })
    addSpent(post, job.spent())
    log(post, 'Tema elegido', `«${best.title}» · interés ${best.evidence?.demand || '—'} · ${found.length - 1} ideas más guardadas en Temas`)
    await store.put('posts', post)
    await record('elegir tema', true, best.title, { postId, usd: job.spent() })
  })
    .then(() => runStep(postId, 'todo', by))
    .catch(() => undefined)
}

/** Lanza un paso en segundo plano (puede tardar minutos) y vuelve enseguida. */
export function startStep(postId: string, step: Step, by?: string) {
  if (running.has(postId)) throw new Error('Este artículo ya se está procesando')
  void runStep(postId, step, by).catch(() => undefined)
}

export async function runStep(postId: string, step: Step, by?: string): Promise<Post> {
  return withJob(postId, step, async (job) => {
    const s = await getSettings()
    const rules = await getRules()
    const all = await store.list<Post>('posts')
    const post = all.find((p) => p.id === postId)
    if (!post) throw new Error('Artículo no encontrado')
    const topic = post.topicId ? await store.get<Topic>('topics', post.topicId) : null
    const costBefore = post.cost?.usd || 0
    // El coste del artículo se va actualizando con lo gastado en este trabajo
    const save = () => {
      post.cost = { usd: Math.round((costBefore + job.spent()) * 10000) / 10000 }
      return store.put('posts', post)
    }

    if (post.manual) {
      // Escrito por una persona: el motor revisa y hace las imágenes, pero no reescribe el texto
      if (step === 'brief') await makeBrief(post, topic, s, rules, all).then(save)
    } else {
      if (step === 'brief' || step === 'todo' || !post.brief) await makeBrief(post, topic, s, rules, all).then(save)
      if (step === 'borrador' || step === 'todo') await makeDraft(post, s, rules).then(save)
      if (['borrador', 'control', 'todo'].includes(step)) await checkAndFix(post, s, rules).then(save)
    }
    if (step === 'imagenes' || step === 'todo' || (step === 'borrador' && !post.images?.length)) {
      await makeImages(post, s, rules)
      await saveImagesApart(post)
    }
    if (step !== 'brief' && post.body) afterChecks(post, s, rules)
    await notifyIfNewReview(post)
    if (by) log(post, `Paso «${step}» lanzado a mano`, undefined, by)
    delete post.lastError
    await save()
    await record(step, true, `${post.h1 || post.title}`, { postId, usd: job.spent() })
    return post
  })
}

/** Tras el control: a revisión, o aprobado directamente en modo automático si todo está bien. */
function afterChecks(post: Post, s: BlogSettings, rules: BlogRules) {
  const { checks, score } = runChecks(post, s, rules)
  post.checks = checks
  post.score = score
  if (!['borrador', 'brief'].includes(post.status)) return
  const ok = blockingFailures(checks).length === 0
  if (s.publishing.mode === 'automatico' && ok) {
    post.status = 'aprobado'
    log(post, 'Aprobado automáticamente', `Nota ${score}/100`)
  } else {
    post.status = 'revision'
    log(post, 'Pendiente de revisión', ok ? `Nota ${score}/100` : 'Con fallos de control: revisar antes de aprobar')
  }
}

async function notifyIfNewReview(post: Post) {
  if (post.status !== 'revision' || !post.body) return
  if (post.history.some((h) => h.event === 'Aviso de revisión enviado')) return
  await alertBlogReadyForReview(post)
  log(post, 'Aviso de revisión enviado')
  await record('aviso-revision', true, `Para revisar: ${post.h1 || post.title}`)
}

async function stripPlaceholdersFromPosts() {
  const s = await getSettings()
  const rules = await getRules()
  const posts = await store.list<Post>('posts')
  for (const p of posts) {
    const hadGaps = !!(p.body && hasSergiPlaceholders(p.body)) || (p.checks || []).some((c) => c.id === 'gaps')
    if (!hadGaps) continue
    if (p.body) p.body = stripSergiPlaceholders(p.body)
    const r = runChecks(p, s, rules)
    p.checks = r.checks
    p.score = r.score
    log(p, 'Huecos retirados', 'El texto ya se puede publicar sin editar')
    await store.put('posts', p)
  }
}

/** Avisa si hay artículos en revisión (también con el piloto en pausa). */
export async function notifyPendingReviews() {
  const posts = await store.list<Post>('posts')
  const waiting = posts.filter((p) => p.status === 'revision' && p.body)
  if (!waiting.length) return
  let sentNew = false
  for (const p of waiting) {
    if (p.history.some((h) => h.event === 'Aviso de revisión enviado')) continue
    await alertBlogReadyForReview(p)
    log(p, 'Aviso de revisión enviado')
    await store.put('posts', p)
    sentNew = true
  }
  const today = nowIso().slice(0, 10)
  const runs = await store.list<RunLog>('runs')
  if (runs.some((r) => r.kind === 'aviso-revision' && r.at.startsWith(today))) return
  if (sentNew) {
    await record('aviso-revision', true, waiting.length === 1
      ? `Para revisar: ${waiting[0].h1 || waiting[0].title}`
      : `${waiting.length} artículos para revisar`)
    return
  }
  await alertBlogReviewDigest(waiting)
  await record('aviso-revision', true, `${waiting.length} ${waiting.length === 1 ? 'artículo sigue' : 'artículos siguen'} pendientes de revisar`)
}

export async function publishPost(post: Post, by?: string): Promise<{ uploaded: boolean; message: string }> {
  post.status = 'publicado'
  post.publishedAt = post.publishedAt || nowIso()
  log(post, 'Publicado', undefined, by)
  await store.put('posts', post)
  await record('publicar', true, post.h1, { postId: post.id })
  // Aviso a los socios: el artículo ya está publicado (sin esperar a la subida a la web)
  await notify({
    event: 'blog_publicado',
    subject: `Blog publicado: ${post.h1}`,
    text: `Se ha publicado el artículo «${post.h1}».`,
    url: '/blog',
  }).catch(() => null)
  return syncWeb()
}

let syncing = false

/**
 * Sube a CDMON todo lo que haya cambiado (artículos publicados, portada,
 * categorías, sitemap y RSS). Si falla, lo apunta en los artículos
 * pendientes de subir y se reintenta en la siguiente vuelta del motor.
 */
export async function syncWeb(): Promise<{ uploaded: boolean; message: string }> {
  const s = await getSettings()
  if (s.publish.method !== 'ftp') return { uploaded: false, message: 'Publicado. La subida a la web está en modo manual: descarga el paquete en Ajustes.' }
  if (syncing) return { uploaded: false, message: 'Ya se está subiendo la web' }
  syncing = true
  const posts = await store.list<Post>('posts')
  const pendingUpload = posts.filter((p) => p.status === 'publicado' && (!p.uploadedAt || p.uploadedAt < p.updatedAt))
  try {
    const r = await uploadSite(posts, s)
    for (const p of pendingUpload) {
      delete p.lastError
      log(p, 'Subido a la web', `${s.site.domain}${s.site.blogPath}${p.slug}/`)
      p.uploadedAt = p.updatedAt // después de log(), que actualiza updatedAt
      await store.put('posts', p)
    }
    await record('subir', true, r.uploaded ? `${r.uploaded} ficheros subidos a CDMON` : 'La web ya estaba al día')
    return { uploaded: true, message: r.uploaded ? `Publicado y subido a la web (${r.uploaded} ficheros).` : 'La web ya estaba al día.' }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    for (const p of pendingUpload) {
      p.lastError = { at: nowIso(), step: 'subir', message: 'No se pudo subir a la web: ' + message }
      await store.put('posts', p)
    }
    await record('subir', false, message)
    return { uploaded: false, message: 'Publicado, pero no se pudo subir a la web: ' + message }
  } finally {
    syncing = false
  }
}

/* ---------------- Tick ---------------- */

let ticking = false

export async function tick(reason = 'programado'): Promise<{ ok: boolean; message: string }> {
  if (ticking) return { ok: false, message: 'Ya hay una ejecución en marcha' }
  ticking = true
  try {
    const s = await getSettings()
    await bootstrap()
    const slots = await ensurePlanned(s)
    await assignSlots(s, slots, { fetchNews: s.enabled })
    await stripPlaceholdersFromPosts()
    await notifyPendingReviews()
    if (!s.enabled) return { ok: true, message: 'Calendario actualizado. El piloto automático está en pausa: no se escribe nada solo, pero cada fecha ya tiene tema. Puedes crear un artículo cuando quieras.' }
    const overBudget = (await monthSpend()) >= s.budget.monthlyUsd

    const posts = await store.list<Post>('posts')
    const now = Date.now()
    for (const post of posts) {
      if (!post.scheduledAt || ['publicado', 'rechazado'].includes(post.status)) continue
      const until = new Date(post.scheduledAt).getTime() - now
      try {
        if (!overBudget && post.status === 'idea' && until <= s.leadTimes.briefDaysBefore * DAY) await runStep(post.id, 'brief')
        else if (!overBudget && post.status === 'brief' && until <= s.leadTimes.draftDaysBefore * DAY) await runStep(post.id, 'borrador')
        else if (post.status === 'revision' && s.publishing.mode === 'revision_con_plazo') {
          const since = post.history.find((h) => h.event === 'Pendiente de revisión')?.at
          const fails = blockingFailures(post.checks || []).length
          if (since && !fails && now - new Date(since).getTime() >= s.publishing.autoPublishAfterHours * 3600 * 1000) {
            post.status = 'aprobado'
            log(post, 'Aprobado por plazo', `Nadie lo rechazó en ${s.publishing.autoPublishAfterHours} h`)
            await store.put('posts', post)
          }
        } else if (post.status === 'aprobado' && until <= 0) await publishPost(post)
      } catch {
        // ya queda registrado en runs; seguimos con el resto
      }
    }
    // Reintento de subida si algún publicado no llegó a la web
    const fresh = await store.list<Post>('posts')
    if (s.publish.method === 'ftp' && fresh.some((p) => p.status === 'publicado' && !p.uploadedAt)) await syncWeb()
    if (overBudget) await record('presupuesto', false, `Gasto del mes ≥ ${s.budget.monthlyUsd} $: no se generan artículos nuevos`)
    return { ok: true, message: `Tick (${reason}) completado` }
  } finally {
    ticking = false
  }
}

/* ---------------- Programador en proceso ---------------- */

const g = globalThis as unknown as { __blogTimer?: NodeJS.Timeout }

/** Arranca el programador la primera vez que se usa el módulo. En EasyPanel también se puede llamar a /api/blog/cron. */
export function ensureRunner() {
  if (process.env.CRM_BACKGROUND_JOBS === '0') return
  if (g.__blogTimer || process.env.BLOG_SCHEDULER === '0') return
  g.__blogTimer = setInterval(() => void tick('programado').catch(() => undefined), 10 * 60 * 1000)
}
