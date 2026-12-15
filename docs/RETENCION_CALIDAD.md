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

Fases y peso en el progreso: CRM 5 %, repositorio 25 %, MCP 10 %, IA 40 %, huecos 10 %, prueba 10 %. Una fuente que falta se salta y no bloquea el resto.

**Pantalla (estilo n8n):** Fuentes → Araña → Cerebro → Huecos → Prueba. Cada nodo se enciende mientras trabaja y, al pulsarlo, abre una hoja con su **registro en directo** (qué archivo lee, qué avisa, qué falla). El registro se guarda en `retencion_qa_spider_log` (se conservan los últimos 10 rastreos, hasta 6.000 líneas cada uno; ver «Registro detallado»). Arriba hay dos botones: **Rastrear solo lo nuevo** y **Rastrear todo** (pide confirmación).

**Coste y vida en directo:** mientras rastrea, arriba sale lo gastado en IA hasta ese momento (dinero y llamadas; se guarda en cada latido, cada 10 s, en la columna `usage` y se pone a cero al empezar) y abajo el detalle del paso. Cada trozo de la fase Cerebro tarda 1–3 minutos, así que se apunta en el registro cuándo se envía cada uno, el detalle se actualiza cada 5 s («Trozo 4 de 17 · 3 en curso · 2 min 10 s») y cada minuto sale una línea «Sigue trabajando… es normal» con lo gastado.

- **Repositorio:** con `GITHUB_TOKEN` sale un desplegable con los repositorios y sus ramas. El token es uno para todo el CRM, de la cuenta de GitHub (Settings → Developer settings → Fine-grained tokens), con acceso a todos los repositorios y permiso **Contents: Read-only**. Va en las variables de Dokploy. Sin token se escribe `org/repo`, o una carpeta local con el CRM en local (o `QA_LOCAL_REPOS=1`). Por defecto usa el `repo_url` de Gestión de proyecto. Se lee todo lo útil (documentación, prompts, agentes, rutas y código), sin tests, dependencias ni binarios, hasta 5 millones de caracteres (`QA_REPO_MAX_CHARS`, mínimo 200.000) y 120.000 por archivo. Si un archivo falla al leerlo (red, límite de GitHub) se reintenta 3 veces; solo un 404 cuenta como «no existe».
- **MCP:** los conectores conectados de la pestaña MCP. Lista sus herramientas, llama a las que describen el sistema sin argumentos (resumen, agentes, documentación) y después a las de detalle con los identificadores que devolvieron (por ejemplo el prompt de cada agente de voz). Además, la IA elige entre las herramientas del MCP las que explican cómo está montado el sistema, aunque tengan otros nombres. Lo que devuelve datos de personas (leads, clientes, usuarios, conversaciones, mensajes, llamadas, tickets, correos, citas, pagos, logs, eventos…) se filtra siempre antes y la IA ni lo ve. Nunca llama a herramientas de leads, conversaciones, llamadas o clientes.
- **Voz:** no hace falta la clave de Retell. El prompt de voz se lee del repositorio o del MCP del proyecto, si lo expone.
- **Parar:** el botón «Parar» (arriba, en la Araña o en el tutorial) detiene el rastreo en segundos. El cerebro anterior se queda como estaba.

### Cómo lee la IA sin perder información

1. **Extraer:** las fuentes se parten en trozos de 140.000 caracteres y cada trozo se lee entero. De cada uno salen los hechos con su detalle completo: condiciones, excepciones, horarios, límites, destinatarios y textos fijos.
2. **Juntar:** los hechos se fusionan sin perder detalle. Lo que se llama igual se une solo; para lo que es lo mismo con otro nombre («Agente de voz» e «IA de voz del despacho») la IA dice qué elementos son iguales y los junta el código (`lib/retencion/qa/repetidos.ts`). Se junta solo en el cerebro que se ve: los hechos guardados siguen por separado para el rastreo incremental. Después la IA escribe el resumen, la identidad, los objetivos y los huecos, y consolida las normas. Si no consolida, se quedan todas las candidatas. Solo son normas las reglas sobre cómo la IA atiende a las personas: nada de cómo se ve un panel ni detalles técnicos.
3. **Guardar:** el cerebro guarda el detalle completo de cada entrada, agente, herramienta, flujo, modelo, integración, modo y conocimiento. También guarda los hechos sin fusionar (`facts`) y el texto de todo lo leído (`retencion_qa_docs`, solo la última versión) para los siguientes flujos.

**Descargar:** en la hoja del nodo Cerebro, «Descargar el cerebro (documento)» baja un `.md` con todo (resumen, identidad, entradas, agentes, herramientas, flujos, normas, huecos, cobertura y nota del examen, con fuentes y citas). API: `GET .../cerebro?download=1`.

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
- Si no hay nada nuevo, el cerebro sigue en la misma versión y solo se repite el examen (unos céntimos): la nota es siempre la de la última ejecución.
- «Rastrear todo» (botón de arriba; también en la hoja de la Araña) lo vuelve a leer todo desde cero y **no deja nada de lo anterior**: cerebro, documentos, preguntas automáticas, propuestas de normas sin decidir y avisos de normas desactualizadas se sustituyen. Se quedan las normas aprobadas, las propuestas ya decididas y las preguntas escritas a mano.
- **Normas posiblemente desactualizadas:** solo se revisan los cambios que salen de un archivo o bloque que de verdad es distinto desde el rastreo anterior. Releer el mismo código no genera avisos aunque la IA lo llame de otra forma.
- Si GitHub no puede comparar (más de 300 archivos o 250 commits de diferencia) o hubo renombrados, lo que haga falta se lee entero para no perder nada.
- El estado se guarda en `retencion_qa_brain.spider_state` (repositorio y rama, último commit y huellas).

