import type { MesHistorico, MesPronostico } from '../domain/reportes.types'

export interface ResumenVentas {
  /** El ultimo mes cerrado: el ultimo del historico. */
  ultimoMes: MesHistorico
  /**
   * Ultimo mes dividido por el promedio de los (hasta) 12 meses anteriores,
   * en la misma escala que `IndiceMes.indice` (1.12 = 12 % sobre el promedio).
   * null sin meses previos o con promedio 0: no hay contra que comparar.
   */
  indiceVsPromedio: number | null
  /** Suma de los ultimos 12 meses cerrados (o los que haya). */
  totalUltimos12: number
  mesesSumados: number
  /** El mes de mayor venta de todo el historico; el primero si empatan. */
  mejorMes: MesHistorico
  /** El primer mes pronosticado, o null sin pronostico. */
  proximoMes: MesPronostico | null
  /** Algun mes de los 12 sumados mezcla datos de demostracion. */
  incluyeDemostracion: boolean
}

/**
 * Cifras de cabecera del reporte de ventas, solo con lo que ya trae la API.
 *
 * Usa `monto_modelo`, la misma serie que pintan las barras del grafico: asi
 * la tarjeta y la barra del mismo mes dicen lo mismo. Devuelve null con el
 * historico vacio.
 */
export function resumirVentas(historico: MesHistorico[], pronostico: MesPronostico[]): ResumenVentas | null {
  const ultimoMes = historico.at(-1)
  if (!ultimoMes) return null

  const ultimos12 = historico.slice(-12)
  const previos = historico.slice(-13, -1)
  const promedioPrevio = previos.reduce((s, m) => s + m.monto_modelo, 0) / (previos.length || 1)

  return {
    ultimoMes,
    indiceVsPromedio: promedioPrevio > 0 ? ultimoMes.monto_modelo / promedioPrevio : null,
    totalUltimos12: ultimos12.reduce((s, m) => s + m.monto_modelo, 0),
    mesesSumados: ultimos12.length,
    mejorMes: historico.reduce((mejor, m) => (m.monto_modelo > mejor.monto_modelo ? m : mejor)),
    proximoMes: pronostico[0] ?? null,
    incluyeDemostracion: ultimos12.some((m) => m.monto_sintetico > 0),
  }
}
