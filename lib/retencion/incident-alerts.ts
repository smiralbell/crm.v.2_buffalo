import { notify } from '@/lib/notifications/notify'
import { notifyProjectIncident } from '@/lib/notifications/team-events'
import { scheduleReminder } from '@/lib/notifications/reminders'
import { opsLink } from '@/lib/ops-alerts'
import { AFECTACION_INFO, incidentAlertText } from '@/lib/retencion/incident-fields'
import type { IncidentRow } from '@/lib/retencion/incidents'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function alertIncident(input: {
  proyectoId: string
  /** La empresa del cliente: así se le llama en el aviso */
  proyectoName: string
  proyectoTitulo: string
  incident: IncidentRow
  /** Ya estaba abierta y ahora afecta a más: se avisa otra vez, diciéndolo */
  escalated: boolean
}): Promise<void> {
  const { incident } = input
  // Quien filtra sus avisos por proyecto puede haber escrito la empresa o el título
  const proyecto = Array.from(new Set([input.proyectoName, input.proyectoTitulo])).join(' · ')
  const gravedad = incident.afectacion ? ` (${AFECTACION_INFO[incident.afectacion].gravedad.toLowerCase()})` : ''
  const title = `${input.escalated ? 'La incidencia empeora' : 'Incidencia'}${gravedad}: ${input.proyectoName}`
  const body = incidentAlertText({
    error: incident.error_text,
    explicacion: incident.explicacion,
    posibleSolucion: incident.posible_solucion,
    afectacion: incident.afectacion,
    afectacionDetalle: incident.afectacion_detalle,
  })
  const link = opsLink(`/retencion/proyectos/${input.proyectoId}?tab=incidencias`)
  // A los socios (según sus reglas) y a los developers del proyecto (solo lo suyo)
  await notify({
    event: 'incidencia_nueva',
    subject: title,
    text: `${body}\n\n${link}`,
    html: `<p>${esc(body).replace(/\n/g, '<br/>')}</p><p><a href="${link}">Abrir en el CRM</a></p>`,
    telegramHtml: `<b>${esc(title)}</b>\n${esc(body)}\n${link}`,
    url: `/retencion/proyectos/${input.proyectoId}?tab=incidencias`,
    urgent: true,
    data: { proyecto },
  })
  // Recordatorio para los socios: cada 2 días hasta que se resuelva
  await scheduleReminder({
    event: 'recordatorio_incidencia',
    entityType: 'incidencia',
    entityId: incident.id,
    title: `Incidencia sin resolver: ${input.proyectoName}`,
    url: `/retencion/proyectos/${input.proyectoId}?tab=incidencias`,
    everyHours: 48,
    userIds: null,
  }).catch((e) => console.warn('[avisos] recordatorio incidencia', e instanceof Error ? e.message : e))
  await notifyProjectIncident({
    proyectoId: input.proyectoId,
    proyectoName: input.proyectoName,
    proyectoFiltro: proyecto,
    incidentId: incident.id,
    subject: title,
    body,
    // Al empeorar es otro aviso: con la misma clave se descartaría por repetido
    dedupeKey: input.escalated ? `incidencia:${incident.id}:${incident.afectacion}` : `incidencia:${incident.id}`,
  })
}
