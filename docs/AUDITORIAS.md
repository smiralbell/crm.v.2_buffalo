# Auditorías con clientes

Leads → **Auditorías** (`/leads/auditorias`). Todo lo de una reunión con un cliente en un solo sitio.

## 1. Preauditoría (antes)

1. Cada 5 minutos el CRM mira las reuniones de los próximos 30 días en Google Calendar (cuenta de la agencia), Cal.com y cold calling. Las reconoce **por el correo del lead** (el principal o uno adicional); coincidir en la hora no basta. Los leads con proyecto ya son clientes y no se registran solos.
2. Si es la **primera** reunión con ese lead, se investiga sola: lo que hay en el CRM, su web y lo público de internet. El resultado son 4 párrafos como mucho, el detalle por áreas (cada dato, «confirmado» con su fuente o «deducido»), las fuentes y lo que conviene preguntar.
3. **30 minutos antes** sale un WhatsApp a los socios (aviso `preauditoria_reunion`; salta las horas de silencio). Si la investigación no ha terminado, espera hasta 10 minutos antes y sale con lo que haya.
4. En la ficha del lead hay una alerta con el resumen: se puede cerrar y desaparece sola al acabar la reunión. También queda como nota en su historial.

Código: `lib/auditoria/` (`detectar.ts`, `preauditoria.ts`, `planificador.ts`, `store.ts`). El planificador es el de los avisos (`lib/notifications/notify.ts`), que arranca cuando alguien abre el CRM después de un despliegue.

### LinkedIn

LinkedIn prohíbe leer sus páginas con programas (condiciones de uso, 8.2) y su API oficial no da perfiles ajenos. Por eso el CRM **nunca abre linkedin.com**: usa lo que publican los buscadores y, si alguien pega el texto del perfil en la sala, lo tiene en cuenta.

## 2. En directo (durante)

**Videollamada.** El servidor pregunta a Fireflies cada 45 segundos (cada 20 con la sala abierta) qué reuniones tiene activas, reconoce la nuestra por la sala del enlace y se conecta a su [Realtime API](https://docs.fireflies.ai/realtime-api/overview) (en beta). La transcripción se guarda aunque nadie tenga la sala abierta. Si Fireflies no está en la llamada, se le puede invitar desde la sala o grabar la pestaña (con su sonido y el micrófono).

**Presencial.** Se graba desde el navegador y Soniox transcribe en directo, con catalán y castellano mezclados y separando a las personas. Se puede pausar, seguir y hacer varias grabaciones; no hay límite de duración (cada 4 horas se abre sola otra grabación). Con el móvil, la pantalla tiene que estar encendida: el CRM impide que se apague sola, pero si se bloquea a mano deja de grabar.

**No se pierde nada.** Cada 5 segundos de audio se escriben primero en el navegador (IndexedDB) y se borran de ahí solo cuando el servidor confirma. Si se corta internet, se sigue grabando; si se cierra la pestaña, lo pendiente se manda al volver a abrir la sala. Los tramos que no se pudieron transcribir en directo se transcriben después desde el audio guardado, sin intervenir.

**Personas.** Soniox numera a quien habla («Persona 1»). Tras un corte de conexión vuelve a numerar, así que el CRM añade una letra («Persona 1b») para no mezclar a dos personas distintas.

**Lo corregido a mano** en la transcripción no lo cambia ninguna transcripción posterior.

El audio se guarda en la base de datos (`auditoria_audio`), unos 15 MB por hora. Se puede borrar desde la sala sin perder la transcripción. **Hay que avisar al cliente de que se graba.**

Código: `fireflies-vivo.ts` (conexión en el servidor), `soniox.ts`, `segmentos.ts` y `segmentos-store.ts`, `grabaciones.ts`; en el navegador, `components/auditorias/grabar/`.

## 3. El asistente en directo

El servidor lee lo nuevo de la transcripción cada 15-40 segundos (según lo que se haya dicho) y propone cambios en la ficha. También lo hace con la sala cerrada. Unas reglas fijas (`lib/auditoria/ficha.ts`, con tests) deciden qué se acepta:

- Un dato sin un fragmento real de la transcripción no entra.
- Lo que una persona corrige, quita, responde o descarta no lo cambia la IA.
- Un requisito solo se da por confirmado si se señala dónde se ha dicho.

**Preguntas.** Se ven 3 como mucho, en este orden: lo que puede bloquear el proyecto, lo que no cuadra y lo que falta para presupuestar. Al responderse desaparecen y entra la siguiente.

**Información recogida** = requisitos confirmados ÷ requisitos que se aplican (16 de 20 = 80 %). La lista común está en `lib/auditoria/requisitos.ts`, repartida en 10 áreas, y crece según el tipo de proyecto. **Viabilidad técnica** va aparte: conexiones probadas o documentadas ÷ conexiones necesarias.

Código: `analizar.ts` (la llamada a la IA), `ficha.ts` (reglas), `ficha-store.ts` (guardado con versiones), `requisitos.ts`.

### Configuración

| Variable | Para qué |
|---|---|
| `OPENROUTER_API_KEY` | La investigación. La cuenta tiene que poder usar las herramientas `web_search` y `web_fetch` de OpenRouter; si no, se hace solo con el CRM y la web, y se avisa en pantalla |
| `AUDITORIA_MODEL` | Opcional. Modelo de la investigación (por defecto, `OPENROUTER_MODEL_HEAVY`) |
| `FIREFLIES_API_KEY` | Con permiso `realtime.read` para la transcripción en directo |
| `FIREFLIES_LIVE_EMAILS` | Opcional. Correos del equipo cuyas reuniones se miran; exige que la clave sea de un administrador de Fireflies |
| `SONIOX_API_KEY` | Transcribir lo que se graba desde el CRM. Sin ella se graba igual, pero no se transcribe |
| `SONIOX_REGION` | Opcional. `eu` si el proyecto de Soniox está en la Unión Europea |
| `AUDITORIA_LIVE_MODEL` | Opcional. Modelo de la ficha en directo; conviene uno rápido |
| Google Calendar conectado con la cuenta de la agencia | Detectar las reuniones |
| `WHATSAPP_AGENT`, `WHATSAPP_AGENT_NUMBERS`, `EVOLUTION_*` | El aviso de 30 minutos antes |

Tablas: `prisma/CREATE_AUDITORIAS.sql` (se crean solas).
