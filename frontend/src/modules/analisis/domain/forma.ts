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
 * roto) es null; formaDeResultado decide entonces si hay respaldo por una. Recibe unknown porque
 * el JSON llega por red sin validar.
 */
export function formaReconocida(formaUnas: unknown): Forma | null {
  if (!esObjeto(formaUnas) || formaUnas.estado !== 'ok' || formaUnas.motivo !== null) return null
  const { forma, confianza } = formaUnas
  return esForma(forma) && esProbabilidad(confianza) ? forma : null
}

/**
 * true si la forma reconocida por la CNN viene marcada `baja_confianza`: la CNN dudo y
 * se muestra la mas cercana, con aviso de que es aproximada. Solo cuenta si la forma es
 * valida (formaReconocida) y el campo es exactamente `true`.
 */
export function formaAproximada(formaUnas: unknown): boolean {
  return formaReconocida(formaUnas) !== null && esObjeto(formaUnas) && formaUnas.baja_confianza === true
}

/**
 * Forma que se muestra y se manda a las recomendaciones: la de la CNN de la foto si
 * esta reconocida; si no, la forma mas frecuente entre las unas que traen una por la
 * regla geometrica (basta con una), sin contar las marcadas forma_fiable=false
 * (almendra y stiletto: la regla las confunde con unas vistas de lado). Empate: gana la primera en aparecer. Sin ninguna
 * de las dos, null. Decision 2026-12-05: antes, sin CNN no habia recomendaciones aunque
 * alguna una tuviera forma.
 */
export function formaDeResultado(
  formaUnas: unknown,
  unas: ReadonlyArray<{ forma: unknown; forma_fiable?: boolean }>,
): Forma | null {
  const cnn = formaReconocida(formaUnas)
  if (cnn) return cnn
  const cuenta = new Map<Forma, number>()
  for (const { forma, forma_fiable } of unas) if (forma_fiable !== false && esForma(forma)) cuenta.set(forma, (cuenta.get(forma) ?? 0) + 1)
  let mejor: Forma | null = null
  for (const [f, n] of cuenta) if (mejor === null || n > (cuenta.get(mejor) ?? 0)) mejor = f
  return mejor
}
