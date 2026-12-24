/**
 * Límites del MCP del CRM. Puede hacer de todo menos tres cosas, que solo se hacen en el CRM:
 *  - ver o cambiar contraseñas, claves y tokens (ni los suyos ni los de nadie);
 *  - tocar su propio registro, sus borrados pendientes o su acceso;
 *  - usar SQL que se salga de la base de datos (leer archivos, ejecutar programas, crear funciones…).
 */

/** Columnas o campos con contraseñas, claves o tokens. */
const SECRETO = /password|passwd|secret|_enc$|token_hash|access_?token|refresh_?token|callback_?token|api_?key|retell_?key|private_?key|credential/i

/** Copias internas de filas enteras (para deshacer, auditar o confirmar): pueden llevar claves dentro. */
const COPIAS = new Set(['agent_undo_log.steps', 'telegram_agent_audit.result', 'telegram_agent_pending.result', 'telegram_agent_pending.preview'])

export const columnaProtegida = (tabla: string, columna: string) => esSecreto(columna) || COPIAS.has(`${tabla}.${columna}`)

export function esSecreto(nombre: string): boolean {
  return SECRETO.test(nombre)
}

/** Quita el valor de cualquier campo secreto, a cualquier profundidad. */
export function taparSecretos(valor: unknown, nivel = 0): unknown {
  if (nivel > 12) return valor
  if (Array.isArray(valor)) return valor.map((v) => taparSecretos(v, nivel + 1))
  if (valor && typeof valor === 'object' && !(valor instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(valor)) {
      const oculto = esSecreto(k) && v !== null && v !== '' && typeof v !== 'boolean' && typeof v !== 'number'
      out[k] = oculto ? '[oculto]' : taparSecretos(v, nivel + 1)
    }
    return out
  }
  return valor
}

/** Tablas que el MCP no puede cambiar: usuarios y contraseñas, accesos, y su propio registro y confirmaciones. */
const TABLAS_CERRADAS = new Set([
  'crm_users',
  'crm_mcp_enlaces',
  'retencion_mcp_unificado',
  'retencion_mcp_servers',
  'telegram_agent_audit',
  'telegram_agent_pending',
  'agent_undo_log',
])

/** Órdenes que salen de los datos del CRM o cambian cómo trabaja la base de datos. Solo cuentan al principio («ON CONFLICT DO» vale). */
const ORDEN_PROHIBIDA = /^(copy|do|call|prepare|execute|deallocate|listen|notify|load|set|reset|begin|commit|rollback|grant|revoke|security|import|vacuum|cluster|checkpoint|lock|reassign)\b/i

/** Funciones y objetos que leen archivos, abren conexiones, montan SQL como texto o enseñan datos por la puerta de atrás. */
const SQL_PROHIBIDO =
  /\b(security\s+definer|(alter|create|drop)\s+(or\s+replace\s+)?(system|function|procedure|routine|trigger|event\s+trigger|extension|role|user|group|rule|server|foreign|language|database|policy|publication|subscription)|pg_read_\w+|pg_ls_\w+|pg_stat_file|pg_stats\w*|pg_statistic\w*|pg_stat_activity|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_authid|pg_shadow|pg_user_mapping\w*|lo_\w+|dblink\w*|\w+_to_xml\w*|set_config)\b/i

/**
 * El SQL sin comentarios ni textos entre comillas simples, para mirar solo las órdenes y los nombres.
 * Se lee carácter a carácter como lo hace Postgres: con expresiones regulares, un «'--'» o un «"a'b"»
 * bastaría para esconder el resto de la consulta.
 */
