import TutorialButton from '@/components/marketing/TutorialButton'

export function TutorialLista() {
  return (
    <TutorialButton
      title="Auditorías"
      intro="Las reuniones con clientes: antes, durante y después."
      steps={[
        {
          title: 'De dónde salen',
          body: (
            <p>
              Cada 5 minutos el CRM mira Google Calendar, Cal.com y las reuniones de cold calling. Si el correo de la reunión es el de un lead, aparece aquí sola. Los
              clientes que ya tienen proyecto no salen solos: si quieres auditarlos, usa «Nueva».
            </p>
          ),
        },
        {
          title: 'Qué significa cada estado',
          body: (
            <p>
              «Investigando»: se está preparando el contexto. «Preparada»: ya puedes leerlo. «En directo»: se está grabando o transcribiendo. «Terminada»: la reunión ya
              pasó.
            </p>
          ),
        },
        {
          title: 'El aviso de WhatsApp',
          body: (
            <p>
              30 minutos antes de la primera reunión con un lead llega un WhatsApp a los socios con el contexto en 4 párrafos como mucho. Se puede apagar o cambiar
              escribiéndole al asistente: «no me mandes las preauditorías».
            </p>
          ),
        },
        {
          title: 'Encontrar una',
          body: <p>Busca por nombre, empresa o título y elige si quieres ver las próximas, las pasadas o todas. Toca una para abrir su sala.</p>,
        },
      ]}
    />
  )
}

export function TutorialSala() {
  return (
    <TutorialButton
      title="La sala de la auditoría"
      intro="Todo lo de una reunión con un cliente, en un solo sitio."
      steps={[
        {
          title: 'Antes: la preauditoría',
          body: (
            <p>
              Un resumen de quién es, qué vende, cómo trabaja y dónde podemos ayudar. Debajo, el detalle por áreas: el punto verde es un dato confirmado por una fuente y el
              ámbar es una suposición que conviene preguntar.
            </p>
          ),
        },
        {
          title: 'LinkedIn',
          body: (
            <p>
              LinkedIn prohíbe leer sus perfiles con programas, así que solo se usa lo que publican los buscadores. Si quieres más, copia el texto del perfil, pégalo y pulsa
              «Guardar y volver a investigar».
            </p>
          ),
        },
        {
          title: 'En directo: videollamada',
          body: (
            <p>
              Si Fireflies está en la llamada, la transcripción sale aquí sola en menos de un minuto. Si no ha entrado, pulsa «Invitar a Fireflies» o «Grabar desde aquí»: elige la
              pestaña de la videollamada y marca «Compartir también el audio de la pestaña».
            </p>
          ),
        },
        {
          title: 'En directo: presencial',
          body: (
            <p>
              Pulsa «Grabar la reunión» y deja el móvil o el portátil en el centro de la mesa, con la pantalla encendida: si el móvil se bloquea, deja de grabar. Entiende catalán y
              castellano mezclados. Puedes pausar, seguir y grabar varias partes; no hay límite de tiempo.
            </p>
          ),
        },
        {
          title: 'Para preguntar ahora',
          body: (
            <p>
              Como mucho 3 preguntas, según lo que acaba de contar el cliente. Rojo: puede bloquear el proyecto o algo no cuadra. Ámbar: falta para presupuestar. Si el cliente
              la contesta, desaparece sola. «Luego» la guarda 10 minutos y «Descartar» la quita del todo. Son una ayuda: no hace falta seguir el orden.
            </p>
          ),
        },
        {
          title: 'Los dos porcentajes',
          body: (
            <p>
              «Información recogida» dice cuánto se sabe: requisitos confirmados entre los que se aplican. «Viabilidad técnica» dice si se puede hacer: conexiones claras entre
              todas las necesarias. Tócalos para ver qué falta en cada área, cambiar el tipo de proyecto o marcar algo como «No aplica».
            </p>
          ),
        },
        {
          title: 'La ficha',
          body: (
            <p>
              Se rellena sola unos segundos después de cada tema. Las comillas llevan al momento en que se dijo. Lo que corriges o quitas no lo vuelve a cambiar la IA. Toca el
              nombre de una voz para decir quién es.
            </p>
          ),
        },
        {
          title: 'Programas que conectar',
          body: (
            <p>
              Cada programa del cliente con el que habría que conectarse. «Investigar» busca su API mientras seguís hablando. También puedes tocar los tres puntos de una frase y
              elegir «Investigar API». El resultado cambia la viabilidad técnica.
            </p>
          ),
        },
        {
          title: 'Cómo resolverlo',
          body: (
            <p>
              Con «Evaluar viabilidad» se comparan varias formas de resolver un problema: qué complejidad tienen, de qué dependen, qué pedir al cliente y cuál conviene. Se puede
              empezar desde una frase o desde una pregunta roja. «Elegir esta» guarda la decisión.
            </p>
          ),
        },
        {
          title: 'Cierre',
          body: (
            <p>
              Al terminar, el acta se escribe sola en un par de minutos: resumen, 17 apartados y en qué punto queda. Verde, para presupuestar. Amarillo, falta información del
              cliente. Naranja, falta investigar o probar algo. Rojo, hay que replantear la solución. Todo se puede corregir y no se pierde al actualizarla.
            </p>
          ),
        },
        {
          title: 'Pedir al cliente',
          body: (
            <p>
              Todo lo que falta está en una sola lista. «Copiar para el cliente» prepara el mensaje; lo envías tú. Marca lo que vaya llegando y el estado cambia solo. Cada duda
              técnica tiene quién se encarga y qué tiene que hacer.
            </p>
          ),
        },
        {
          title: 'Si se va internet',
          body: (
            <p>
              Se sigue grabando y lo pendiente se guarda en el navegador hasta que vuelve la conexión. Los trozos que no se pudieron transcribir en el momento se completan solos
              después, desde el audio.
            </p>
          ),
        },
        {
          title: 'Corregir la transcripción',
          body: <p>Toca el lápiz al lado de una frase para corregirla. Lo que corriges a mano no se vuelve a cambiar. Las grabaciones, abajo del todo, se pueden escuchar, descargar y borrar.</p>,
        },
        {
          title: 'Videollamada o presencial',
          body: <p>El tipo se deduce del calendario. Si no es correcto, cámbialo arriba: de eso depende cómo se graba la reunión.</p>,
        },
      ]}
    />
  )
}

