# Retención · Calidad de los agentes

Pestaña **Sistema** de cada proyecto de retención. En la barra de flujos, antes de «Informe del sistema» y de los flujos propios, hay cuatro fijos:

| Flujo | Qué hace | Cuándo se ejecuta |
|---|---|---|
| **Cerebro** | Una araña lee CRM, repositorio y MCP enteros y construye el mapa del sistema | A mano (se puede parar) |
| **Pruebas de cambios** | Convierte cada mejora hecha en una norma que espera aprobación | Al instante (manual), al pasar una tarea a Hecha, o cada cierto tiempo (repositorio) |
| **Conversaciones reales** | Revisa las conversaciones y llamadas reales contra las normas | A mano, cada día, cada semana o cada mes |
| **Mejoras** | Busca dónde se pierden leads y propone mejoras para superar las expectativas del cliente | A mano, cada día, cada semana o cada mes |

Los tres últimos terminan en un nodo **WhatsApp**, donde se activan y se eligen los móviles (con prefijo de país). Sale desde el número de WhatsApp del CRM (Evolution API, el mismo que el agente y los flujos de Sistema).

La primera vez sale un tutorial que guía paso a paso: fuentes → rastreo → cerebro listo → flujo de cambios. Se puede volver a abrir con **Tutorial**.

## Cerebro

Fases y peso en el progreso: CRM 5 %, repositorio 30 %, MCP 15 %, IA 50 %. Una fuente que falta se salta y no bloquea el resto.

- **Repositorio:** con `GITHUB_TOKEN` sale un desplegable con los repositorios y sus ramas. El token es uno para todo el CRM, de la cuenta de GitHub (Settings → Developer settings → Fine-grained tokens), con acceso a todos los repositorios y permiso **Contents: Read-only**. Va en las variables de Dokploy. Sin token se escribe `org/repo`, o una carpeta local con el CRM en local (o `QA_LOCAL_REPOS=1`). Por defecto usa el `repo_url` de Gestión de proyecto. Se lee todo lo útil (documentación, prompts, agentes, rutas y código), sin tests, dependencias ni binarios, hasta 2,5 millones de caracteres y 120.000 por archivo.
- **MCP:** los conectores conectados de la pestaña MCP. Lista sus herramientas, llama a las que describen el sistema sin argumentos (resumen, agentes, documentación) y después a las de detalle con los identificadores que devolvieron (por ejemplo el prompt de cada agente de voz). Nunca llama a herramientas de leads, conversaciones, llamadas o clientes.
- **Voz:** no hace falta la clave de Retell. El prompt de voz se lee del repositorio o del MCP del proyecto, si lo expone.
- **Parar:** el botón «Parar» (arriba, en la Araña o en el tutorial) detiene el rastreo en segundos. El cerebro anterior se queda como estaba.

### Cómo lee la IA sin perder información

1. **Extraer:** las fuentes se parten en trozos de 140.000 caracteres y cada trozo se lee entero. De cada uno salen los hechos con su detalle completo: condiciones, excepciones, horarios, límites, destinatarios y textos fijos.
2. **Juntar:** los hechos se fusionan sin IA. Lo repetido se une y el detalle se suma, sin recortarlo. La IA solo escribe el resumen, la identidad, los objetivos y los huecos, y consolida las normas. Si no consolida, se quedan todas las candidatas.
3. **Guardar:** el cerebro guarda el detalle completo de cada entrada, agente, herramienta, flujo, modelo, integración, modo y conocimiento. También guarda los hechos sin fusionar (`facts`) y el texto de todo lo leído (`retencion_qa_docs`, solo la última versión) para los siguientes flujos.

En pantalla sale primero el resumen. Debajo, «Todo el sistema» despliega cada apartado y cada elemento con su detalle y sus fuentes, y «Lo leído» lista los documentos guardados.

### Modelo y coste

- Por defecto, `anthropic/claude-haiku-5.5`: barato, bueno en español y con contexto largo. Se cambia con `QA_BRAIN_MODEL` (también lo usan el flujo de cambios y los informes).
- Antes de lanzar, la Araña muestra el **coste estimado**: tamaño de lo que se leerá, número de trozos y precio del modelo según OpenRouter. Al terminar guarda el **coste real**, que devuelve OpenRouter, junto con los tokens y las llamadas. Los informes también guardan su coste real.
- Referencia con Haiku 5.5: PREICO entero (157 archivos, 1,9 M caracteres, 14 trozos) ≈ 0,10 $; Vicente ≈ 0,03 $.

