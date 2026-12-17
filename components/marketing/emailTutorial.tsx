import type { TutorialStep } from '@/components/marketing/TutorialButton'

/** Tutorial de Marketing → Outbound → Email outreach. */
export const EMAIL_TUTORIAL: TutorialStep[] = [
  {
    title: 'Qué es Email outreach',
    body: (
      <p>
        El cold email que mandamos con <strong>Warmbly</strong>. El CRM le pide los datos solo cada 2 horas (o al pulsar actualizar) y los junta con lo que
        pasa después en el CRM: reuniones, propuestas y clientes. Lo que manda es la <strong>reunión</strong>, no la apertura.
      </p>
    ),
  },
  {
    title: 'Filtros de arriba',
    body: (
      <p>
        Las <strong>fechas</strong> mandan sobre todo lo que ves. Con el desplegable eliges un <strong>nicho</strong> (fincas, inmobiliarias…), que sale del
        nombre de la campaña. <strong>Objetivo</strong> guarda cuántas reuniones queréis al mes y <strong>Costes</strong> apunta lo que se gasta (Evaboot,
        dominios, buzones).
      </p>
    ),
  },
  {
    title: 'Las cifras',
    body: (
      <>
        <p>
          Las cuatro tarjetas: <strong>reuniones</strong> agendadas, <strong>respuestas positivas</strong>, <strong>coste por reunión</strong> y propuestas y
          clientes del embudo.
        </p>
        <p>
          Debajo, el <strong>embudo</strong> del canal, la <strong>salud de los envíos</strong> (verde bien, ámbar vigilar, rojo mal) y la tabla por campaña:
          pulsa una para ver cada email de la secuencia y sus versiones A/B.
        </p>
      </>
    ),
  },
  {
    title: 'Respuestas positivas (webhook)',
    body: (
      <>
        <p>
          Cuando alguien contesta en positivo, Warmbly avisa al CRM al momento: se crea o se actualiza su <strong>lead</strong> como <strong>caliente</strong>{' '}
          (si ya estaba en reunión o más adelante, no se toca), la respuesta queda en su <strong>historial</strong> y os llega un correo «🔥 Respuesta
          positiva» con el enlace a la ficha.
        </p>
        <p>
          En la tarjeta tienes la <strong>dirección</strong> para pegar en Warmbly, si el <strong>secreto</strong> está puesto (punto verde) y las últimas
          llamadas: <em>Lead guardado</em>, <em>Repetido</em>, <em>Ignorado</em> (no era positiva), <em>Firma mala</em> (el secreto no coincide) o{' '}
          <em>Error</em>.
        </p>
      </>
    ),
  },
  {
    title: 'Qué hacer después',
    body: (
      <>
        <p>
          Contesta las positivas <strong>desde Warmbly</strong> el mismo día: el CRM nunca escribe al prospecto. Los avisos de abajo te dicen si alguna lleva
          más de 24 h sin respuesta.
        </p>
        <p>
          En <strong>Leads del canal</strong> ves quién ha llegado por email; si alguno está mal atribuido, pulsa su etiqueta y corrige el canal.
        </p>
      </>
    ),
  },
]