export function soloOrdenes(sql: string, textos?: string[]): string {
  let out = ''
  let i = 0
  while (i < sql.length) {
    const dos = sql.slice(i, i + 2)
    if (dos === '--') {
      while (i < sql.length && sql[i] !== '\n') i++
      out += ' '
    } else if (dos === '/*') {
      let nivel = 1
      i += 2
      while (i < sql.length && nivel > 0) {
        const par = sql.slice(i, i + 2)
        if (par === '/*' || par === '*/') {
          nivel += par === '/*' ? 1 : -1
          i += 2
        } else i++
      }
      out += ' '
    } else if (sql[i] === "'") {
      // E'…' admite \' dentro; el texto normal, no
      const conBarra = /(^|[^a-z0-9_$])e$/i.test(out.slice(-2))
      const desde = i++
      while (i < sql.length) {
        if (conBarra && sql[i] === '\\') i += 2
        else if (sql[i] === "'" && sql[i + 1] === "'") i += 2
        else if (sql[i] === "'") break
        else i++
      }
      i++
      textos?.push(sql.slice(desde, i))
      out += "''"
    } else if (sql[i] === '"') {
      const fin = sql.indexOf('"', i + 1)
      textos?.push(fin < 0 ? sql.slice(i) : sql.slice(i, fin + 1))
      out += fin < 0 ? sql.slice(i) : sql.slice(i, fin + 1)
      i = fin < 0 ? sql.length : fin + 1
    } else out += sql[i++]
  }
  return out
}