El rastreo corre en segundo plano y guarda el progreso con un latido cada 10 segundos. Si no avanza en 10 minutos (reinicio del servidor), se marca como interrumpido. Cada rastreo tiene un número (`run_seq`): solo el vigente puede escribir, así uno viejo o parado nunca pisa al nuevo. Una llamada a la IA tiene 4 minutos de tope y se corta al instante si se pulsa Parar.

### Qué se comprueba al leer

- **Trozos difíciles:** si la IA devuelve una respuesta cortada o un JSON roto, el trozo se parte en dos (hasta 3 veces) en vez de saltarlo. Lo que aun así no se lee queda en `spider_state.reintentar` y se vuelve a leer en el siguiente rastreo, incluso en «solo lo nuevo». Lo que falla no se borra del cerebro.
- **Citas y verificación:** cada dato lleva la frase literal de su fuente (`cita`). Se comprueba contra el texto leído: «sí» (está en la fuente citada), «parcial» (está en otra) o «no» (la IA no la encontró: sale con la etiqueta «Sin comprobar»).
- **Cobertura (`brain.cobertura`):** archivos relevantes y leídos, los que quedaron fuera por el tope o recortados, los que fallaron, trozos partidos, consultas al MCP, datos comprobados y huecos cerrados. Se ve en el nodo Cerebro.
- **Orden por módulos:** los archivos de una misma carpeta se leen en el mismo trozo; la síntesis recibe el detalle y lo que el cerebro ya sabía.
- **Huecos falsos:** cada hueco se contrasta con el cerebro entero; si ya está contestado (con una frase que existe de verdad), se quita.
- **Huecos (segunda pasada):** la IA mira los archivos aún sin leer (lo que quedó fuera por el tope y los tests) y elige hasta 15 que puedan contestar los huecos; se leen, se extraen y el cerebro se vuelve a sintetizar. Lo que siga abierto son preguntas para el cliente.
- **Prueba:** el cerebro se examina. Se generan preguntas desde los documentos (cada una con su cita comprobada; se guardan en `retencion_qa_preguntas`, y las que escribe un administrador no se borran nunca), una IA contesta usando solo el cerebro y otra juzga: bien, a medias (medio punto) o mal. La nota va de 0 a 100 y se compara con la anterior. Las preguntas son las que haría un cliente o sobre qué hace la IA con él, nunca detalles de programación; cada una pide una sola cosa y se corrige solo lo preguntado. Quien contesta tiene que señalar dónde lo ha visto antes de responder y, si dice «No consta», lo busca una segunda vez. Así el mismo cerebro saca casi la misma nota cada vez. Si la IA que contesta o la que corrige falla, se repite una vez; si vuelve a fallar, esa pregunta no puntúa. Se examina en **cada** rastreo, haya cambios o no. «Examinar ahora» repite el examen sin volver a rastrear.
- **Base de conocimiento del cliente (RAG):** si su MCP tiene una herramienta que contesta preguntas (`consultar_rag`, `search_knowledge_base`…: habla del RAG en el nombre y solo pide la pregunta; las que solo listan documentos no valen), el examen le hace cada pregunta y quien contesta ve el cerebro **y** esa respuesta. Manda el cerebro: la base de conocimiento solo completa lo que él no dice, y nunca decide qué debe o no debe hacer la IA (a veces contesta cosas genéricas que contradicen sus instrucciones). La hoja de la Prueba dice si se usó y cuántas contestó. Sin esa herramienta la nota solo cuenta lo guardado en el cerebro. Código: `lib/retencion/qa/rag.ts`. A fecha de 10/12/2026 la tiene el MCP de Elías y Muñoz; los de PREICO y PrestaPro, no.
- **Datos del negocio (`conocimiento`):** importes, porcentajes, requisitos, plazos, zonas… El lector tiene la orden de copiarlos tal cual y el examen los ve enteros (`cerebroParaExamen` hasta 120 mil caracteres; si no cabe, recorta antes cómo funciona por dentro que los datos). Antes solo veía 400 caracteres de cada uno y la nota salía muy baja.

### Rastreo diario automático

Cada proyecto con cerebro lo repasa solo una vez al día, a la hora elegida (por defecto 4:00, hora de Madrid; se cambia o se apaga en la hoja de la Araña). El planificador (`watch-scheduler`) lo comprueba cada minuto y va de proyecto en proyecto. Hace siempre «solo lo nuevo»: si no hay commits ni bloques cambiados, no vuelve a leer nada y solo repite el examen. Las fechas y horas no cuentan como cambio. Nunca hace una primera lectura sola (eso se lanza a mano). Intenta una vez al día; el resultado queda en `auto_last_result`.

Las normas propuestas por el cerebro van a la bandeja del flujo de cambios.

## Registro detallado

Cada ejecución apunta todo lo que hace, para poder copiarlo y revisar con otra persona (o con Claude) cómo ha funcionado. En cada pantalla hay un botón **Copiar registro** (y otro para descargarlo en `.txt`), solo para administradores.

