# Email outreach: Warmbly conectado al CRM

La pantalla **Marketing → Outbound → Email outreach** lee los datos de Warmbly ella sola (`lib/marketing/warmbly.ts`, API `https://mail-marketing.buffaloia.com/v1`, nuestro dominio de Warmbly; se puede cambiar con `WARMBLY_API_URL`): cada 2 horas y al pulsar el botón de actualizar. Ya no hace falta montar nada que mande datos al webhook.

## Conectar (una vez)
1. En Warmbly: **Settings → API keys → Create key**. Permisos de lectura: campañas, contactos, bandeja (unibox), analítica y buzones (emails). Sin IP fija ni caducidad, o renuévala antes de que caduque.
2. Servidor (EasyPanel → Environment): `WARMBLY_API_KEY=wmbly_…` y **Deploy**.
3. CRM: Outbound → Email outreach → botón de actualizar (flechas). La primera vez trae 60 días; después, los últimos 14 en cada pasada.

## Qué trae
- **Por campaña y día:** los correos enviados ese día con todo lo que han traído: respuestas por tipo (positiva, ahora no, negativa, fuera de oficina), rebotes y bajas. El paso 1 de la secuencia cuenta como «personas contactadas por primera vez» (`GET /analytics/campaigns/:id?from=día&to=día`).
- **Pasos de cada secuencia** con su asunto (`GET /analytics/campaigns/:id` y `GET /campaigns/:id/ab-variants`).
- **Buzones:** salud y envíos de hoy (`GET /analytics/accounts`).
- **Contactos de cada campaña** para que las reservas de Cal se atribuyan solas (`POST /contacts/search`).
- **Respuestas de la bandeja** para avisar de positivas sin contestar (`GET /unibox`). El tipo sale de la intención o las etiquetas de Warmbly.
- Nicho: de los nombres de campaña («Fincas …» → Administradores de fincas, «Inmobiliarias …» → Inmobiliarias).

## Webhook (alternativa antigua)
Lo de abajo sigue funcionando si algún día se prefiere empujar datos desde fuera en vez de que el CRM los pida.

## 1. Configuración

- Variable de entorno en el servidor: `WARMBLY_INGEST_SECRET`, una cadena aleatoria de **al menos 24 caracteres**. Sin ella, la dirección responde `503` y no acepta nada.
- Dirección: `POST https://crm.buffaloia.com/api/webhooks/warmbly`
- Cabeceras: `Authorization: Bearer <WARMBLY_INGEST_SECRET>` y `Content-Type: application/json`
- Respuesta: `200 {"ok":true,"saved":{...}}` · `400` si falta un dato (dice cuál) · `401` si la clave no coincide.
- **Se puede reenviar lo mismo sin duplicar:** cada bloque se guarda como «crear o actualizar» con su clave única. Lo más sencillo es un proceso que cada hora mande el día de hoy y el de ayer.
- Todos los bloques son opcionales; se puede mandar solo uno.

## 2. Qué mandar

```json
{
  "daily": [
    {
      "fecha": "2026-12-01",
      "campaign_id": "cmp_123",
      "campaign_name": "AF · Cataluña · v2",
      "nicho": "Administradores de fincas",
      "enviados": 60,
      "contactos_nuevos": 25,
      "respuestas": 3,
      "positivas": 1,
      "ahora_no": 1,
      "negativas": 0,
      "fuera_oficina": 1,
      "bajas": 0,
      "rebotes": 1,
      "quejas": 0
    }
  ],
  "steps": [
    { "campaign_id": "cmp_123", "paso": 1, "variante": "A", "asunto": "…", "enviados": 82, "respuestas": 4, "positivas": 3, "rebotes": 2 }
  ],
  "mailboxes": [
    { "email": "ventas1@dominio.es", "estado": "sano", "enviados_hoy": 24, "limite_dia": 30, "warmup_reply_rate": 41 }
  ],
  "contacts": [
    { "email": "laura@empresa.es", "campaign_id": "cmp_123", "nicho": "Administradores de fincas", "personal": true, "added_at": "2026-12-01T09:12:00Z" }
  ],
  "replies": [
    {
      "id": "msg_987",
      "email": "laura@empresa.es",
      "campaign_id": "cmp_123",
      "tipo": "positiva",
      "recibida_at": "2026-12-01T10:03:00Z",
      "contestada_at": null,
      "nombre": "Laura",
      "empresa": "Fincas Ejemplo"
    }
  ]
}
```

