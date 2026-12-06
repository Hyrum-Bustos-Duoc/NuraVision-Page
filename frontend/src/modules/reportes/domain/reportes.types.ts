/**
 * Contrato de GET /reportes/ventas (openspec/changes/reportes-ventas-prediccion/
 * design.md 1.2). Espeja services/api/app/schemas/reportes.py campo a campo y en
 * snake_case: si cambia alla, cambia aqui.
 *
 * Todos los montos son enteros CLP >= 0 redondeados al peso. Los `mes` de texto
 * son 'YYYY-MM' en hora de Chile.
 */

/** Se listan en este orden y `motivos` respeta ese orden, sin repetidos. */
export type MotivoFiabilidad =
  | 'historia_insuficiente' // serie del modelo < 6 meses: sin pronostico
  | 'sin_estacionalidad' // serie del modelo < 24 meses: sin mejores/peores meses
  | 'historia_real_corta' // meses_reales < 24
  | 'usa_datos_sinteticos' // algun mes de la serie tiene datos sinteticos

export type TipoVenta = 'servicio' | 'producto'

export interface Fiabilidad {
  /** 'normal' solo si motivos esta vacio. */
  nivel: 'baja' | 'normal'
  motivos: MotivoFiabilidad[]
  /** Desde el primer mes con venta real hasta ultimo_mes_cerrado, inclusive; 0 si no hay. */
  meses_reales: number
  /** Meses de la serie con algun dato sintetico. */
  meses_sinteticos: number
}

export interface MesHistorico {
  mes: string
  monto_real: number
  monto_sintetico: number
  /** Mezcla real + sintetico de design.md 2.1: la serie que ve el modelo. */
  monto_modelo: number
}

export interface MesPronostico {
  mes: string
  /** 0 <= monto_min <= monto <= monto_max (banda del 80 %). */
  monto: number
  monto_min: number
  monto_max: number
}

export interface IndiceMes {
  /** Mes calendario 1..12. */
  mes: number
  /** Venta relativa al mes promedio (1.25 = 25 % sobre el promedio), 2 decimales. */
  indice: number
}

export interface VentaItem {
  tipo: TipoVenta
  /** null solo para un producto borrado (pedido_items.producto_id on delete set null). */
  item_id: number | null
  nombre: string
  unidades: number
  monto: number
}

export interface ProductoAReponer {
  producto_id: number
  nombre: string
  stock: number
  /** Unidades enteras para el mes en curso. */
  demanda_prevista: number
  /** demanda_prevista - stock, siempre > 0. */
  faltante: number
}

export interface ReporteVentas {
  /** ISO 8601 con offset, hora de Chile. */
  generado_en: string
  /** 'YYYY-MM', el mes anterior al en curso. */
  ultimo_mes_cerrado: string
  fiabilidad: Fiabilidad
  /** Ascendente, sin huecos, max. 36 meses, termina en ultimo_mes_cerrado. */
  historico: MesHistorico[]
  /** 6 meses desde el mes en curso, o [] con historia_insuficiente. */
  pronostico: MesPronostico[]
  /** 3, indice desc (empate: mes asc); [] con sin_estacionalidad. */
  mejores_meses: IndiceMes[]
  /** 3, indice asc (empate: mes asc); [] con sin_estacionalidad. */
  peores_meses: IndiceMes[]
  /** Ultimos 12 meses cerrados, monto desc y luego nombre. */
  por_item: VentaItem[]
  /** faltante desc y luego nombre. */
  a_reponer: ProductoAReponer[]
}

/** Cuerpo de los 401/403/503 de GET /reportes/ventas. */
export interface ErrorReporte {
  codigo: 'sin_sesion' | 'sin_permiso' | 'datos_no_disponibles'
  detalle: string
}
