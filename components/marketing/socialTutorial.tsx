import type { TutorialStep } from '@/components/marketing/TutorialButton'

/** Tutorial de Marketing → Orgánico (redes sociales). */
export const SOCIAL_TUTORIAL: TutorialStep[] = [
  {
    title: 'Qué es Orgánico',
    body: (
      <>
        <p>
          Todo lo que no es publicidad pagada: la <strong>web</strong> y las <strong>redes sociales</strong>. Arriba tienes <strong>Total</strong> (todas las
          redes juntas) y una pestaña para cada red: Instagram, YouTube Shorts, TikTok y LinkedIn.
        </p>
        <p>Instagram se trae solo de Meta cada 3 horas. YouTube y TikTok llegarán desde Zernio, y LinkedIn se apunta a mano.</p>
      </>
    ),
  },
  {
    title: 'Elige las fechas',
    body: (
      <p>
        Con el filtro de fechas de arriba eliges <strong>Últimos 7 días</strong>, <strong>30 días</strong>, este mes… o <strong>Personalizado</strong>. Todo
        cambia con esas fechas. «Vs periodo anterior» compara con los mismos días justo antes.
      </p>
    ),
  },
  {
    title: 'Pulsa las tarjetas de arriba',
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Leads:</strong> quién ha llegado por esa red, con su ficha y si está en reunión.
        </li>
        <li>
          <strong>Piezas publicadas:</strong> todas las publicaciones con sus números. Puedes ordenarlas por cualquier columna.
        </li>
        <li>
          <strong>Visualizaciones:</strong> las mismas piezas, de más a menos vistas.
        </li>
        <li>
          <strong>Seguidores:</strong> los ganados cada día.
        </li>
      </ul>
    ),
  },
  {
    title: 'La gráfica: como Search Console',
    body: (
      <>
        <p>
          Cada tarjeta de color es una métrica. <strong>Púlsala para ver o quitar su línea</strong>. Puedes juntar varias, por ejemplo visualizaciones e
          interacciones.
        </p>
        <p>Cada pieza cuenta el día en que se publicó, con todo lo que lleva acumulado hasta hoy.</p>
      </>
    ),
  },
  {
    title: 'Mejores piezas y qué funciona',
    body: (
      <>
        <p>
          <strong>Mejores piezas</strong> se puede ordenar por vistas, interacción, guardados o compartidos. Guardados y compartidos dicen qué contenido
          es útil de verdad.
        </p>
        <p>
          <strong>Qué funciona</strong> compara grupos (formato, día, hora, pilar) con la media: <strong>1,5x</strong> es un 50 % más de vistas que la media;{' '}
          <strong>0,7x</strong>, un 30 % menos.
        </p>
      </>
    ),
  },
  {
    title: 'Calendario, Markdown y sincronizar',
    body: (
      <>
        <p>
          <strong>Calendario y resultados</strong> une cada pieza de Planificación con su publicación real y avisa de las atrasadas.
        </p>
        <p>
          <strong>Markdown</strong> saca todo lo de la pantalla en texto para pegarlo en Claude y pedirle ideas. El botón de <strong>Instagram</strong> trae los
          datos al momento sin esperar a las 3 horas.
        </p>
      </>
    ),
  },
]