| Qué | Dónde está el botón | Qué se apunta |
|---|---|---|
| Rastreo del cerebro | Cualquier nodo de Cerebro | Fuentes del CRM con y sin datos, cada archivo leído, commits nuevos, herramientas de cada MCP y si es de solo lectura, qué va en cada trozo, lo que saca la IA, huecos, normas propuestas y cada pregunta del examen con su respuesta y corrección |
| Examen suelto | Nodo Prueba | Cada pregunta, la base de conocimiento y la nota |
| Filtro de normas | Normas → Filtro | Fuentes que entran y se quitan, cada punto en cada paso y cada contradicción |
| Cambios del repositorio | Normas → Repositorio | Carpeta elegida y descartadas, cada archivo y si es nuevo o editado |
| Vigilancia | Estado del día, Recuento, Revisión o Pruebas | Periodo, normas, recuento, cada conversación (identificador, veredicto, normas incumplidas) y cada consulta |

En todos sale cada llamada a la IA (modelo, tiempo, tokens y coste, y si falla o se corta) y cada llamada al MCP (herramienta, argumentos, tiempo y tamaño).

**Datos personales:** teléfonos, correos y DNI se tachan siempre. El registro de Vigilancia además no copia nada de las conversaciones ni de lo que contesta la IA sobre ellas (si el identificador es un teléfono, solo sus tres últimas cifras). Los de Cerebro y Normas sí copian el principio de cada respuesta de la IA.

Código: `lib/retencion/registro/` (`contexto.ts` recoge las líneas desde cualquier punto sin pasar el registro de función en función; `store.ts` las guarda en `retencion_registro` 30 días), `pages/api/retencion/proyectos/[id]/registro.ts` y `components/retencion/qa/CopiarRegistro.tsx`. Un fallo al escribir el registro nunca para el trabajo.

## Dónde está cada cosa en Sistema

Retención → proyecto → **Sistema** abre siempre en **Vigilancia** (el mapa de cada día). Junto a los demás botones de la barra (Historial, Pruebas, Revisar ayer, Revisar hoy) está **Configurar**, que abre los dos flujos de los que depende la vigilancia, **cada uno por separado y con sus propios botones**: **Cerebro** (Rastrear solo lo nuevo, Rastrear todo, Parar, Tutorial) y **Normas** (Filtrar las fuentes, Revisar las activas, Parar, Tutorial). Arriba, en configuración, una fila con «← Vigilancia» y los dos flujos para cambiar entre ellos. Código: `components/retencion/SistemaWorkspace.tsx`, `qa/QaWorkspace.tsx`, `qa/BrainPanel.tsx` (Cerebro) y `qa/NormasPanel.tsx` (Normas).

## Flujo de normas (Sistema → Configurar → Normas)

Mapa: **A mano**, **Propuestas**, **Desde tareas** y **Repositorio** → **Filtro** → **Normas** y **Referencias**.

**Regla de oro:** todo lo nuevo, venga de donde venga, pasa antes por el filtro. El filtro **decide solo** qué es norma y qué no, y solo pregunta lo que no tiene claro. El nodo **Normas** enseña las normas activas (y cómo les va). Los números de la pantalla: «N normas activas»; «te toca decidir N» = dudas, contradicciones y normas que habría que quitar; «N propuestas sin pasar al filtro» = bandeja de Propuestas; «N con aviso» (en el nodo Normas) = normas que un cambio del sistema puede haber dejado desactualizadas.
- **Propuestas:** lo que el cerebro propone al rastrear, las mejoras de Vigilancia y las de tickets/repositorio caen en una bandeja (`retencion_qa_inbox`). «Pasar N propuestas al filtro» (`pasar_propuestas`) las guarda como fuentes del filtro de tipo `propuestas` (una línea por propuesta, con su origen; en trozos de 12 mil caracteres) y las marca `enviada`; las que ya están dichas por una norma activa o no son norma se descartan solas. Cada propuesta se puede descartar antes (`descartar_propuesta`). Después se filtra como cualquier otra fuente: la IA las une, las compara con las activas, las mejora con el cerebro y decide cuáles son norma. Antes el nodo Normas mezclaba aprobadas y propuestas (por eso salía «200 por revisar»: era el tope de la lista) y había un «Apuntar un cambio» aparte: ahora un cambio suelto se apunta en «A mano».