**Qué se lee del repositorio:** todos los archivos de texto (código, documentación, configuración, scripts, esquemas), de más a menos útil. Solo se saltan imágenes, binarios, dependencias, compilados, bloqueos y tests. El nodo dice cuántos se saltaron y por qué.

**Rastreo incremental (por defecto):** si ya hay cerebro, «Volver a rastrear» lee solo lo nuevo desde la última versión:
- **Repositorio:** compara el último commit leído con el actual y lee solo los archivos que cambiaron (y una lista de los commits nuevos). Si cambia el repositorio o la rama, o no se puede comparar, se lee entero.
- **CRM y MCP:** se guarda una huella de cada bloque; solo va a la IA lo que tiene otro contenido.
- Lo que el cerebro sabía de un archivo o bloque que cambió o se borró se quita antes de juntar, para no dejar información vieja. Lo demás se conserva.
- Si no hay nada nuevo, termina sin gastar IA y el cerebro sigue en la misma versión.
- «Rastreo completo» (en la hoja de la Araña) lo vuelve a leer todo desde cero.
- El estado se guarda en `retencion_qa_brain.spider_state` (repositorio y rama, último commit y huellas).

El rastreo corre en segundo plano y guarda el progreso. Si no avanza en 10 minutos (reinicio del servidor), se marca como interrumpido. Un trozo que falla dos veces se salta y queda anotado en los huecos del cerebro.

Las normas propuestas por el cerebro van a la bandeja del flujo de cambios.

## Flujo de normas (Sistema → Cerebro, segunda fila)

Mapa: **A mano** y **Desde tareas** → **Filtro** → **Normas** y **Referencias**.

- **A mano:** texto libre (normas del cliente, registros de cambios, notas). Se guarda tal cual.
- **Desde tareas:** se eligen tareas del proyecto (`project_dev_tasks`) y se guarda una copia de su texto; volver a añadirla la actualiza.
- **Filtro:** primero sin IA (quita lo vacío y lo repetido aunque cambien tildes o mayúsculas, recorta lo enorme y aplica un tope total) y después con IA: extrae los puntos, une los que dicen lo mismo, los compara con las normas activas y separa normas (se comprueban leyendo una conversación), referencias (contexto del sistema que no se ve en una conversación) y lo que sobra. Al pulsar el nodo se ve exactamente lo que leerá la IA. El coste sale en directo y se puede parar. La hoja enseña los tres pasos (filtro sin IA, sacar los puntos, unir y comparar) con su estado y lo que hizo cada uno. Los trozos son de 12 mil caracteres para que la respuesta no se corte; la respuesta se lee aunque llegue con texto alrededor o cortada (se rescatan los puntos completos), un trozo sin respuesta válida se reintenta una vez y, si sigue fallando, se salta y se avisa. Si la unión falla, se muestran los puntos sin unir en vez de perderlo todo.
- **Normas:** cada punto aprobado entra como norma activa (o sustituye a otra). Nada cuenta sin aprobación.
- **Referencias:** se pasan al auditor al revisar cada conversación, separadas de las normas.

Tablas: `retencion_norma_fuentes`, `retencion_norma_unif`, `retencion_norma_refs`. API: `/api/retencion/proyectos/[id]/normas-fuentes`.

## Vigilancia: contactos, informe y preguntas por WhatsApp

