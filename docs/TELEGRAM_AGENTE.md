# Agente de Telegram del CRM

Los socios pueden hacer cualquier cosa del CRM desde Telegram: consultar, crear,
cambiar, configurar y borrar (con doble confirmación). El agente también manda
los avisos programados que le pidáis.

## Activar

1. En EasyPanel, en el servicio del CRM, añadir:
   - `TELEGRAM_AGENT=1`
   - (ya existen) `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_IDS`, `OPENROUTER_API_KEY`, `NEXT_PUBLIC_BASE_URL`
2. Reiniciar el servicio y abrir el CRM en el navegador: al arrancar, el bot se
   apunta solo a `{APP_BASE_URL}/api/webhooks/telegram` y crea sus tablas.
   - También se puede forzar logueado como admin: `POST /api/telegram/setup`
     (y `GET` para ver el estado).
3. Escribir `/ayuda` al bot.

> Si el mismo bot estaba conectado a n8n u otro sistema que lee sus mensajes
> (webhook o `getUpdates`), dejará de recibirlos: Telegram solo admite un
> receptor por bot. Los avisos que manda el CRM no se ven afectados.

## Quién tiene acceso

Solo quien recibe los avisos:

- Si `TELEGRAM_CHAT_IDS` es un grupo (ahora mismo, el grupo «BUFFALO»), sus
  miembros son los socios. El agente se lo pregunta a Telegram (con caché de
  10 min). Si alguien sale del grupo, pierde el acceso.
- Si son chats privados, esas personas.
- Más `TELEGRAM_AGENT_USER_IDS` si se definen.

Cualquier otra persona recibe «No tienes acceso» y su ID. Se puede hablar con el
agente por privado (primero hay que escribirle /start) o en el grupo, donde
contesta a todos los mensajes (`TELEGRAM_AGENT_GROUP_MODE=mencion` para que solo
conteste si le mencionan, le responden o es un comando).

> Para que el bot lea los mensajes normales del grupo hay que quitarle el modo
> privacidad: BotFather → /setprivacy → el bot → Disable, y luego sacar y volver
> a meter el bot en el grupo. Sin eso Telegram solo le entrega comandos y
> menciones. El acceso no se puede cambiar desde el
chat (a propósito): solo en las variables del servidor.

El webhook comprueba la cabecera secreta de Telegram (`TELEGRAM_WEBHOOK_SECRET`
o una derivada del token), así que nadie puede suplantar mensajes.

## Arquitectura

```mermaid
flowchart TD
  TG[Telegram socio] -->|webhook| WH[/api/webhooks/telegram/]
  WH --> H[handler: auth + voz/foto/archivo + cola por chat]
  H --> O[Orquestador LLM]
  O -->|delegar_subagentes en paralelo| S[Subagentes por módulo]
  O --> T[Herramientas]
  S --> T
  T --> DB[(Postgres CRM)]
  T --> SEC[Acciones secretaria: leads, tickets, tareas, Calendar, email]
  T -->|solicitar_borrado| P[(telegram_agent_pending)]
  P -->|botón 1 + botón 2| C[confirm.ts ejecuta el borrado]
  SCH[scheduler cada minuto] -->|avisos programados| O
```

| Archivo | Rol |
|---|---|
| `lib/telegram-agent/config.ts` | Activación, socios autorizados, modelos |
| `lib/telegram-agent/handler.ts` | Entrada de mensajes, comandos, entrega de respuestas |
| `lib/telegram-agent/agent.ts` | Orquestador y subagentes (prompts) |
| `lib/telegram-agent/modules.ts` | Los 8 módulos: tablas, herramientas y guía |
| `lib/telegram-agent/tools.ts` | Herramientas y auditoría de cada cambio |
| `lib/telegram-agent/db-tools.ts` | Acceso a la base de datos |
| `lib/telegram-agent/confirm.ts` | Doble confirmación de borrados |
| `lib/telegram-agent/scheduler.ts` | Webhook automático y avisos programados |

### Subagentes

`comercial`, `coldcalling`, `marketing`, `proyectos`, `finanzas`, `soporte`,
`agenda`, `sistema`. Cada uno tiene su prompt, las tablas de su área, sus
herramientas de alto nivel y acceso completo a la base de datos. El orquestador
puede lanzar hasta 6 a la vez.

## Doble confirmación de borrados

El modelo **nunca** borra. `solicitar_borrado` / `solicitar_sql_destructivo`
solo guardan la petición con un preview (filas que coinciden y una muestra).
Después el bot manda un mensaje con botones:

1. «Sí, eliminar» → el mensaje cambia a la confirmación final.
2. «ELIMINAR DEFINITIVAMENTE» → se ejecuta en una transacción.

- Escribir «sí» no sirve: hacen falta los dos botones.
- Caduca a los 15 minutos.
- Si al ejecutar coinciden más filas que en el preview, se aborta sin borrar.
- Cada paso es atómico en BD (dos pulsaciones a la vez no ejecutan dos veces).

## Configurar desde el chat

- Instrucciones permanentes: «a partir de ahora los importes siempre con IVA» →
  `telegram_agent_instructions` (opcionalmente solo para un módulo).
- Avisos: «recuérdame el viernes a las 10 llamar a X», «cada lunes a las 9
  mándame los cobros pendientes» (tipo tarea: el agente lo calcula y lo envía).
- Todo lo demás del CRM (usuarios, demos, pipelines, objetivos…) está en la base
  de datos y el agente lo puede cambiar.

## Comandos

`/ayuda` · `/nuevo` (olvida la conversación) · `/pendientes` · `/avisos` ·
`/instrucciones` · `/id`

## Registro

Cada cambio queda en `telegram_agent_audit` (quién, qué herramienta, argumentos
y resultado). Se le puede preguntar al agente «¿qué has cambiado hoy?».

## Preguntas sobre la vigilancia

El prompt del orquestador lleva una **memoria de vigilancia** (la última revisión de cada cliente), así que «¿y las dudosas cuáles son?» justo después del parte de la mañana se entiende sin repetir el cliente. Herramientas directas: `vigilancia_estado`, `vigilancia_casos`, `vigilancia_pdf` («informe» sin cliente manda el de todos) y `vigilancia_programa` (cuándo sale el parte: ver y cambiar). `vigilancia_estado` con un cliente contesta las cinco preguntas de la última semana (satisfacción, resolución, fricción, naturalidad y paso a una persona) y `vigilancia_casos` dice quiénes con los filtros `salen_peor`, `sin_resolver`, `friccion`, `roboticas` y `derivadas`. El subagente `vigilancia` tiene las dos de consulta y el MCP del cliente para leer una conversación entera. Detalle en `docs/RETENCION_CALIDAD.md`.

Para corregir lo mal marcado: «fallos PREICO» lista los casos numerados y «la 2 está bien porque…» los marca como correctos (`vigilancia_corregir`; con `accion: deshacer` vuelven atrás). Después ofrece escribir la excepción en la norma (`vigilancia_aclarar_norma`, solo con un sí). Los avisos programados no pueden usar estas dos.