- **A mano:** texto libre (normas del cliente, registros de cambios, notas). Se guarda tal cual.
- **Desde tareas:** se eligen tareas del proyecto (`project_dev_tasks`) y se guarda una copia de su texto; volver a añadirla la actualiza.
- **Repositorio:** lee la carpeta de cambios del repositorio del proyecto (el mismo del Cerebro), en solo lectura. La busca por su nombre (`cambios`, `registro-de-cambios`, `changelog`, `changes`…); si no, una carpeta con varios `.md` fechados o un archivo `CHANGELOG`/`CAMBIOS`. Si acierta mal, la carpeta se escribe a mano. Cada cambio entra como una fuente del filtro (tipo `repo`) con su fecha y **se lee una sola vez**; si el archivo cambia, vuelve a entrar. Quitar uno solo lo desactiva (así no reaparece). Con «Revisar cada día» encendido, a la hora elegida (Madrid) busca los nuevos y los pasa solo por el filtro (modo `cambios`), que guarda lo que está claro y deja en espera las dudas. Un cambio solo de código no se convierte en norma, y un cambio posterior que deshace otro actualiza la norma o pregunta si hay que retirarla. Código: `cambios-repo.ts` (buscar y leer, lógica pura), `cambios-sync.ts` (guardar y revisión diaria), tabla `retencion_norma_repo`.
- **Contradicciones (último paso del filtro):** compara cada punto con las normas activas y con los demás puntos («de usted» frente a «de tú»). Lo que choca sale en rojo, dentro de «Te toca decidir» y en una etiqueta arriba del mapa, y **no se guarda solo** hasta decidir: «Vale lo nuevo» (la norma anterior se sustituye o retira), «Vale lo de antes» (el punto nuevo se descarta) o «No se contradicen». Si el paso falla se avisa. Mientras quede alguna por decidir, el parte de WhatsApp de la mañana de ese cliente lo dice (cuántas son y en qué chocan), **solo a los socios**: nunca a los números del cliente. Sale con el parte, así que el cliente tiene que tenerlo activado en el nodo WhatsApp. Código: `normas-choques.ts` y `avisoContradicciones` en `mensaje.ts`.
- **Filtro:** primero sin IA (quita lo vacío y lo repetido aunque cambien tildes o mayúsculas, recorta lo enorme y aplica un tope total) y después con IA: extrae los puntos, un segundo lector repasa el texto por si falta alguna norma, une los que dicen lo mismo, los compara con las normas activas y separa normas (se comprueban leyendo una conversación o mirando en el sistema), referencias (contexto del sistema que no se ve en una conversación) y lo que sobra. En el desplegable «Ver lo que ha leído y cómo ha trabajado» está lo que lee la IA. El coste sale en directo y se puede parar. La hoja enseña los pasos (filtro sin IA, leer dos veces, unir lo repetido, entender y mejorar, confirmar qué es norma, buscar contradicciones) con su estado y lo que hizo cada uno. Los trozos son de 12 mil caracteres para que la respuesta no se corte; la respuesta se lee aunque llegue con texto alrededor o cortada (se rescatan los puntos completos), un trozo sin respuesta válida se reintenta una vez y, si sigue fallando, se salta y se avisa. Si la unión falla, se muestran los puntos sin unir en vez de perderlo todo.
- **Entender y mejorar (4.º paso):** con el cerebro del proyecto delante (`cerebroParaExamen`, hasta 40 mil caracteres), las normas activas y la lista completa de puntos (para pillar repetidos entre lotes), la IA revisa los puntos en lotes de 18 y decide para cada uno: si de verdad es una norma o pasa a referencia/sobra (lo que no se puede comprobar leyendo una conversación), la reescribe clara para un auditor que no conoce el proyecto («El agente…», cifras y nombres reales, sin inventar), y le añade **«por qué existe»** (`contexto`) y **«cómo se comprueba»** (`como_comprobar`). Si el cerebro contradice la norma lo dice en el motivo. Lo que la IA no devuelve se queda como estaba. Sin cerebro funciona igual, pero avisa. La hoja enseña «Antes decía» cuando la redacción cambió. Lógica pura y probada en `normas-filtro.ts` (`applyEnriched`).
- **Revisar también las normas activas:** botón «Revisar las activas» (barra del flujo) o «Revisar también las N normas activas» (hoja del filtro). Vuelve a pasar por el filtro las normas que ya están activas junto a las fuentes nuevas (puede no haber fuentes): la IA las **deja** como están, las **mejora** (se aplica solo; si solo cambia el contexto o el cómo comprobarla conserva el código; si cambia la redacción, se crea una versión nueva y la anterior queda sustituida) o propone **retirarlas** (repetida de otra o no comprobable): eso **siempre se pregunta**. Las retiradas **no se borran**: quedan en la lista de normas como «retirada» y se pueden reactivar (acciones `retirar` / `reactivar` de `flujo-cambios`).
- **Confirmar qué es norma (5.º paso, `normas-juez.ts`):** doble confirmación para no llenar el proyecto de normas que no lo son (cada norma cuesta en cada conversación) ni perder ninguna. Un segundo revisor juzga cada punto sin ver lo que dijo el primero, con un criterio fijo: habla de lo que el agente dice o hace con la persona, se puede comprobar en una conversación concreta y saltárselo sería un fallo. Si coinciden, se decide; si no, un tercero desempata con el cerebro delante. Lo que no es norma solo se guarda como referencia si el auditor lo necesita para no equivocarse.
- **Qué se guarda solo y qué se pregunta:** se guarda solo lo claro (norma, referencia o descarte). Se pregunta («Te toca decidir») cuando no hay acuerdo, cuando se descartaría algo grave sin acuerdo, cuando contradice una norma, cuando vuelve una norma que el equipo ya quitó y cuando habría que quitar una norma. Lo que el equipo marca como «no es norma» no se vuelve a colar en las siguientes pasadas.
- **Lo que se ve al terminar (`qa/FiltroResultado.tsx`):** «Te toca decidir» (o «No tienes que hacer nada»), «Son normas» y «No son normas», cada punto con su porqué y un botón para cambiarlo (acción `cambiar` con `es_norma`). Cambiar de opinión no borra nada: la norma se retira o se recupera con su mismo código.
- **Probar la norma con conversaciones reales** (antes de decidir una duda): «Probar con conversaciones reales» lee una muestra (20 por defecto, de 6 a 40) de conversaciones que Vigilancia ya revisó en los últimos 45 días, repartida por todo el periodo (`elegirMuestra`), y la IA dice para cada una `no_aplica` / `cumple` / `incumple` (con cita literal que se comprueba en el texto: sin cita real baja a `duda`) / `duda`, y si la norma es `comprobable` leyendo. Resultado: «con esta norma, 3 de 20 habrían fallado» + hasta 4 ejemplos con su cita y un veredicto (`se_cumple`, `salta`, `salta_mucho`, `no_aplica`, `no_comprobable`, `sin_datos`). Se lee cada conversación como en la revisión diaria (`readConversation`, desde el principio de su día). No guarda nada en las conversaciones ni toca normas; solo la prueba en `retencion_norma_pruebas`. Es una muestra: orienta, no sentencia. Código: `lib/retencion/vigilancia/normas-prueba.ts`, API `normas-prueba`, componente `qa/NormaSalud.tsx` (`ProbarNorma`).
- **Estadísticas por norma:** de lo que Vigilancia ya guarda (sin IA), en los últimos 30 días y contando cada conversación una sola vez (la última revisión manda; las pruebas no cuentan): avisos por norma (`hallazgos`), cuántos se confirmaron (veredicto `incumple`), cuántas fueron **falsa alarma** (un segundo auditor no lo confirmó) y cuántos quedaron en duda. `saludNorma` la clasifica: «no salta nunca» (con al menos 40 conversaciones revisadas), «falsas alarmas» (4 o más avisos y 60 % o más sin confirmar), «salta mucho» (4 o más avisos en más de una de cada cuatro conversaciones) o normal. Se ve en cada norma del nodo Normas y alimenta a «Revisar las activas»: la IA recibe `datos_reales` de cada norma y reescribe las que dan falsas alarmas; **no retira una norma solo porque no salte** (puede que el agente la cumpla bien). Código: `normas-stats.ts`, API `normas-salud`.
- **«Posiblemente desactualizada»:** al guardar un cerebro nuevo (rastreo manual o diario), `brainDiff` compara la versión anterior con la nueva (herramientas, flujos, agentes, entradas, modelos, integraciones, modos, conocimiento e identidad: lo nuevo, lo quitado y lo que cambió de verdad; un simple reescrito de la IA no cuenta) y, si hay cambios y normas activas, la IA marca qué normas deja viejas ese cambio (qué cambió, por qué y si conviene revisar, reescribir o retirar). No toca ninguna norma: el aviso sale en ámbar en el nodo Normas (con el número en el nodo) y se resuelve solo si la norma se reescribe o se retira; también se puede ignorar. Si el cambio no afecta a ninguna norma, no hay avisos. Un fallo aquí nunca estropea el rastreo. Los avisos también llegan a «Revisar las activas» (`aviso_cambio`). Tabla `retencion_qa_norma_avisos`. Código: `lib/retencion/qa/norma-avisos.ts`.

