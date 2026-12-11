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
  /** El campo `comparacion` de la respuesta, ya validado (ver ComparacionRecibida). */
  comparacion: ComparacionRecibida
}

/*
 * Comparacion de modelos (openspec/changes/reportes-ventas-modelos-comparados/
 * design.md 1.3). Mismo shape que el Pydantic de la API, campo a campo.
 */

export type IdModelo = 'naive_estacional' | 'estadistico' | 'lstm' | 'tcn'

export type MotivoModelo =
  | 'historia_insuficiente' // el estadistico no tiene pronostico (serie < 6 meses)
  | 'sin_resultados' // la tabla no tiene filas
  | 'lectura_fallida' // red, 4xx/5xx, plazo agotado al leer la tabla
  | 'obsoleto' // serie_huella distinta de la serie actual
  | 'artefacto_invalido' // la fila no cumple el shape en `modelos`
  | 'valores_invalidos' // este modelo: null, NaN/Inf, negativo, min > monto > max, meses incorrectos

export interface ModeloComparado {
  id: IdModelo
  /** naive_estacional y estadistico son linea_base. */
  tipo: 'linea_base' | 'neuronal'
  /** degradado: habia resultado y se descarto; no_disponible: no habia nada que leer. */
  estado: 'ok' | 'degradado' | 'no_disponible'
  /** null si y solo si estado = 'ok'. */
  motivo: MotivoModelo | null
  /** Entero CLP; null = sin backtest vigente. Siempre null si estado != 'ok'. */
  mae: number | null
  /** Porcentaje con 2 decimales (4.87 = 4,87 %). Siempre null si estado != 'ok'. */
  mape: number | null
  /** 6 meses desde el mes en curso, o []. Siempre [] si estado != 'ok'. */
  pronostico: MesPronostico[]
}

export interface ComparacionModelos {
  modelo_ganador: IdModelo
  /** sin_comparacion: ningun modelo con mae. */
  criterio: 'menor_mae' | 'sin_comparacion'
  /** ISO 8601 de la fila leida; null si no hay fila valida. */
  entrenado_en: string | null
  semilla: number | null
  version: string | null
  /** null si no hay fila valida. */
  ventana_backtest: {
    /** 'YYYY-MM' = corte - 12 */
    primer_origen: string
    /** 'YYYY-MM' = corte - 6 */
    ultimo_origen: string
    horizonte_meses: 6
    /** 42 = 7 origenes x 6 meses */
    puntos: number
  } | null
  /** Siempre 4, en el orden de IdModelo. */
  modelos: ModeloComparado[]
}

/**
 * El contrato declara `comparacion` obligatorio, pero el front no puede
 * depender de el: la API que aun no lo envia (o una version anterior
 * desplegada) tiene que seguir mostrando el reporte. Por eso el campo no
 * invalida el reporte: 'ausente' oculta el bloque e 'invalida' muestra el
 * error solo en el bloque (escenario «Comparación malformada»).
 */
export type ComparacionRecibida =
  | { estado: 'valida'; datos: ComparacionModelos }
  | { estado: 'invalida' }
  | { estado: 'ausente' }

/** Cuerpo de los 401/403/503 de GET /reportes/ventas. */
export interface ErrorReporte {
  codigo: 'sin_sesion' | 'sin_permiso' | 'datos_no_disponibles'
  detalle: string
}
