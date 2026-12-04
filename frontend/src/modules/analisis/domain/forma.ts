import { ETIQUETA_FORMA, type Forma } from './analisis.types'
import { esObjeto, esProbabilidad } from './clinico'

/** Exacto y sensible a mayusculas, como la API. hasOwn y no `in`: `in` acepta 'toString'. */
export function esForma(v: unknown): v is Forma {
  return typeof v === 'string' && Object.hasOwn(ETIQUETA_FORMA, v)
}

/**
 * Unico punto que decide si `forma_unas` trae una forma que se puede mostrar y enviar
 * a GET /recomendaciones/diseno. Valido solo si estado = 'ok', motivo = null, forma es
 * una de las 5 y confianza es un numero 0..1 (mismo criterio que clinicoDe). Todo lo
 * demas (ausente en una API anterior, null, no_concluyente con cualquier motivo, un ok
 * roto) es null, y la UI dice que no pudimos reconocer la forma. Recibe unknown porque
 * el JSON llega por red sin validar.
 */
export function formaReconocida(formaUnas: unknown): Forma | null {
  if (!esObjeto(formaUnas) || formaUnas.estado !== 'ok' || formaUnas.motivo !== null) return null
  const { forma, confianza } = formaUnas
  return esForma(forma) && esProbabilidad(confianza) ? forma : null
}
