import { catalogo, ponerPrefijos, resumenClientes, type DepsUnificado } from '@/lib/retencion/mcp/unificado'

/**
 * El MCP único de clientes, dentro del MCP del CRM: dos herramientas en vez de las decenas que suman los
 * clientes, porque ChatGPT y otros se atascan con listas de más de cien.
 */

export async function listarClientes(deps: DepsUnificado, buscado: string) {
  const entradas = ponerPrefijos(await deps.listar())
  const b = buscado.trim().toLowerCase()
  const elegidas = b ? entradas.filter((e) => `${e.cliente} ${e.conector} ${e.prefijo}`.toLowerCase().includes(b)) : entradas
  if (b && !elegidas.length) return { ok: false, error: `Ningún cliente se llama «${buscado}». Hay: ${entradas.map((e) => `${e.cliente} (${e.conector})`).join(', ') || 'ninguno'}.` }
  if (!b) return { ok: true, clientes: resumenClientes(elegidas).map((c, i) => ({ ...c, conector: elegidas[i].conector })) }
  // Con un cliente concreto: también los parámetros de cada herramienta
  const publicas = catalogo(elegidas)
  return {
    ok: true,
    clientes: resumenClientes(elegidas).map((c, i) => ({
      ...c,
      conector: elegidas[i].conector,
      herramientas: publicas
        .filter((h) => h.entrada.id === elegidas[i].id)
        .map((h) => ({ nombre: h.nombre, para_que: h.herramienta.description, parametros: h.herramienta.inputSchema })),
    })),
  }
}

export async function consultarCliente(deps: DepsUnificado, herramienta: string, argumentos: Record<string, unknown>) {
  const publicas = catalogo(ponerPrefijos(await deps.listar()))
  const h = publicas.find((x) => x.nombre === herramienta)
  if (!h) return { ok: false, error: `No existe «${herramienta}». Mira los nombres exactos con clientes_listar.` }
  const r = await deps.llamar(h.entrada, h.herramienta.name, argumentos)
  if (!r.ok) return { ok: false, error: `No se pudo consultar a ${h.entrada.cliente}: ${r.error}` }
  return { ok: !r.esError, cliente: h.entrada.cliente, resultado: r.resultado }
}