- **Contactos y cifras:** «contactos» son personas con actividad en el periodo; «revisados» son las que se pudieron leer y comprobar. Además se cuentan conversaciones, mensajes y llamadas. Los tickets que se muestran son los que están sin resolver en ese momento, con el mismo criterio que la pestaña Tickets.
- **Datos personales:** de cada contacto se guardan nombre, teléfono, DNI y correo (de la ficha del MCP del cliente) y cada norma incumplida o en duda con su porqué y su cita. Es información interna: la API solo los devuelve a administradores (`lib/retencion/vigilancia/privacidad.ts` los quita para el resto), el PDF del día solo lo abren ellos y el parte de WhatsApp nunca los lleva. El informe semanal va sin nombres.
- **Informe PDF:** `components/retencion/VigilanciaPDF.tsx`, con el diseño del kit de documentos Buffalo (portada, secciones numeradas, una ficha por caso y tabla de todos los contactos). Para verlo con datos inventados: `PDF_OUT=carpeta npx vitest run lib/retencion/vigilancia/pdf.test.ts`.
- **Preguntas de los socios (WhatsApp o Telegram):** el agente lleva en su memoria la última revisión de cada cliente y tiene `vigilancia_estado` (semáforo e historial), `vigilancia_casos` (quién incumple o deja dudas y por qué; o la historia de una persona) y `vigilancia_pdf`. Para leer una conversación entera delega en el subagente de vigilancia, que usa el MCP del cliente. El agente del equipo no tiene estas herramientas.

## Vigilancia: las cinco preguntas sobre la experiencia

Se contestan en la misma lectura que las normas, pero no cambian el semáforo. Lógica y límites en `lib/retencion/vigilancia/experiencia.ts` (`preguntas`, `LIMITES`).

| Pregunta | Cómo se mide | Aviso |
|---|---|---|
| ¿Sale más contento de lo que entró? | Satisfacción con la atención de -1 a 1 al principio y al final; cuenta la diferencia (0,2 o más es salir mejor o peor) | La media de la semana baja 0,05 o más, o más del 15 % sale peor |
| ¿Consiguió lo que vino a buscar? | Sí, a medias o no, por motivo (cita, precio, su caso, consulta nueva…) | Menos del 70 % resuelto del todo |
| ¿Le costó? | Repite, no le entienden, pide una persona por frustración, cuelga; más las señales del registro del cliente (`buscar_eventos` con `evento=friction`, `senales.ts`) | El % de conversaciones con fricción sube más de un 30 % |
| ¿Suena a persona? | Nota de 1 a 5 con el motivo (frases de robot, respuestas largas, repeticiones, tono frío) | Media por debajo de 3,5 |
| ¿Cuántas acaban en el equipo y por qué? | Derivaciones, mensajes del equipo (la IA se apaga) y llamadas transferidas; separa «lo pedía el proceso», «la IA no supo» y «el equipo entró por su cuenta» | Sube la parte de «la IA no supo» |

- **Todo categorizado:** en cada pregunta los grupos suman las conversaciones analizadas. Quien no escribió ni habló (solo recibió un recordatorio o una plantilla) va en «no contestó» y no cuenta en los porcentajes sobre la persona; si la IA deja algo sin clasificar se le vuelve a pedir, y si aun así falta sale como «sin clasificar».
- **Ninguna sin revisar:** lo que falla se reintenta en dos rondas. Los teléfonos que el MCP dice que no existen (avisos vacíos de WhatsApp) no son conversaciones: se cuentan aparte. El día se revisa siempre entero, y una revisión lanzada a media jornada se repite a las 05:30 del día siguiente.
- Los avisos que comparan usan los últimos 7 días revisados frente a los 7 anteriores. Salen en la pantalla, en el informe semanal, en su PDF y en el parte de WhatsApp de cada mañana.
- **Parte de WhatsApp (08:30):** por cada cliente, la línea de las normas y debajo las cinco respuestas del día revisado (`parteExperiencia`); la que esté en aviso con los últimos 7 días va marcada con ⚠️ y el motivo. Si un socio tiene ese aviso en formato corto, en resumen o en horas de silencio, le llega recortado.
- Lo que se sabe sin IA (equipo, transferencias y registro) no depende del modelo. Las señales del registro solo existen si el MCP del cliente tiene `buscar_eventos`.
- Las revisiones anteriores a este cambio no tienen satisfacción numérica, motivos ni señales: hay que volver a revisar el día.

## Vigilancia: progreso, recuento y WhatsApp

