/**
 * Punto de entrada de la capa de aplicacion del modulo reportes.
 * La UI importa desde aqui y no desde los archivos sueltos.
 */
export { obtenerReporteVentas, ESPERA_MAXIMA_REPORTE_MS } from './obtener-reporte-ventas.usecase'
export { ErrorReportes } from '../domain/reportes.repository'
export type { CodigoErrorReportes, ReportesRepository } from '../domain/reportes.repository'
export type {
  ComparacionModelos,
  IdModelo,
  IndiceMes,
  MesHistorico,
  MesPronostico,
  ModeloComparado,
  MotivoFiabilidad,
  MotivoModelo,
  ProductoAReponer,
  ReporteVentas,
  VentaItem,
} from '../domain/reportes.types'