export function TutorialApis() {
  return (
    <TutorialButton
      title="Biblioteca de APIs"
      intro="Con qué programas nos podemos conectar y qué lo demuestra."
      steps={[
        {
          title: 'Investigar una',
          body: (
            <p>
              Pon el programa y qué hay que poder hacer. En unos minutos sale quién lo fabrica, si tiene API, su documentación, permisos, costes y alternativas. También se puede
              empezar desde la sala de una auditoría, tocando una frase de la conversación.
            </p>
          ),
        },
        {
          title: 'Los cuatro colores',
          body: (
            <p>
              Verde, probado: lo hemos hecho funcionar nosotros y lo marca una persona. Azul, documentado: lo dice la documentación oficial. Naranja, incierto: falta
              confirmarlo. Rojo, bloqueado: una fuente dice que no se puede. Sin un enlace que lo demuestre, nada pasa de naranja.
            </p>
          ),
        },
        {
          title: '«API no localizada»',
          body: <p>Quiere decir que no la hemos encontrado, no que no exista. «Preparar correo al fabricante» deja un borrador para preguntarlo: lo revisas y lo envías tú.</p>,
        },
        {
          title: 'La próxima vez',
          body: (
            <p>
              Si el programa ya está aquí, se recupera al momento. Cuando han pasado más de 3 meses o se piden operaciones nuevas, se vuelve a comprobar solo y se dice qué ha
              cambiado.
            </p>
          ),
        },
      ]}
    />
  )
}