**Cómo se enciende el mapa:** de izquierda a derecha. Las entradas se ponen en verde al tener texto; el filtro late (con su porcentaje y el paso en curso) mientras trabaja; las cajas finales (Normas y Referencias) esperan («Esperando al filtro») y solo se encienden, una tras otra, cuando el filtro ha terminado y no queda nada que te toque decidir. Normas se queda en blanco mientras haya propuestas por revisar en la bandeja. Si no hay nada que filtrar, valen por lo que ya hay (`lib/retencion/qa/normas-cadena.ts`).
- **Referencias:** son cosas ciertas del sistema que no se pueden comprobar leyendo una conversación (a dónde llega un error, un cambio técnico). Las crea el filtro solo. Se pasan al auditor al revisar cada conversación, separadas de las normas.

Lo que llega a Vigilancia: cada norma activa va al auditor con su contexto y cómo comprobarla (`normasText` en `review.ts`), y también al segundo auditor que intenta refutar un fallo.

Tablas: `retencion_norma_fuentes`, `retencion_norma_unif` (con `modo`), `retencion_norma_refs`; las normas viven en `retencion_qa_rules` (columnas `contexto`, `como_comprobar`, estado `activa` | `sustituida` | `retirada` | `vaciada`).

**Vaciar todas las normas:** en el nodo Normas, debajo de la lista, con doble confirmación. Salen las normas (pasan a `vaciada`), las referencias, las propuestas sin decidir, los puntos del filtro por decidir y los avisos; los textos y tareas que metió el equipo se quedan. Cómo estaba todo se guarda en `retencion_norma_vaciados` y «Deshacer» lo devuelve. Solo administradores (`vaciar` / `deshacer_vaciado` de `flujo-cambios`). Código: `lib/retencion/vigilancia/normas-vaciar.ts`.

Tablas nuevas: `retencion_norma_pruebas` y `retencion_qa_norma_avisos`. API: `/api/retencion/proyectos/[id]/normas-fuentes` (`unificar` con `modo` `fuentes` | `todas` | `cambios`; `cambiar` (es norma o no) y decisiones `norma`, `referencia`, `descartada`, `retirada`; `buscar_cambios`, `config_cambios` y `resolver` una contradicción con `nueva` | `anterior` | `las_dos`).

## Vigilancia: las cuatro preguntas a cada conversación

Además de las normas, cada conversación pasa por una segunda mirada (`analisis.ts`, orquestada en `fondo.ts`):