function conMarcaEnTexto(sql: string): boolean {
  const textos: string[] = []
  soloOrdenes(sql, textos)
  return textos.some((t) => /--|\/\*|\*\//.test(t))
}

/** El mismo SQL sin comentarios: es lo que se comprueba y también lo que se ejecuta. */
export function sinComentarios(sql: string): string {
  const textos: string[] = []
  // Cada texto deja su hueco en el resultado: '' si va entre comillas simples, entero si son dobles
  const limpio = soloOrdenes(sql, textos)
  let i = 0
  return limpio.replace(/''|"[^"]*"?/g, () => textos[i++] ?? '').trim()
}

const menciona = (sql: string, nombre: string) => new RegExp(`(^|[^a-z0-9_])${nombre}([^a-z0-9_]|$)`, 'i').test(sql)

/** Devuelve por qué no se puede ejecutar ese SQL, o null si se puede. */
export function motivoSqlProhibido(sql: string, modo: 'leer' | 'escribir'): string | null {
  const limpio = soloOrdenes(sql).trim().replace(/[;\s]+$/, '')
  // Dentro de $$…$$ o U&"…" no se puede saber qué hay: no se admite
  if (/\$(?!\d)[^\s$]*\$/.test(limpio) || /\bu&\s*["']/i.test(limpio)) return 'No se admite SQL con $$…$$ ni U&"…".'
  // db-tools quita los comentarios sin mirar si están dentro de un texto: ahí cambiaría lo ya comprobado
  if (conMarcaEnTexto(sql)) return 'No escribas -- ni /* dentro de un texto: pásalo como parámetro o usa db_insertar o db_actualizar.'
  if (limpio.includes(';')) return 'Una sola orden SQL cada vez (sin «;» en medio).'
  const orden = ORDEN_PROHIBIDA.exec(limpio) || SQL_PROHIBIDO.exec(limpio)
  if (orden) return `«${orden[0]}» no está permitido desde el MCP.`
  const palabra = (limpio.match(/[a-z_][a-z0-9_]*/gi) || []).find((w) => esSecreto(w))
  if (palabra) return `«${palabra}» guarda una clave o contraseña: no se puede consultar ni cambiar desde el MCP.`
  if (modo === 'escribir') {
    const cerrada = Array.from(TABLAS_CERRADAS).find((t) => menciona(limpio, t))
    if (cerrada) return motivoTablaCerrada(cerrada)
  }
  return null
}

export function motivoTablaCerrada(tabla: string): string | null {
  const t = tabla.trim().toLowerCase()
  if (!TABLAS_CERRADAS.has(t)) return null
  if (t === 'crm_users') return 'Los usuarios y sus contraseñas solo se cambian en el CRM → Usuarios.'
  if (t === 'retencion_mcp_servers') return 'Los MCP de los clientes se conectan en el CRM → Retención → proyecto → MCP.'
  return `La tabla ${t} es del propio MCP (accesos, registro o confirmaciones) y no se puede cambiar desde aquí.`
}

/** Tablas con columnas secretas y, de cada una, las columnas que sí se pueden leer. */
export type TablasConSecretos = Map<string, string[]>

/**
 * Pone delante de la consulta una versión de cada tabla con secretos SIN esas columnas (con el mismo
 * nombre), así ni un «SELECT *» ni un «fila::text» las enseña. Lanza si se intenta esquivar.
 */
export function consultaSinSecretos(sql: string, tablas: TablasConSecretos): string {
  const limpio = soloOrdenes(sql)
  const usadas = Array.from(tablas.keys()).filter((t) => menciona(limpio, t))
  if (!usadas.length) return sql
  if (/\bpublic\b\s*"?\s*\./i.test(limpio)) {
    throw new Error(`Escribe las tablas sin «public.» delante (${usadas.join(', ')} tiene columnas protegidas).`)
  }
  const vistas = usadas.map((t) => `"${t}" AS (SELECT ${(tablas.get(t) || []).map((c) => `"${c}"`).join(', ') || 'NULL AS sin_columnas'} FROM public."${t}")`)
  const cuerpo = sql.trim().replace(/;+\s*$/, '')
  return `WITH ${vistas.join(', ')} SELECT * FROM (\n${cuerpo}\n) AS _sin_secretos`
}

/**
 * Al escribir con SQL no se pueden tapar columnas: si la orden LEE una tabla con claves, no se deja
 * (se podrían copiar a otro sitio y leerlas luego). Cambiar sus datos normales sí vale.
 */
export function motivoCopiaSecretos(sql: string, tablas: TablasConSecretos): string | null {
  const limpio = soloOrdenes(sql)
  const usada = Array.from(tablas.keys()).find((t) => menciona(limpio, t))
  if (!usada) return null
  const lee = /\b(select|from|returning|using|table\s+(?!if\b)\S+\s*$|like|\w*to_jsonb?|hstore)\b|\.\s*\*/i.test(limpio.replace(/^\s*delete\s+from/i, ''))
  const conAlias = /^\s*(update|insert\s+into)\s+(only\s+)?\S+\s+(as\s+)?(?!set\b|values\b|default\b)"?[a-z_]/i.test(limpio)
  const veces = limpio.split(new RegExp(`(?<![a-z0-9_])${usada}(?![a-z0-9_])`, 'i')).length - 1
  if (!lee && !conAlias && veces === 1) return null
  return `${usada} guarda claves: con db_ejecutar_sql solo se admite un cambio directo, sin SELECT, FROM, RETURNING ni alias. Usa db_consultar para leer y db_actualizar o db_insertar para cambiar.`
}

/** Comprueba los argumentos de las herramientas de base de datos antes de ejecutarlas. */
export function motivoArgsProhibidos(herramienta: string, args: Record<string, unknown>): string | null {
  if (herramienta === 'db_consultar') return motivoSqlProhibido(String(args.sql || ''), 'leer')
  if (herramienta === 'db_ejecutar_sql' || herramienta === 'solicitar_sql_destructivo') return motivoSqlProhibido(String(args.sql || ''), 'escribir')
  if (!['db_insertar', 'db_actualizar', 'solicitar_borrado'].includes(herramienta)) return null
  const cerrada = motivoTablaCerrada(String(args.tabla || ''))
  if (cerrada) return cerrada
  const campo = Object.keys((args.datos as Record<string, unknown>) || {}).find(esSecreto)
  if (campo) return `«${campo}» guarda una clave o contraseña: se cambia en el CRM, no desde el MCP.`
  return args.where_sql ? motivoSqlProhibido(String(args.where_sql), 'escribir') : null
}
