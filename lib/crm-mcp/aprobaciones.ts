import type { AuthUser } from '@/lib/auth'
import { executeConfirmedPending } from '@/lib/telegram-agent/confirm'
import { advancePending, audit, createPending, getPending, listOpenPending, resolvePending, type PendingAction } from '@/lib/telegram-agent/store'
import { llamarApi, type LlamadaApi } from './api-interna'
import { taparSecretos } from './seguridad'
import { chatDeMcp } from './store'

/**
 * Borrados del MCP, siempre en dos pasos:
 *  - filas: la IA enseña lo que va a borrar y, con el sí de la persona, lo confirma. Se puede deshacer 7 días.
 *  - lo que no se puede deshacer (DROP, TRUNCATE, DELETE de la API): lo aprueba la persona en el CRM →
 *    Conectar IA. La IA no puede aprobarlo.
 */

export type Pendiente = { id: string; que: string; detalle: string; caduca: string }

const seDeshace = (p: Pick<PendingAction, 'kind'>) => p.kind === 'delete_rows'

export async function pedirBorradoApi(user: AuthUser, llamada: LlamadaApi, motivo: string): Promise<PendingAction> {
  return createPending({
    chatId: chatDeMcp(user.id),
    requestedBy: user.id,
    kind: 'api_delete',
    payload: { ...llamada },
    summary: motivo,
    preview: { llamada: `${llamada.metodo} ${llamada.ruta}`, cuerpo: llamada.cuerpo ?? null },
  })
}

/** Lo que espera a que la persona lo apruebe en el CRM. */
export async function porAprobar(user: AuthUser): Promise<Pendiente[]> {
  return (await listOpenPending(chatDeMcp(user.id)))
    .filter((p) => !seDeshace(p))
    .map((p) => ({
      id: p.id,
      que: p.summary,
      detalle: p.kind === 'destructive_sql' ? [String(p.payload.sql), (p.payload.params as unknown[])?.length ? JSON.stringify(p.payload.params) : ''].join('\n').trim() : [`${String(p.payload.metodo)} ${String(p.payload.ruta)}`, p.payload.cuerpo ? JSON.stringify(p.payload.cuerpo, null, 2) : ''].join('\n').trim(),
      caduca: p.expires_at,
    }))
}

async function propio(user: AuthUser, id: string): Promise<PendingAction | null> {
  const p = await getPending(id)
  return p && p.chat_id === chatDeMcp(user.id) && p.status === 'pending' ? p : null
}

const NO_ESTA = { ok: false, error: 'Ese borrado no existe, ya se resolvió o ha caducado (15 minutos). Vuelve a pedirlo.' }

/** Segundo paso de un borrado de filas (lo llama la IA con el sí de la persona). */
export async function confirmarBorradoFilas(user: AuthUser, id: string) {
  const p = await propio(user, id)
  if (!p) return NO_ESTA
  if (!seDeshace(p)) return { ok: false, error: 'Esto no se puede deshacer: lo tiene que aprobar la persona en el CRM → Conectar IA → Por aprobar.' }
  const tomado = await advancePending(p.id, 0, 2, user.name, 'executing')
  if (!tomado) return NO_ESTA
  const resultado = await executeConfirmedPending(p, tomado, p.chat_id, user.id)
  return { ok: !resultado.startsWith('No se ha podido'), resultado }
}

/** La persona aprueba en el CRM algo que no se puede deshacer. */
export async function aprobar(user: AuthUser, puerto: number, id: string): Promise<{ ok: boolean; resultado?: string; error?: string }> {
  const p = await propio(user, id)
  if (!p || seDeshace(p)) return NO_ESTA
  const tomado = await advancePending(p.id, 0, 2, user.name, 'executing')
  if (!tomado) return NO_ESTA
  if (p.kind === 'destructive_sql') {
    const resultado = await executeConfirmedPending(p, tomado, p.chat_id, user.id)
    return { ok: !resultado.startsWith('No se ha podido'), resultado }
  }
  let r: Record<string, unknown>
  try {
    r = await llamarApi(user, puerto, p.payload as unknown as LlamadaApi)
  } catch (e) {
    r = { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
  const ok = r.ok === true
  const visible = taparSecretos(r)
  await resolvePending(p.id, ok ? 'done' : 'failed', visible)
  await audit({ chatId: p.chat_id, userId: user.id, agent: 'mcp-aprobado', tool: 'api_borrar', args: p.payload, ok, result: visible })
  return ok ? { ok, resultado: 'Hecho.' } : { ok, error: `El CRM ha respondido con un error: ${JSON.stringify(r.respuesta ?? r.error ?? r.estado_http).slice(0, 300)}` }
}

export async function rechazar(user: AuthUser, id: string): Promise<void> {
  const p = await propio(user, id)
  if (p) await resolvePending(p.id, 'cancelled', { by: user.name })
}
