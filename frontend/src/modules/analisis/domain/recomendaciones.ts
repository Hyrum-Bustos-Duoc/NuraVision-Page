import type { Forma, FotoDiseno, RecomendacionPublica } from './analisis.types'
import { esObjeto, esTexto } from './clinico'
import { esForma } from './forma'

/** Texto fijo de design.md; tambien es el respaldo si `aviso` llega vacio o sin ser texto. */
export const AVISO_RECOMENDACIONES =
  'Sugerencias orientativas según los diseños más frecuentes en publicaciones de uñas. ' +
  'Las fotos son ejemplos publicados en redes sociales, no trabajos del estudio. ' +
  'No evalúan el estado de tus uñas ni reemplazan la asesoría de tu manicurista.'

/** Linea de base cuando la respuesta no permite decir nada mas preciso (regla 5). */
export const LINEA_GENERAL = 'Estos son los diseños más frecuentes en general.'

/** Como se escribe cada forma tras «uñas» (spec «Contenido del bloque»). */
const FORMA_EN_FRASE: Record<Forma, string> = {
  almendra: 'almendra',
  cuadrada: 'cuadradas',
  ovalada: 'ovaladas',
  redonda: 'redondas',
  stiletto: 'stiletto',
}

const MAX_RECOMENDACIONES = 3
const MAX_FOTOS = 6
const SHA256 = /^[0-9a-f]{64}$/

/** Solo lo que la UI pinta: frecuencia, afinidad, imagenes y version_reglas no se leen. */
export type RecomendacionMostrada = Pick<RecomendacionPublica, 'nombre' | 'descripcion' | 'fotos'>

export type Recomendaciones =
  | { estado: 'ok'; aviso: string; linea: string; recomendaciones: RecomendacionMostrada[] }
  | { estado: 'sin_datos' }

const SIN_DATOS: Recomendaciones = { estado: 'sin_datos' }

/**
 * Fallo de GET /recomendaciones/diseno: respuesta no 2xx (incluidos 400 forma_invalida y
 * el 404 de una API anterior sin el endpoint), red o tiempo agotado. Es la rama de
 * error con «Reintentar», nunca sin_datos. `cancelado` = lo aborto quien llamo (nueva
 * foto): esa respuesta ya no se pinta.
 */
export class ErrorRecomendaciones extends Error {
  readonly cancelado: boolean

  constructor(cancelado: boolean) {
    super('No pudimos cargar las recomendaciones.')
    this.name = 'ErrorRecomendaciones'
    this.cancelado = cancelado
  }
}

/**
 * Regla 5. Una forma que no es de las 5 o un motivo desconocido no se interpolan:
 * se cae a la linea generica en vez de pintar «uñas bailarina» o «uñas null».
 */
function lineaDe(base: unknown, motivo: unknown, forma: unknown): string {
  if (base === 'forma' && esForma(forma)) return `Diseños frecuentes para uñas ${FORMA_EN_FRASE[forma]}`
  if (base !== 'general') return LINEA_GENERAL
  if (motivo === 'sin_forma') return `No pudimos reconocer con seguridad la forma de tus uñas. ${LINEA_GENERAL}`
  if (motivo === 'pocos_datos_forma' && esForma(forma)) {
    return `Aún tenemos pocos ejemplos de uñas ${FORMA_EN_FRASE[forma]}. ${LINEA_GENERAL}`
  }
  return LINEA_GENERAL
}

/**
 * Regla 7. Primero se descartan las invalidas y las repetidas (por sha256, se queda la
 * primera) y despues se recorta a 6: recortar antes dejaria menos fotos validas de las
 * que hay. La url se exige https: un `javascript:` o un `http:` no llega a un <img>.
 * Se copian solo sha256 y url para que nada mas del JSON llegue a la UI.
 */
function fotosDe(fotos: unknown): FotoDiseno[] {
  if (!Array.isArray(fotos)) return []
  const vistas = new Set<string>()
  const validas: FotoDiseno[] = []
  for (const f of fotos) {
    if (!esObjeto(f) || typeof f.sha256 !== 'string' || typeof f.url !== 'string') continue
    if (!SHA256.test(f.sha256) || !f.url.startsWith('https://') || vistas.has(f.sha256)) continue
    vistas.add(f.sha256)
    validas.push({ sha256: f.sha256, url: f.url })
  }
  return validas.slice(0, MAX_FOTOS)
}

/**
 * Unico punto que resuelve el cuerpo de un 200 de GET /recomendaciones/diseno, con las
 * reglas 2 a 7 de «Resolucion en el frontend» de design.md (la 1, no 2xx, es del
 * cliente). Recibe unknown: `undefined` es un cuerpo que no era JSON.
 *
 * - No objeto (no JSON, lista, numero, null) -> sin_datos.
 * - estado distinto de ok, ok sin recomendaciones, o cualquier recomendacion sin nombre
 *   o descripcion de texto no vacio -> toda la respuesta es sin_datos. Se comprueban
 *   todas antes de recortar: una respuesta con una recomendacion rota viene de un
 *   servicio roto aunque la rota fuera la cuarta.
 * - Mas de 3 -> las 3 primeras en el orden recibido.
 * - aviso vacio o no texto -> AVISO_RECOMENDACIONES.
 */
export function resolverRecomendaciones(cuerpo: unknown): Recomendaciones {
  if (!esObjeto(cuerpo) || cuerpo.estado !== 'ok') return SIN_DATOS
  const { recomendaciones } = cuerpo
  if (!Array.isArray(recomendaciones) || recomendaciones.length === 0) return SIN_DATOS
  const mostradas: RecomendacionMostrada[] = []
  for (const r of recomendaciones) {
    if (!esObjeto(r) || !esTexto(r.nombre) || !esTexto(r.descripcion)) return SIN_DATOS
    mostradas.push({ nombre: r.nombre, descripcion: r.descripcion, fotos: fotosDe(r.fotos) })
  }
  return {
    estado: 'ok',
    aviso: esTexto(cuerpo.aviso) ? cuerpo.aviso : AVISO_RECOMENDACIONES,
    linea: lineaDe(cuerpo.base, cuerpo.motivo_general, cuerpo.forma),
    recomendaciones: mostradas.slice(0, MAX_RECOMENDACIONES),
  }
}
