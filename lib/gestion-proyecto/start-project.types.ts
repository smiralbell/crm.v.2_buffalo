/** Tipos de servicio de un proyecto (los que acepta la tabla proyectos). */
export const PROJECT_SERVICE_TYPES = [
  { id: 'voice_agent', label: 'Agente de voz' },
  { id: 'text_agent', label: 'Agente de texto' },
  { id: 'dashboard_app', label: 'Dashboard / app' },
  { id: 'automation', label: 'Automatización' },
  { id: 'lead_gen', label: 'Captación de leads' },
  { id: 'geo_seo', label: 'GEO / SEO' },
] as const
