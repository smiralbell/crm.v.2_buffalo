import { describe, expect, it } from 'vitest'
import type { UnifItem } from './normas-filtro'
import {
  aplicarDictamen,
  aplicarLoQueDijoElEquipo,
  grupoDe,
  paraDecidirSolos,
  parseDictamenes,
  puntosParaJuez,
  resolverVotos,
  type Dictamen,
} from './normas-juez'

const punto = (o: Partial<UnifItem> = {}): UnifItem => ({
  id: 'i1',
  tipo: 'norma',
  regla: 'El agente trata de usted.',
  area: '',
  canal: 'todos',
  gravedad: 'media',
  fecha: null,
  fuentes: ['1'],
  accion: 'nueva',
  norma: null,
  motivo: '',
  contexto: '',
  como_comprobar: '',
  original: null,
  decision: 'pendiente',
  ...o,
})
const voto = (v: Dictamen['voto'], o: Partial<Dictamen> = {}): Dictamen => ({ voto: v, contexto: false, porque: 'porque sí', regla: '', ...o })

describe('doble confirmación', () => {
  it('si los dos coinciden, se decide sin desempate', () => {
    expect(resolverVotos(punto(), voto('si'))).toEqual({ que: 'norma' })
    expect(resolverVotos(punto({ tipo: 'descartar' }), voto('no'))).toEqual({ que: 'descartada' })
    expect(resolverVotos(punto({ tipo: 'referencia' }), voto('no', { contexto: true }))).toEqual({ que: 'referencia' })
    // Lo interno que no ayuda a entender ninguna conversación no se guarda (cada referencia cuesta en cada revisión)
    expect(resolverVotos(punto({ tipo: 'referencia' }), voto('no'))).toEqual({ que: 'descartada' })
  })

  it('si no coinciden manda el desempate, y sin desempate claro se pregunta', () => {
    expect(resolverVotos(punto({ tipo: 'referencia' }), voto('si'), voto('si'))).toEqual({ que: 'norma' })
    expect(resolverVotos(punto(), voto('no'), voto('no'))).toEqual({ que: 'descartada' })
    expect(resolverVotos(punto(), voto('no'), voto('duda', { porque: 'No se sabe' }))).toEqual({ que: 'preguntar', porque: 'No se sabe' })
    expect(resolverVotos(punto(), voto('duda')).que).toBe('preguntar')
    expect(resolverVotos(punto(), undefined).que).toBe('preguntar')
  })

  it('algo grave no se descarta sin acuerdo', () => {
    expect(resolverVotos(punto({ gravedad: 'alta' }), voto('no'), voto('no')).que).toBe('preguntar')
    // Si nadie ha dicho que sí, se descarta aunque venga como grave
    expect(resolverVotos(punto({ gravedad: 'alta', tipo: 'descartar' }), voto('no'))).toEqual({ que: 'descartada' })
  })

  it('un dato que resulta ser norma se escribe como norma', () => {
    const r = aplicarDictamen(punto({ tipo: 'referencia', regla: 'Ahora se trata de usted.' }), voto('si', { regla: 'El agente trata de usted.' }), voto('si', { regla: 'El agente trata de usted.' }))
    expect(r).toMatchObject({ tipo: 'norma', accion: 'nueva', regla: 'El agente trata de usted.', juez: { voto: 'si', desempate: 'si' } })
    expect(r.duda).toBeUndefined()
  })

  it('lee los votos aunque vengan con tilde, y lo ilegible es duda', () => {
    const m = parseDictamenes([{ n: 'i1', voto: 'Sí' }, { n: 'i2', voto: 'quizá' }, { voto: 'no' }, 'basura'])
    expect(m.get('i1')?.voto).toBe('si')
    expect(m.get('i2')?.voto).toBe('duda')
    expect(m.size).toBe(2)
  })

  it('las normas que ya están activas no se vuelven a juzgar', () => {
    const normas = [{ code: 'A-001', estado: 'activa' as const, regla: 'El agente trata de usted.' }]
    const items = [
      punto({ id: 'a-A-001', accion: 'modificar', norma: 'A-001', regla: 'El agente trata siempre de usted.' }),
      punto({ id: 'i2', accion: 'modificar', norma: 'A-001' }),
      punto({ id: 'i3', accion: 'ya_existe', norma: 'A-001' }),
      punto({ id: 'i4', accion: 'retirar', norma: 'A-001' }),
      punto({ id: 'i5' }),
    ]
    expect(puntosParaJuez(items, normas).map((i) => i.id)).toEqual(['i5'])
  })

  it('guarda solo lo claro y deja las dudas, las contradicciones y los borrados', () => {
    const juez = { voto: 'si' as const, porque: '' }
    const items = [
      punto({ id: 'i1', juez }),
      punto({ id: 'i2', tipo: 'descartar', juez: { voto: 'no', porque: '' } }),
      punto({ id: 'i3', juez, duda: '¿Es norma?' }),
      punto({ id: 'i4', juez, choques: [{ norma: null, punto: 'i5', texto: '', explicacion: '' }] }),
      punto({ id: 'i5', juez }),
      punto({ id: 'i6', accion: 'retirar', norma: 'A-001' }),
      punto({ id: 'i7' }),
      punto({ id: 'a-A-002', accion: 'modificar', norma: 'A-002' }),
    ]
    expect(paraDecidirSolos(items, [])).toEqual([
      { id: 'i1', decision: 'norma' },
      { id: 'i2', decision: 'descartada' },
      { id: 'a-A-002', decision: 'norma' },
    ])
  })

  it('respeta lo que ya dijo el equipo', () => {
    const [no, quitada, otra] = aplicarLoQueDijoElEquipo(
      [punto({ id: 'i1', regla: 'El agente pide el DNI.' }), punto({ id: 'i2', regla: 'El agente tutea.' }), punto({ id: 'i3' })],
      ['el agente pide el dni'],
      [{ code: 'A-003', regla: 'El agente tutea.' }]
    )
    expect(no.tipo).toBe('descartar')
    expect(no.juez?.voto).toBe('no')
    expect(quitada.duda).toContain('A-003')
    expect(otra.juez).toBeUndefined()
  })

  it('reparte los puntos en las cajas de la pantalla', () => {
    expect(grupoDe(punto())).toBe('preguntar')
    expect(grupoDe(punto({ decision: 'norma' }))).toBe('norma')
    expect(grupoDe(punto({ decision: 'descartada' }))).toBe('no')
    expect(grupoDe(punto({ decision: 'referencia' }))).toBe('no')
    expect(grupoDe(punto({ accion: 'ya_existe', norma: 'A-001' }))).toBe('igual')
    expect(grupoDe(punto({ accion: 'retirar', decision: 'descartada' }))).toBe('igual')
    expect(grupoDe(punto({ accion: 'retirar', decision: 'retirada' }))).toBe('no')
  })
})
