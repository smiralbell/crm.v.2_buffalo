import { describe, expect, it } from 'vitest'
import { elegirFuentes, herramientasSinContar, tipoDeFuente } from './census'
import type { SourceMap } from './types'

const src = (fuente: string, list_tool: string, extra: Partial<SourceMap> = {}): SourceMap => ({
  fuente,
  servidor: 's',
  list_tool,
  list_args: {},
  items_path: null,
  id_field: 'id',
  date_field: null,
  date_filter: true,
  page_mode: 'none',
  page_size: 50,
  detail_tool: null,
  detail_id_arg: null,
  ...extra,
})

describe('varias cosas por persona: conversaciones, mensajes y llamadas', () => {
  it('separa las llamadas de lo demás', () => {
    expect(tipoDeFuente({ fuente: 'llamadas' })).toBe('llamadas')
    expect(tipoDeFuente({ fuente: 'conversaciones' })).toBe('conversaciones')
    expect(tipoDeFuente({ fuente: 'conversaciones y llamadas' })).toBe('conversaciones')
  })

  it('una aproximación de llamadas NO se tira porque las conversaciones sean exactas', () => {
    const r = elegirFuentes([src('conversaciones', 'a'), src('llamadas', 'b', { aproximado: true })])
    expect(r.map((s) => s.fuente)).toEqual(['conversaciones', 'llamadas'])
  })

  it('una aproximación del mismo tipo que otra exacta sí sobra', () => {
    const r = elegirFuentes([src('conversaciones', 'a'), src('leads', 'b', { aproximado: true })])
    expect(r.map((s) => s.fuente)).toEqual(['conversaciones'])
  })

  it('si todo es aproximado, se queda todo', () => {
    expect(elegirFuentes([src('conversaciones', 'a', { aproximado: true }), src('llamadas', 'b', { aproximado: true })])).toHaveLength(2)
  })

  it('avisa de herramientas que listan cosas y no se cuentan', () => {
    const catalog = [{ tools: [{ name: 'listar_conversaciones' }, { name: 'listar_llamadas' }, { name: 'ver_llamada' }, { name: 'buscar_mensajes' }, { name: 'ver_precios' }] }]
    const usadas = [src('conversaciones', 'listar_conversaciones', { detail_tool: 'ver_conversacion' })]
    expect(herramientasSinContar(catalog, usadas)).toEqual(['listar_llamadas', 'buscar_mensajes'])
    expect(herramientasSinContar(catalog, [...usadas, src('llamadas', 'listar_llamadas'), src('mensajes', 'buscar_mensajes')])).toEqual([])
  })
})