- **Progreso en directo:** una revisión (o una prueba) pasa por cuatro pasos y los nodos se encienden en orden: conectar con el MCP → contar conversaciones (con lo encontrado y la página por la que va) → leer una a una (con porcentaje) → calcular el estado. Arriba sale el porcentaje total y lo que hace en ese momento. En las pruebas, «Semana» y «WhatsApp» se quedan apagados: no se envía nada.
- **Cómo se detecta el recuento:** la IA recibe las herramientas del MCP (con su descripción entera) y lo que sabe el cerebro del sistema. Busca cualquier forma de saber quién tuvo actividad en un día, aunque no se llame «listar_conversaciones»: por ejemplo, los logs por contacto y día (`listar_logs(fecha)` → `<teléfono>_DD-MM-AAAA.log`). Con `por_dia` la herramienta se llama una vez por cada día del periodo (`{fecha}` / `{fecha_dma}`), `id_pattern` saca el teléfono del nombre (el log general y el de correos se descartan) y el detalle (`ver_conversaciones(telefono)`) se lee con `detail_args` y, si viene en varias páginas, hasta 5 páginas. Si hay un listado exacto, se descartan las aproximaciones. Al detectar, además de la lista se **abre de verdad la primera conversación**; si no se puede abrir, la IA corrige el mapa una vez con el error real y, si sigue fallando, se avisa. Con `detail_follow`, lo que el detalle solo resume (p. ej. las llamadas, que `ver_conversaciones` trae sin transcripción) se abre entero (`ver_llamada`), hasta 5 por contacto y solo desde el día de la actividad.
- **Límite de peticiones del MCP:** cada llamada abría antes una conexión nueva (iniciar, listar herramientas, llamar, cerrar: unas 4 peticiones) y, si el MCP respondía «Too many requests», se rendía. Ahora (`lib/retencion/mcp/client.ts`):
  - ante «Too many requests» / 429 espera y reintenta (2, 5, 10, 20 y 30 s) y, si sigue, dice «el MCP sigue limitando las peticiones» en vez de romper; `inspectMcp` también;
  - la separación entre llamadas al mismo MCP sube sola cuando él pide calma y baja cuando todo va bien;
  - la vigilancia reutiliza una sola conexión (`reuse`; la comprobación de solo lectura se renueva cada minuto). El resto de usos (agentes, flujos, cerebro) siguen comprobando en cada llamada.
- **Se lee solo lo del día:** con un listado por actividad, el detalle de un contacto trae todo su historial. Se lee desde las últimas páginas hacia atrás y se descarta lo anterior al día (mensajes, llamadas y conversaciones de otros días), como mucho 5 páginas. En una prueba o un rango largo se recorren los 31 días más recientes y se para en cuanto se reúnen las conversaciones pedidas.
- **Tests:** `rate-limit.test.ts` y `census-flow.test.ts` levantan un MCP falso que imita a PREICO (`test-preico-server.ts`: logs por día, historial paginado, llamadas, y límites de peticiones a petición) y prueban la detección, el recuento día a día con límites a mitad de camino y la lectura de una conversación.
- **Mapa:** Normas → Disparador → Recuento → Revisión → Estado del día, que se bifurca en **WhatsApp** (cada mañana) y **Semana y mejoras** (los lunes).
- **Historial:** botón arriba con todas las revisiones (automáticas y a mano), las pruebas y los informes de la semana: estado, leídas, incumplimientos, coste, modelo, duración y error si falló. Se filtra por tipo y cada fila abre su detalle. Los mapas de una versión anterior de la detección (`MAP_VERSION`) se vuelven a detectar solos en la siguiente revisión.
- **Recuento aproximado:** si el MCP del cliente no tiene una lista por fecha de actividad (solo, por ejemplo, leads por fecha de alta), se cuenta por ese camino y se marca como aproximado: alguna conversación puede quedarse fuera y el día sale como mucho en naranja. Para que sea exacto, el MCP necesita `listar_conversaciones(desde, hasta, pagina, por_pagina)` y `listar_llamadas(...)` filtradas por la fecha del último mensaje o de la llamada. Las fechas se pueden pasar como `{desde_dma}`/`{hasta_dma}` (DD-MM-AAAA) a los MCP que las piden así.
- **WhatsApp:** en el nodo WhatsApp de cada cliente se elige a quién llega el parte de las 8:30: a los socios (en su mensaje con todos los clientes; activado por defecto) y/o a otros números, que reciben solo la línea de ese cliente. «Mandar el último parte ahora» lo prueba. Pedir el PDF («informe <cliente>») solo funciona desde el móvil de un socio o del equipo. Columnas `retencion_vig_config.wa_socios` y `wa_numeros` (`prisma/CREATE_RETENCION_VIGILANCIA.sql`).

