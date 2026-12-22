import TutorialButton from '@/components/marketing/TutorialButton'

/** Tutorial del dashboard principal. Si cambia la pantalla, se cambia aquí. */
export default function DashboardTutorial() {
  return (
    <TutorialButton
      title="Cómo funciona el Dashboard"
      intro="La foto del negocio y los planes del equipo en una sola pantalla."
      steps={[
        {
          title: 'Objetivo anual',
          body: (
            <>
              <p>El anillo y la barra enseñan lo cobrado en banco desde el 1 de enero. El verde claro es lo que sumarías si cobras las facturas pendientes.</p>
              <p>La marca «Hoy tocaría» dice cuánto habría que llevar a estas alturas para llegar justo al 31 de diciembre. Si el verde oscuro la pasa, vais por delante. La meta se cambia con el lápiz.</p>
            </>
          ),
        },
        {
          title: 'Objetivos del equipo',
          body: (
            <>
              <p>Pulsa el botón «+» de la tarjeta del objetivo anual, ponle título, fecha límite y las tareas, cada una con su persona. Al tachar una tarea, el porcentaje sube; si la destachas, baja.</p>
              <p>Todas las tareas pesan lo mismo. En los tres puntos puedes editar o borrar. Estas tareas son propias del objetivo: no aparecen en el módulo Tareas.</p>
            </>
          ),
        },
        {
          title: 'Elegir las fechas',
          body: (
            <p>Cada analítica tiene su filtro junto al título: atajos (7 días, este mes, este año…) o un «Desde» y «Hasta» a tu gusto. La flecha pliega la caja.</p>
          ),
        },
        {
          title: 'Analítica financiera',
          body: (
            <>
              <p>«Facturado» son las facturas enviadas y «Gastos», las salidas del banco, en las fechas elegidas. «En banco hoy» y «Clientes actuales» son siempre los de ahora.</p>
              <p>Bajo los clientes y proyectos ves el pago inicial y la mensualidad. La gráfica va por meses completos: con menos de seis meses elegidos, enseña los doce que acaban en esas fechas.</p>
            </>
          ),
        },
        {
          title: 'Analítica de leads',
          body: (
            <>
              <p>Pulsa cualquier número para ver los nombres. «Cliente ganado» es quien ya tiene proyecto en marcha, contrato firmado o primera factura cobrada; «cerrado», con la segunda factura cobrada y el proyecto terminado. «En reunión ahora» es la columna del pipeline a día de hoy.</p>
              <p>En «Rentabilidad por canal», «€ / €» es lo que vuelve por cada euro invertido y el ROI, la ganancia sobre la inversión. El botón «Costes» corrige la inversión del mes en que acaban las fechas elegidas.</p>
            </>
          ),
        },
      ]}
    />
  )
}