| Pregunta | Con qué se contesta | Qué hace si falla |
|---|---|---|
| ¿La persona salió bien atendida? | La conversación (las cinco preguntas de experiencia más «¿qué habría hecho mejor el mejor empleado?») | Se enseña; no cambia el veredicto |
| ¿La IA hizo lo que tiene mandado? | Su **prompt y herramientas**, leídos del MCP en el momento (`manual.ts`: `ver_prompt`, `ver_herramientas`; si piden `agente`, los que hablan con la gente), las normas y el RAG | Hallazgo `PROMPT`: hace falta la frase literal del prompt **y** la de la conversación, y un segundo revisor lo confirma. Los detalles de estilo (gravedad baja) no cuentan |
| ¿Pasó por detrás lo que tenía que pasar? | El comprobador (`comprobar.ts`) consulta su MCP en solo lectura, como mucho 6 veces | Hallazgo `SISTEMA` (grave). «Hecho» exige un trozo literal de lo que devolvió la herramienta; «no hecho» se vuelve a comprobar desde cero; ante la duda, «no se puede comprobar» |
| ¿Esto lo habría dicho una persona? | La conversación | Se enseña la frase y cómo decirla; deja el día en «mejorar» |

El prompt del cliente manda sobre la base de conocimiento al comprobar datos. Si el MCP no deja leer el prompt (por ejemplo, un agente de voz configurado en Retell), la ejecución lo dice y el resto funciona igual.

### Qué hacer cada mañana

El color de cada cliente sigue siendo de reglas fijas (`semaforo.ts`): **Hacer hoy** (rojo: el sistema no hizo algo, alguien espera, promesa sin cumplir, silencio raro, fallo grave, incidencia nueva o ticket urgente), **Mejorar cuando podáis** (ámbar) o **Todo bien**. Las tareas salen de `alertas.ts` y no llevan datos personales:

- **Silencio:** si en días parecidos (laborables con laborables) lo normal son N conversaciones y no llega ninguna, o menos del 20 %. Necesita al menos 4 días de historial y no se mira en el día en curso.
- **Promesas:** lo que la IA prometió («mañana le llaman») se comprueba cuando vence. Lo que alguien hace fuera del sistema no se ve, y entonces se pide confirmarlo.
- **Repetidos:** el mismo fallo en 3 o más conversaciones en 7 días, con el cambio del prompt ya escrito.

### El examen del revisor

`examen-revisor.ts` inventa 10 conversaciones con el prompt y las normas del cliente (5 bien, 5 con un fallo escondido) y las revisa igual que las de verdad, sin la parte del sistema. Está listo con 10 de 10. No bloquea las revisiones: solo dice cuánto fiarse. API: `POST …/vigilancia` con `{action:'examen_revisor'}`; se guarda el último en `retencion_vig_examen`.

Coste: una llamada más por conversación (dos si acusa del prompt) y unas pocas más cuando hay algo que comprobar en el sistema.

## Vigilancia: comprobar los datos con la base de conocimiento

Las normas dicen cómo debe comportarse el agente, pero no pueden llevar los miles de datos del negocio que están en el RAG. Si el MCP deja consultarlo:

1. Al revisar cada conversación, el auditor apunta hasta 4 datos concretos que el agente afirmó (precios, horarios, plazos, servicios…), cada uno con su frase literal. Sin cita real, no cuenta.
2. Cada dato se pregunta a la base de conocimiento, sin teléfonos, correos ni DNI de nadie. La misma pregunta solo se hace una vez por revisión, con un tope de 200.
3. Si la base dice **otra cosa**, la conversación queda **dudosa** (nunca «incumple» solo por esto: el buscador puede equivocarse) con un hallazgo `DATO` que enseña las dos versiones. Si **no consta**, se apunta como mejora: o falta en la base o el agente se lo está inventando.

Sin herramienta de RAG la revisión funciona igual y la ejecución lo dice. Tiene un coste pequeño por consulta (lo cobra el sistema del cliente) y una llamada más a la IA por conversación con datos. Código: `lib/retencion/vigilancia/datos-rag.ts`.

## Vigilancia: contactos, informe y preguntas por WhatsApp

- **Contactos y cifras:** «contactos» son personas con actividad en el periodo; «revisados» son las que se pudieron leer y comprobar. Además se cuentan conversaciones, mensajes y llamadas. Los tickets que se muestran son los que están sin resolver en ese momento, con el mismo criterio que la pestaña Tickets.
- **Datos personales:** de cada contacto se guardan nombre, teléfono, DNI y correo (de la ficha del MCP del cliente) y cada norma incumplida o en duda con su porqué y su cita. Es información interna: la API solo los devuelve a administradores (`lib/retencion/vigilancia/privacidad.ts` los quita para el resto), el PDF del día solo lo abren ellos y el parte de WhatsApp nunca los lleva. El informe semanal va sin nombres.
- **Informe PDF:** `components/retencion/VigilanciaPDF.tsx`, con el diseño del kit de documentos Buffalo (portada, secciones numeradas, una ficha por caso y tabla de todos los contactos). Para verlo con datos inventados: `PDF_OUT=carpeta npx vitest run lib/retencion/vigilancia/pdf.test.ts`.
- **Preguntas de los socios (WhatsApp o Telegram):** el agente lleva en su memoria la última revisión de cada cliente y tiene `vigilancia_estado` (semáforo e historial), `vigilancia_casos` (quién incumple o deja dudas y por qué; o la historia de una persona), `vigilancia_pdf` y `vigilancia_programa`. «informe» a secas manda los PDF de **todos** los clientes (hasta 6) sin preguntar cuál; «informe <cliente>» el de uno; con `dia` (AAAA-MM-DD) el de otro día; tipo `semana` el semanal. `vigilancia_programa` (ver / cambiar) deja a un socio decir «mándame el parte a las 9» o «solo de lunes a viernes». Para leer una conversación entera delega en el subagente de vigilancia, que usa el MCP del cliente. El agente del equipo no tiene estas herramientas.

