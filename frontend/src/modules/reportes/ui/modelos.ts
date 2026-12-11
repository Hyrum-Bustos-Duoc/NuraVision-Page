import type { IdModelo } from '../application'

/**
 * Nombre y color de cada modelo. Lo comparten la tabla de comparacion y el
 * grafico para que el mismo modelo tenga el mismo color en los dos; vive aqui
 * y no en un .tsx para no romper el refresco en caliente
 * (react/only-export-components).
 */
export const NOMBRE_MODELO: Record<IdModelo, string> = {
  naive_estacional: 'Ingenuo estacional',
  estadistico: 'Estadístico (actual)',
  lstm: 'LSTM',
  tcn: 'TCN',
}

/**
 * `texto` colorea el trazo SVG via currentColor; `fondo`, la muestra de la
 * leyenda y la barra de MAE. El estadistico es tinta porque en el grafico es
 * la linea que ya existia. `guiones` distingue las lineas sin depender solo
 * del color (daltonismo).
 */
export const ESTILO_MODELO: Record<IdModelo, { texto: string; fondo: string; guiones?: string }> = {
  naive_estacional: { texto: 'text-amber-600', fondo: 'bg-amber-600', guiones: '6 3' },
  estadistico: { texto: 'text-ink', fondo: 'bg-ink' },
  lstm: { texto: 'text-sky-700', fondo: 'bg-sky-700' },
  tcn: { texto: 'text-rose-700', fondo: 'bg-rose-700', guiones: '2 3' },
}
