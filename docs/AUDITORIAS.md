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

## 4. Investigar API

Se empieza por el nombre del programa y lo que hay que poder hacer, o por una frase de la conversación (menú «…» del fragmento → «Investigar API»). Tarda entre 1 y 5 minutos y sigue aunque se cierre la pantalla. El resultado queda en la **biblioteca** (`/leads/apis`), sirve para todos los clientes y se vuelve a comprobar si tiene más de 90 días o se piden operaciones nuevas. Se guardan las 5 versiones anteriores.

Reglas de evidencia (`lib/auditoria/apis.ts`, con tests):

| Estado | Qué hace falta |
|---|---|
| 🟢 Probado | Lo marca una persona. La IA no puede |
| 🔵 Documentado | Un enlace que abre y lo dice |
| 🟠 Incierto | Todo lo que no se puede demostrar |
| 🔴 Bloqueado | Un enlace que dice que no se puede |

- El servidor abre cada enlace: si no existe se quita, y lo que se apoyaba en él baja a «Incierto». Si la web no deja entrar a programas, queda «sin comprobar».
- Sin documentación, la API queda como **no localizada**. Nunca se dice que no existe.
- El correo al fabricante es un borrador: se revisa, se copia o se abre en el correo propio. El CRM no lo envía.

## 5. Evaluar viabilidad

Se parte de una frase de la conversación, de una pregunta que puede bloquear el proyecto o de una duda escrita. En un par de minutos devuelve entre 2 y 4 alternativas con cómo funcionaría, tecnología, complejidad, fiabilidad **estimada** (y en qué se basa), mantenimiento, ventajas, limitaciones, qué pedir al cliente y qué probar, y dice cuál conviene y por qué.

Lee: el problema, la preauditoría, la ficha, la conversación, las APIs investigadas, lo ya evaluado, la tecnología propia (`lib/auditoria/buffalo-tech.ts`: se actualiza a mano cuando haya algo nuevo) y los proyectos de Buffalo, sin importes.

- El color de cada conexión sale de lo investigado, no de la IA, y cambia solo si después se investiga.
- Solo se citan proyectos que existen.
- «Elegir esta» deja la decisión apuntada en el historial del lead y pasa al cierre.

## 6. Cierre (después)

Al terminar la reunión (botón, Fireflies o 20 minutos sin que se diga nada pasada su hora) el acta se escribe sola en uno o dos minutos, cuando la ficha está al día y no queda audio por transcribir. Si eso se atasca, a los 30 minutos se cierra con lo que haya. Si después llega la transcripción definitiva y nadie ha tocado el acta, se rehace; si la han editado, se avisa y se actualiza con un botón.

- **Acta**: resumen y 17 apartados, todos editables (una línea por punto). Cada punto lleva a lo que se dijo. Participantes, investigaciones, alternativas y viabilidad salen de los datos guardados, no de lo que redacte la IA.
- **Seguimiento**: un único sitio con lo que hay que pedir al cliente (se copia o se abre en el correo propio; el CRM no lo envía) y las dudas técnicas, siempre con responsable y acción.
- Al reescribirla se conserva lo editado, no vuelve lo quitado y se puede recuperar la versión anterior.

El estado se calcula cada vez (`clasificar` en `lib/auditoria/cierre.ts`, con tests), así que cambia solo al marcar algo como recibido o al investigar una API:

| Estado | Cuándo |
|---|---|
| 🔴 Reformular | Una conexión necesaria está bloqueada y no se ha elegido otro camino, o lo hablado no se sostiene |
| 🟠 Investigación o prueba técnica | Queda una conexión sin confirmar o una duda técnica abierta |
| 🟡 Información del cliente | Falta algo imprescindible suyo, o se sabe menos del 60 % de lo necesario |
| 🟢 Para presupuestar | Nada de lo anterior |

Se puede fijar a mano. El acta queda en el historial del lead y se actualiza con cada cambio.

### Configuración

| Variable | Para qué |
|---|---|
| `OPENROUTER_API_KEY` | Las investigaciones (también las de APIs, que sin búsqueda en internet no se hacen). La cuenta tiene que poder usar las herramientas `web_search` y `web_fetch` de OpenRouter; si no, se hace solo con el CRM y la web, y se avisa en pantalla |
| `AUDITORIA_MODEL` | Opcional. Modelo de la investigación (por defecto, `OPENROUTER_MODEL_HEAVY`) |
| `FIREFLIES_API_KEY` | Con permiso `realtime.read` para la transcripción en directo |
| `FIREFLIES_LIVE_EMAILS` | Opcional. Correos del equipo cuyas reuniones se miran; exige que la clave sea de un administrador de Fireflies |
| `SONIOX_API_KEY` | Transcribir lo que se graba desde el CRM. Sin ella se graba igual, pero no se transcribe |
| `SONIOX_REGION` | Opcional. `eu` si el proyecto de Soniox está en la Unión Europea |
| `AUDITORIA_LIVE_MODEL` | Opcional. Modelo de la ficha en directo; conviene uno rápido |
| Google Calendar conectado con la cuenta de la agencia | Detectar las reuniones |
| `WHATSAPP_AGENT`, `WHATSAPP_AGENT_NUMBERS`, `EVOLUTION_*` | El aviso de 30 minutos antes |

Tablas: `prisma/CREATE_AUDITORIAS.sql` (se crean solas).
