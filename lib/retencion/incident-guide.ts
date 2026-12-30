import { AFECTACIONES, AFECTACION_INFO, incidentExample } from './incident-fields'

/** Guía en Markdown que se descarga desde «Conexión» y se da al developer (o a su IA). */
export function buildIncidentsMarkdown(input: {
  proyectoId: string
  proyectoName: string
  url: string
  token: string
}): string {
  const { proyectoId, proyectoName, url, token } = input
  const niveles = [...AFECTACIONES].reverse()
  return `# Incidencias Buffalo · ${proyectoName}

Cuando algo falle en producción, avisad a este webhook. Cada aviso dice **qué ha pasado, a qué afecta y cómo se puede arreglar**, además del error original. Todo queda guardado **solo en este proyecto**.

## 1. Conexión

Variables de entorno del servidor (nunca en el navegador):

\`\`\`
BUFFALO_INCIDENTS_WEBHOOK_URL=${url}
BUFFALO_INCIDENTS_WEBHOOK_TOKEN=${token}
BUFFALO_CLIENT_ID=${proyectoId}
\`\`\`

Petición:

\`\`\`
POST ${url}
Authorization: Bearer ${token}
Content-Type: application/json
\`\`\`

## 2. JSON que hay que enviar

\`\`\`json
${JSON.stringify(incidentExample(proyectoId), null, 2)}
\`\`\`

| Campo | ¿Obligatorio? | Qué va dentro |
|---|---|---|
| \`client_id\` | Sí | Siempre \`${proyectoId}\` (el id de este proyecto en el CRM) |
| \`error\` | Sí | El error **tal cual lo devuelve el sistema**: mensaje, código y traza. Sin traducir ni resumir |
| \`explicacion\` | Enviadlo siempre | Qué ha pasado, en español y con palabras que entienda alguien que no programa |
| \`posible_solucion\` | Enviadlo siempre | Qué se puede hacer para arreglarlo. Si no se sabe, por dónde empezar a mirar |
| \`afectacion\` | Enviadlo siempre | A cuánto afecta. Solo uno de los valores de la tabla de abajo |
| \`afectacion_detalle\` | Recomendado | A quién o a qué parte afecta y desde cuándo |

Si falta algún campo que no es obligatorio, la incidencia se guarda igual y la respuesta dice cuál falta en \`avisos\`.

## 3. Qué poner en \`afectacion\`

| Valor | Gravedad | Cuándo se usa |
|---|---|---|
${niveles.map((n) => `| \`${n}\` | ${AFECTACION_INFO[n].gravedad} · ${AFECTACION_INFO[n].nombre} | ${AFECTACION_INFO[n].cuando} |`).join('\n')}

Si dudáis entre dos, poned la más grave.

## 4. Cómo rellenarlo bien

- **\`error\`**: el original. Si ponéis fechas o identificadores vuestros dentro, cada envío parecerá un error distinto y avisará de nuevo. Van mejor en \`afectacion_detalle\`.
- **\`explicacion\`**: «No se pudo guardar la cita porque el calendario no respondió», no «ETIMEDOUT en el puerto 443».
- **\`posible_solucion\`**: algo que se pueda hacer. «Renovar la clave del calendario en EasyPanel», no «revisar el error».
- **Sin inventar**: si no se conoce la causa, decidlo («Causa sin confirmar»).
- **Sin datos personales ni claves**: nada de nombres, teléfonos, correos, DNI, contraseñas ni tokens, tampoco dentro de \`error\`. Para una conversación, enviad su identificador interno.

## 5. Ejemplo en TypeScript

Cada punto del código que puede fallar sabe qué estaba haciendo, así que es quien escribe la explicación, la solución y la afectación.

\`\`\`ts
type Incidencia = {
  explicacion: string
  posible_solucion: string
  afectacion: 'total' | 'parcial' | 'conversacion' | 'ninguna'
  afectacion_detalle?: string
}

export async function avisarIncidencia(err: unknown, datos: Incidencia): Promise<void> {
  // El error original: la traza si la hay; si no, lo que haya llegado
  const error = err instanceof Error ? err.stack || err.message : typeof err === 'string' ? err : JSON.stringify(err)
  try {
    const res = await fetch(process.env.BUFFALO_INCIDENTS_WEBHOOK_URL!, {
      method: 'POST',
      headers: {
        Authorization: \`Bearer \${process.env.BUFFALO_INCIDENTS_WEBHOOK_TOKEN}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ client_id: process.env.BUFFALO_CLIENT_ID, error: error || 'Error sin mensaje', ...datos }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) console.error('Buffalo no aceptó la incidencia', res.status, await res.text())
  } catch (e) {
    // Avisar nunca debe romper el sistema del cliente
    console.error('No se pudo avisar a Buffalo', e)
  }
}

// Uso
try {
  await guardarCita(cita)
} catch (err) {
  await avisarIncidencia(err, {
    explicacion: 'El asistente no pudo guardar la cita porque el calendario no respondió.',
    posible_solucion: 'Comprobar que el calendario funciona y que su clave no ha caducado.',
    afectacion: 'conversacion',
    afectacion_detalle: \`Conversación \${conversacionId}\`,
  })
  throw err
}
\`\`\`

Poned también un aviso general para los errores que nadie captura, con \`explicacion: 'Error no previsto. Causa sin confirmar.'\`.

## 6. Respuestas

| Código | Qué significa |
|---|---|
| \`201\` | Incidencia nueva guardada |
| \`200\` | Ya estaba abierta: se suma una vez más (\`duplicate: true\`) |
| \`400\` | Falta \`error\` o \`client_id\`, o el \`client_id\` no es válido |
| \`401\` | El token no es correcto |
| \`404\` | El \`client_id\` no corresponde a ningún proyecto |

\`\`\`json
{ "ok": true, "duplicate": false, "notified": true, "incident_id": "123", "occurrences": 1, "status": "open", "avisos": [] }
\`\`\`

\`avisos\` vacío significa que han llegado todos los campos.

## 7. Cuándo avisamos al equipo

- **Error nuevo**: siempre.
- **El mismo \`error\` y sigue abierto**: no se repite el aviso; se suman las veces y se guarda la última explicación y solución.
- **El mismo \`error\`, pero ahora afecta a más** (pasa a \`parcial\` o a \`total\`): se avisa otra vez.
- **Sigue abierto**: recordatorios hasta que alguien lo marque como solucionado en el CRM.
- **Vuelve después de solucionado**: cuenta como nuevo y avisa.

## 8. Antes de darlo por hecho

1. Enviad una prueba con \`"error": "[PRUEBA] Comprobación de la conexión"\` y \`"afectacion": "ninguna"\`.
2. Comprobad que responde \`201\` y que \`avisos\` está vacío.
3. Avisad a Buffalo para que la marque como solucionada.
`
}
