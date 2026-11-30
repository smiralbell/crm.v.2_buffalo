import { describe, expect, it } from 'vitest'
import { DEFAULT_WEB_SITES, hostRegex, mergeByKey, resolveProperties, sumRows, webSitesFromEnv } from '@/lib/marketing/search-console.types'

const site = (id: string) => DEFAULT_WEB_SITES.find((s) => s.id === id)!

describe('search-console.types', () => {
  it('con propiedad de dominio filtra por host; sin ella usa la de prefijo', () => {
    const dom = ['sc-domain:buffaloia.com', 'https://academy.buffaloia.com/']
    expect(resolveProperties(site('all'), dom)).toEqual([{ siteUrl: 'sc-domain:buffaloia.com', hostFilter: null }])
    expect(resolveProperties(site('academy'), dom)).toEqual([{ siteUrl: 'sc-domain:buffaloia.com', hostFilter: 'academy.buffaloia.com' }])
    const pre = ['https://www.buffaloia.com/', 'https://creative.buffaloia.com/']
    expect(resolveProperties(site('main'), pre)).toEqual([{ siteUrl: 'https://www.buffaloia.com/', hostFilter: null }])
    expect(resolveProperties(site('creative'), pre)).toEqual([{ siteUrl: 'https://creative.buffaloia.com/', hostFilter: null }])
    expect(resolveProperties(site('academy'), pre)).toEqual([])
    expect(resolveProperties(site('all'), pre)).toHaveLength(2)
  })

  it('regex de host', () => {
    const re = new RegExp(hostRegex('buffaloia.com'))
    expect(re.test('https://www.buffaloia.com/blog/x')).toBe(true)
    expect(re.test('https://buffaloia.com')).toBe(true)
    expect(re.test('https://academy.buffaloia.com/')).toBe(false)
  })

  it('suma con posición ponderada y une por clave', () => {
    expect(sumRows([{ clicks: 10, impressions: 100, position: 4 }, { clicks: 0, impressions: 300, position: 12 }])).toEqual({ clicks: 10, impressions: 400, ctr: 2.5, position: 10 })
    expect(sumRows([])).toEqual({ clicks: 0, impressions: 0, ctr: null, position: null })
    const m = mergeByKey([{ keys: ['2026-11-01'], clicks: 1, impressions: 10, position: 5 }, { keys: ['2026-11-01'], clicks: 2, impressions: 10, position: 7 }])
    expect(m).toEqual([{ key: '2026-11-01', totals: { clicks: 3, impressions: 20, ctr: 15, position: 6 } }])
  })

  it('webs desde la variable de entorno', () => {
    expect(webSitesFromEnv('')).toBe(DEFAULT_WEB_SITES)
    expect(webSitesFromEnv('Principal=https://buffaloia.com/,Cursos=academy.buffaloia.com')).toEqual([
      { id: 'all', label: 'Toda la web', host: null },
      { id: 'principal', label: 'Principal', host: 'buffaloia.com' },
      { id: 'cursos', label: 'Cursos', host: 'academy.buffaloia.com' },
    ])
  })
})
