import TutorialButton from '@/components/marketing/TutorialButton'

/** Tutorial de Proyectos. Si cambia la pantalla, se cambia aquí. */
export default function ProyectosTutorial({ isAdmin, showMoney }: { isAdmin: boolean; showMoney: boolean }) {
  return (
    <TutorialButton
      title="Cómo funciona Proyectos"
      intro="Los proyectos de los clientes y el trabajo interno de la empresa."
      steps={[
        {
          title: 'Las tarjetas',
          body: (
            <>
              <p>Cada tarjeta es un proyecto de un cliente: su estado, las tareas abiertas y hechas, y quién lo lleva. Púlsala para abrirlo.</p>
              <p>Un proyecto en marcha es un cliente: así se cuenta también en Marketing, el embudo y Finanzas.{showMoney ? ' Arriba tienes las cifras de todos juntos.' : ''}</p>
            </>
          ),
        },
        {
          title: 'Quién lleva cada proyecto',
          body: isAdmin ? (
            <>
              <p>Pulsa «Asignar persona» en la tarjeta (o «Personas» dentro del proyecto), marca a quien toque y guarda. Puedes elegir a varias.</p>
              <p>Quien esté marcado ve el proyecto y puede recibir sus tareas. Si lo quitas, deja de verlo, pero las tareas que tenía siguen a su nombre: pásalas a otra persona.</p>
            </>
          ) : (
            <p>En la tarjeta ves los nombres de quien lo lleva. Solo ves los proyectos en los que estás. Si te falta alguno, pide a un administrador que te añada.</p>
          ),
        },
        {
          title: 'El botón Buffalo AI',
          body: (
            <>
              <p>Es el proyecto interno: las tareas de la propia empresa, que no son de ningún cliente. El número son las tareas abiertas.</p>
              <p>No tiene importe ni cuenta como cliente. Por lo demás funciona igual: personas, tablero, calendario y Gantt.{isAdmin ? '' : ' Solo lo ves si un administrador te ha añadido.'}</p>
            </>
          ),
        },
        {
          title: 'Dentro de un proyecto',
          body: (
            <>
              <p>«Dashboard» enseña cómo va y «Zona de trabajo», las tareas. Al crear una, elige en «Para quién» a una o varias personas del proyecto.</p>
              <p>Esas tareas también salen en el módulo Tareas, y se pueden pedir por WhatsApp al agente de IA.</p>
            </>
          ),
        },
      ]}
    />
  )
}