## Vigilancia: recuento, WhatsApp tras las pruebas e Historial

- **Recuento con todas las fuentes:** una persona puede tener a la vez conversaciones, mensajes y llamadas. `detectMapping` (`census.ts`) elige una fuente por tipo (conversaciones, mensajes, llamadas…), prefiere la exacta a la aproximada pero **no descarta** las de otros tipos, y apunta en `mapping.sin_contar` las herramientas del MCP que parecen listar algo y no se cuentan. `runCensus` lista todas y el recuento por fuente queda en `coverage.por_fuente` y en `nodos.recuento` de la ejecución.
- **Revisar ayer / Revisar hoy:** «ayer» revisa el día entero (0:00–24:00) y es lo que hace solo a las 5:30; es el que cuenta para el parte y el informe de la semana. «Hoy» revisa lo que lleva el día hasta ahora, sirve para verlo en directo y no cuenta como día entero (el automático lo vuelve a leer completo).
- **El último nodo (WhatsApp) también se ejecuta tras una revisión a mano o una prueba:** `enviarResultadoDeEjecucion` (`delivery.ts`) manda el resultado, marcado como «revisión a mano» o «prueba con N conversaciones», a los socios y a los números del nodo. Se apaga con «Mandar también al terminar una revisión a mano o una prueba» (`wa_manual`). Siempre deja constancia en `nodos.whatsapp` (enviado, a quién, fallos o por qué se omitió).
- **Qué hacer:** si el día no sale verde, la hoja del estado trae opciones concretas (`acciones.ts`, sin IA) y el parte, las dos mejoras principales.
- **Historial como en n8n:** en Vigilancia, Cerebro y Normas, elegir una ejecución antigua enciende el mapa con lo que dio cada nodo entonces. Vigilancia guarda `retencion_vig_runs.nodos` (recuento por fuente, normas usadas, WhatsApp); Cerebro guarda `retencion_qa_spider_runs` (últimos 30 rastreos con el estado de cada nodo; el registro línea a línea, los últimos 10); Normas usa `retencion_norma_unif` (pasos, estadísticas y puntos de cada ejecución). Las ejecuciones anteriores a este cambio no tienen desglose por nodo y lo dicen.
- **Informe PDF solo a petición:** nunca se genera ni se manda solo; el PDF sale cuando se pide por WhatsApp («informe»), para no gastar tokens.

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
- **Parte de WhatsApp (a la hora elegida, 08:30 por defecto):** un mensaje por empresa (ver «Mensajes y nombres»). Las cinco respuestas completas están en la pantalla, el informe semanal y su PDF. Si un socio tiene ese aviso en formato corto, en resumen o en horas de silencio, le llega recortado.
- Lo que se sabe sin IA (equipo, transferencias y registro) no depende del modelo. Las señales del registro solo existen si el MCP del cliente tiene `buscar_eventos`.
- Las revisiones anteriores a este cambio no tienen satisfacción numérica, motivos ni señales: hay que volver a revisar el día.

## Vigilancia: tipos de consulta y análisis del mes

Para la reunión mensual con el cliente: cada conversación se coloca en el **tipo de consulta** al que venía la persona (pedir cita, saber cómo va su caso, reclamar una deuda…) y cada mes se ve, tipo a tipo, cómo va. Pantalla: Retención → Sistema → Vigilancia → nodo **Tipos de consulta**. Código en `lib/retencion/vigilancia/tipos*.ts` (lógica pura en `tipos.ts` y `tipos-mes.ts`), API en `pages/api/retencion/proyectos/[id]/tipos.ts`, SQL en `prisma/CREATE_RETENCION_VIG_TIPOS.sql` (las tablas se crean solas).

