import { describe, expect, it } from 'vitest'
import { brainFileName, brainToMarkdown } from './brain-doc'
import { buildBrain, normalizeFacts } from './brain-format'

describe('cerebro como documento', () => {
  const facts = normalizeFacts({
    herramientas: [{ nombre: 'reservar_cita', que_hace: 'Reserva una cita', efecto_real: true, destino: 'Agenda', detalle: 'Solo de lunes a viernes.', fuentes: ['org/repo/a.ts'], cita: 'solo de lunes a viernes' }],
    normas_propuestas: [{ regla: 'No dar precios', area: 'Precios', canal: 'WhatsApp', gravedad: 'alta', origen: 'org/repo/prompt.ts' }],
  })
  const brain = { ...buildBrain(facts, { resumen: 'Agente de una clínica.', identidad: { negocio: 'Clínica Sol' }, huecos: ['No consta el horario de agosto'] }) }

  it('incluye el resumen, el detalle, las fuentes, las normas y los huecos', () => {
    const md = brainToMarkdown(brain, { proyecto: 'Clínica Sol', version: 3, fecha: new Date('2026-12-09T10:00:00Z') })
    expect(md).toContain('# Cerebro de Clínica Sol')
    expect(md).toContain('Versión 3')
    expect(md).toContain('Agente de una clínica.')
    expect(md).toContain('### reservar_cita')
    expect(md).toContain('**Efecto real** → Agenda')
    expect(md).toContain('Solo de lunes a viernes.')
    expect(md).toContain('Fuentes: org/repo/a.ts')
    expect(md).toContain('No dar precios')
    expect(md).toContain('No consta el horario de agosto')
  })

  it('no pone secciones vacías', () => {
    const md = brainToMarkdown(brain, { proyecto: 'X', version: 1 })
    expect(md).not.toContain('## Agentes')
    expect(md).not.toContain('## Cobertura')
  })

  it('el nombre del archivo es seguro', () => {
    expect(brainFileName('Clínica Sol / Ñandú', 3)).toBe('cerebro-clinica-sol-nandu-v3.md')
    expect(brainFileName('???', 1)).toBe('cerebro-proyecto-v1.md')
  })
})