## Pruebas de cambios

Tres entradas, combinables, cada una con su disparador:

| Entrada | Disparador |
|---|---|
| **Manual** | Al enviar la mejora escrita |
| **Tareas** | Cuando una tarea del proyecto pasa a **Hecha** (el planificador lo mira cada minuto). Se leen título, descripción y subtareas. Las tareas hechas antes de activarlo no cuentan |
| **Repositorio** | Cada hora, 6 h, 12 h, día o semana: compara los commits nuevos. La primera vez solo toma la referencia |

Cada propuesta dice si es una norma nueva, modifica otra, ya existe o no es una norma, y con cuál choca. Al aprobar, la norma se registra con un código (`PREICO-001`…); si modifica otra, la anterior queda sustituida. Las pruebas de cada norma son la siguiente fase.

**WhatsApp:** cuando entra en la bandeja algo que revisar (norma nueva, modificación o choque), llega un aviso con la lista y el enlace al proyecto. Lo que no es norma o ya existe no avisa.

## Informes: conversaciones reales y mejoras

Mapa: Disparador → MCP → Normas y cerebro → IA → Informe → WhatsApp.

- **Disparador:** solo a mano, cada día, cada semana o cada mes. Cada informe mira desde el anterior; el primero, el último periodo.
- **MCP:** imprescindible, porque las conversaciones se leen por él (solo lectura).
- **IA:** recibe el cerebro, los objetivos del cliente y las normas activas. Lista las conversaciones y llamadas del periodo, lee enteras hasta 40 (primero las que acabaron mal o no llegaron al objetivo) y escribe el informe. Nunca pone nombres, teléfonos, correos ni DNI: cita cada conversación por su id y su fecha. Tiene un tope de lectura por ejecución; lo que queda fuera se apunta en «Límites».
- **Conversaciones reales:** incumplimientos por norma y gravedad, casos dudosos, lo que funciona, métricas (revisadas, con incumplimientos, nota media de calidad) y límites.
- **Mejoras:** propuestas con impacto y esfuerzo, apoyadas en conversaciones reales. Las que son reglas de comportamiento entran en la bandeja del flujo de cambios (origen «Mejoras»).
- **WhatsApp:** al terminar, el PDF del informe con el estilo de Buffalo y el resumen y las métricas en el mensaje.

## Parar y seguir ejecuciones

Todos los flujos de Sistema se pueden parar con el botón **Parar** mientras corren: Cerebro, informes de calidad, Informe del sistema y flujos propios.

- Corren **en segundo plano** y la pantalla los sigue consultando su estado. El CRM va detrás de Cloudflare, que corta a los 100 s cualquier petición sin respuesta y devuelve una página HTML. Por eso ninguna ejecución espera dentro de la petición.
- La parada se marca en memoria (`lib/retencion/run-control.ts`). La ejecución la comprueba entre pasos y corta la espera de la IA o del MCP en cuanto se pide parar.
- Si la ejecución ya no corre en el proceso (el servidor se reinició), «Parar» la cierra directamente en la base.
- Un informe de calidad que lleva 5 minutos sin dar señales se cierra solo como interrumpido. El rastreo del cerebro, a los 10 minutos.

## Código

- `lib/retencion/qa/`: tipos, tablas (`store.ts`), araña, parada y estimación (`spider.ts`), IA con coste y herramientas (`llm.ts`), lector de repositorios y GitHub, flujo de cambios (`flow1.ts`), informes (`reports.ts`), WhatsApp (`notify.ts`), y prompts, troceado y fusión (`brain-format.ts`).
- API: `pages/api/retencion/proyectos/[id]/cerebro.ts`, `flujo-cambios.ts`, `calidad-informes.ts` y `pages/api/retencion/github.ts` (repositorios y ramas).
- `components/retencion/qa/`: `QaWorkspace` (lo monta `SistemaWorkspace`), mapas (`BrainPanel`, `Flow1Panel`, `ReportPanel`), editor de WhatsApp y tutorial.
- Planificador: `lib/retencion/watch-scheduler.ts` llama cada minuto a `runDueQa` (tareas, repositorio e informes).
- Tablas: `prisma/CREATE_RETENCION_QA.sql` (también se crean solas).
- Tests: `lib/retencion/qa/qa.test.ts`.