- **Los tipos son de cada cliente** (`retencion_vig_tipos`: nombre, descripción, instrucción, alias, estado `activo | archivado | fusionado`). La primera revisión de un cliente sin tipos propone entre 5 y 12 a partir de su cerebro y del prompt de su asistente. Luego la IA usa los que ya hay y, si algo no encaja, escribe un nombre nuevo; al acabar la revisión **una llamada junta los nombres nuevos** con los existentes (máximo 30 tipos, lo raro va a «Otras consultas», nada queda sin tipo; si la IA falla se agrupa por nombre).
- **Cada conversación guarda** en `retencion_vig_convs.tipo` el nombre que dijo la IA, un resumen sin datos personales y si se siguió la instrucción del tipo. El nombre se traduce al tipo **al leer** (por nombre normalizado o alias, siguiendo las fusiones), así que renombrar, fusionar o archivar no reescribe nada y todo se puede deshacer. Cambiar a mano el tipo de una conversación (`retencion_vig_tipo_manual`) manda sobre la IA.
- **La instrucción de un tipo** («pide siempre el teléfono antes de dar cita») solo se comprueba cuando **una persona la confirma** (`instruccion_ok`). Lo que propone la IA queda como «propuesta sin confirmar». Un «no» o «en parte» necesita una cita que exista en la conversación; si no, se descarta (como en las normas). Cumplir o no la instrucción **no cambia el semáforo**: solo se ve en Tipos de consulta. Las normas siguen siendo las líneas rojas.
- **El mes es solo contar** (sin IA): por tipo, consultas y %, % resueltas, satisfacción de entrada y salida, % que sale mejor o peor, naturalidad, % con problemas, % al equipo (y cuántas porque la IA no supo), % que sigue la instrucción, fallos de normas, comparación con el mes anterior y casos para mirar (los 3 peores y 1 bueno, sin datos personales). Los **avisos solo salen con 5 casos o más** (`MIN_MUESTRA`) para no alarmar por una conversación.
- **Lectura de la IA del mes** (botón «Leer el mes con IA», se guarda en `retencion_vig_mensual`): resumen, cómo va cada tipo, comunicación, mejoras, instrucción propuesta y «para hablar con el cliente». Solo habla de los tipos que existen y de los números que se le dan.
- **Excel** (`?excel=1`, solo administradores): cinco hojas (Resumen por tipo, Ejemplos, Lo que no se resolvió, Para la reunión, Cómo leerlo), escrito a mano sin dependencias y **sin nombres, teléfonos ni correos**.
- **Lo que se ve y lo que no (cobertura):** el mes cuenta la última revisión terminada de cada día. Si hay días sin revisar, con más conversaciones que el tope de 200 por revisión o con recuento aproximado, la pantalla y el Excel lo avisan: los números son de lo que sí se leyó. Una persona que escribe otro día cuenta otra vez (cada revisión es de un día). Las revisiones anteriores a este cambio salen como «Antes de los tipos de consulta» hasta que se vuelvan a revisar.
- **Agente:** los socios lo preguntan con `vigilancia_tipos` (sin nombres ni teléfonos) y el subagente de vigilancia conoce las tablas.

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
- **WhatsApp:** en el nodo WhatsApp de cada cliente se elige **cuándo** se manda el parte y a quién llega. La programación es una sola para todos los clientes (el mensaje de los socios es uno con todos) y se guarda en `retencion_vig_programa` (una fila, JSON): cada día, días concretos de la semana o cada N días (2 a 30, contados desde el día en que se elige), a una hora de Madrid desde las 6:00, más el día en que se escribe el informe semanal (lunes por defecto) y un interruptor para apagar el parte (la revisión sigue). La revisión del día anterior empieza sola a las 5:30; el parte espera hasta 90 minutos si aún hay algo revisando. Si pasan varios días entre un parte y otro, el mensaje trae además una línea con cómo salió cada día intermedio. El parte se apunta en el historial del agente de los socios, para que «quiero el informe» o «¿y esas cuáles son?» se entiendan. El parte llega a: los socios (en su mensaje con todos los clientes; activado por defecto) y/o a otros números, que reciben solo la línea de ese cliente. «Mandar el último parte ahora» lo prueba. Pedir el PDF («informe») solo funciona desde el móvil de un socio (lleva nombres y DNI); cada número de la lista indica si «Puede pedir informes» o «Solo recibe». El botón de prueba avisa de los números a los que no se pudo mandar. Columnas `retencion_vig_config.wa_socios` y `wa_numeros` (`prisma/CREATE_RETENCION_VIGILANCIA.sql`).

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

## Mensajes y nombres

- **Cada cliente se llama por su empresa** (`lib/retencion/empresa.ts`: `contacts.empresa` del lead del proyecto o de su contacto; sin empresa en la ficha, el título del proyecto). Se usa en la lista y la ficha de Retención, en WhatsApp, en los PDF y cuando el agente busca un cliente (que entiende también el título del proyecto).
- **Un mensaje por empresa** (`mensaje.ts`, sin IA): cómo fue en cuatro cifras, las tres normas que más fallan escritas con palabras, qué hacer y cómo se fue la gente. El pie dice cómo pedir el detalle («fallos <empresa>») y el PDF.
- **Sin duplicados:** un socio que además está en los números de un cliente recibe el mensaje una sola vez. En la cola de avisos, `vigilancia_diaria` no se junta en un resumen salvo que la persona lo tenga en modo resumen.

## «Esto estaba bien»: corregir y aprender

Cuando la revisión marca un fallo o una duda que en realidad estaba bien (`correcciones.ts`):

1. **Se corrige:** en Estado del día → botón «Está bien, no es un fallo» (solo administradores), o por WhatsApp («fallos PREICO» → «la 2 y la 3 están bien porque…», herramienta `vigilancia_corregir`, solo socios). La conversación pasa a correcta y se rehacen las cifras y el semáforo de ese día. Se puede deshacer.
2. **El auditor aprende:** las siguientes revisiones (y la segunda lectura) reciben los casos corregidos de las normas activas con su porqué (hasta 4 por norma y 30 en total). Además, si vuelve a marcar la misma frase de la misma conversación, no se cuenta.
3. **La norma mejora (opcional):** se ofrece escribir «No es fallo si: …» en «cómo comprobarla» de la norma (`vigilancia_aclarar_norma` por WhatsApp, solo con el sí del socio). No cambia lo que la norma exige ni su código.
4. **Se ve en Normas:** cada corrección cuenta como falsa alarma en la estadística de esa norma; una norma con muchas está mal escrita.

Datos: `retencion_vig_correcciones` (qué se quitó, por qué, quién; `anulada_at` si se deshizo) y `retencion_vig_convs.correccion`.