| Bloque | Clave única | Qué es |
|---|---|---|
| `daily` | `fecha` + `campaign_id` | Totales **de ese día** por campaña (no acumulados). `contactos_nuevos` = personas distintas que reciben su primer email ese día |
| `steps` | `campaign_id` + `paso` + `variante` | Totales acumulados por email de la secuencia y versión A/B |
| `mailboxes` | `email` | Foto actual de cada buzón. `estado`: `sano`, `aviso` o `mal` |
| `contacts` | `email` | Quién está en cada campaña. **Sirve para atribuir solas las reservas de Cal** |
| `replies` | `id` | Cada respuesta. `tipo`: `positiva`, `ahora_no`, `negativa`, `fuera_oficina`, `baja` u `otra`. Mandar otra vez con `contestada_at` cuando la contestemos |

- **Nicho:** si no se manda, se deduce del nombre de la campaña (`AF`/«fincas» → Administradores de fincas; `INM`/«inmobiliaria» → Inmobiliarias). Mejor nombrar las campañas empezando por `AF ·` o `INM ·`.
- **`personal`:** si no se manda, el CRM lo deduce (info@, oficina@, contacto@… cuentan como genéricos).
- **Aperturas y clics:** no se mandan ni se usan (Apple y los filtros las inflan).

## 3. De dónde lo sacamos en Warmbly

Con su API (`/v1`, clave en Settings) o el SDK de JS:
- `GET /campaigns` y las estadísticas de cada campaña: `sent`, `replied`, `positive`, `bounced`, `unsubscribed`. Para `daily` hace falta el dato **por día**: si la API solo da acumulados, guardar el total del día anterior y mandar la diferencia.
- `GET /campaigns/:id/ab-analysis` → `steps`.
- Estado de los buzones (`health_state`) → `mailboxes`: `healthy` → `sano`; con avisos → `aviso`; pausado o con problemas → `mal`.
- Evento `email.replied` (Integrations → event subscriptions) → `replies`, usando la clasificación de intención de Warmbly para `tipo`.
- Contactos de cada campaña → `contacts`.

## 4. Qué hace el CRM con esto

- **Reuniones:** cuenta las reservas de Cal del mes que vienen del canal email. Son email si el lead tiene el canal email (automático o confirmado en «Cómo nos conoció»), **o si quien reserva está en `contacts`**: en ese caso se atribuye sola a su campaña.
- **Propuestas y clientes:** salen del embudo de Marketing (pipeline de ventas).
- **Costes:** los de «Costes» (Evaboot, dominios, buzones). Ya no hay estimación de 500 €: si no se apunta nada, el coste es 0 y la pantalla avisa.
- **Avisos:** positivas sin contestar más de 24 h, rebotes altos, buzones con avisos, pocos emails de persona y reuniones atribuidas solas.

## 5. Tablas (nuevas)

`email_outreach_daily`, `email_outreach_steps`, `email_outreach_mailboxes`, `email_outreach_contacts`, `email_outreach_replies`, `email_outreach_sync`, `email_outreach_goals`. SQL en `prisma/CREATE_EMAIL_OUTREACH.sql`. No tocan nada existente.

## 6. Probar

```bash
curl -X POST "$CRM/api/webhooks/warmbly" \
  -H "Authorization: Bearer $WARMBLY_INGEST_SECRET" -H "Content-Type: application/json" \
  -d '{"daily":[{"fecha":"2026-12-01","campaign_id":"prueba","campaign_name":"AF · prueba","enviados":1,"contactos_nuevos":1,"respuestas":0,"positivas":0,"bajas":0,"rebotes":0}]}'
```

Después se puede borrar la prueba con `DELETE FROM email_outreach_daily WHERE campaign_id = 'prueba';`.
