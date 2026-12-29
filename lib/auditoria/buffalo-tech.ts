/**
 * Lo que Buffalo ya sabe hacer y tiene en marcha. Lo lee la IA al evaluar cómo resolver un
 * problema, para proponer primero lo que ya funciona. Solo cosas reales: si se añade una
 * tecnología nueva al CRM o a los proyectos, se apunta aquí.
 */
export const TECNOLOGIA_BUFFALO: { nombre: string; para: string }[] = [
  { nombre: 'Agentes de voz con Retell', para: 'atender y hacer llamadas, sacar datos de la llamada, pasarla a una persona, resumen por correo' },
  { nombre: 'Agentes de chat por WhatsApp (Evolution API) y en la web', para: 'responder dudas, cualificar, recoger pedidos o citas, con notas de voz e imágenes' },
  { nombre: 'Base de conocimiento (RAG)', para: 'que la IA conteste con los documentos del cliente y diga de dónde lo saca' },
  { nombre: 'Lectura de documentos con modelos de IA (OpenRouter)', para: 'sacar datos de correos, PDF, fotos y albaranes y dejarlos en borrador para que alguien los revise' },
  { nombre: 'Sistemas a medida en Node, Next.js y PostgreSQL', para: 'paneles, CRM, pantallas de revisión, avisos y procesos programados' },
  { nombre: 'Conexiones por API, webhooks y OAuth', para: 'unir el sistema con los programas del cliente; ya hechas con Google Calendar, Gmail, Drive, Cal.com, Meta y banca (Enable Banking)' },
  { nombre: 'Transcripción en catalán y castellano (Soniox, Fireflies)', para: 'pasar a texto reuniones y audios separando quién habla' },
  { nombre: 'Servidores MCP de solo lectura', para: 'que el cliente consulte su sistema desde ChatGPT o Claude' },
  { nombre: 'Vigilancia de producción (Retención)', para: 'detectar errores en los sistemas entregados y avisar' },
]
