// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import type { ComparacionModelos, ComparacionRecibida, ModeloComparado, ReporteVentas } from '../domain/reportes.types'
import AdminReportes from './AdminReportes'

/**
 * Escenarios de «Comparación en el panel» (openspec/changes/
 * reportes-ventas-modelos-comparados/specs/comparacion-modelos-ventas/spec.md)
 * con un objeto de ejemplo del contrato de design.md 1.3.
 */

const dobles = vi.hoisted(() => ({ obtenerVentas: vi.fn<(senal: AbortSignal) => Promise<ReporteVentas>>() }))

vi.mock('../infrastructure/reportes.api', () => ({
  reportesRepository: { obtenerVentas: dobles.obtenerVentas },
}))

const PRONOSTICO = [
  { mes: '2026-12', monto: 1_500_000, monto_min: 1_200_000, monto_max: 1_800_000 },
  { mes: '2027-01', monto: 1_400_000, monto_min: 1_100_000, monto_max: 1_700_000 },
]

const ok = (id: ModeloComparado['id'], mae: number, mape: number, monto: number): ModeloComparado => ({
  id,
  tipo: id === 'lstm' || id === 'tcn' ? 'neuronal' : 'linea_base',
  estado: 'ok',
  motivo: null,
  mae,
  mape,
  pronostico: PRONOSTICO.map((p) => ({ ...p, monto, monto_min: monto, monto_max: monto })),
})

const sinResultado = (
  id: ModeloComparado['id'],
  estado: 'degradado' | 'no_disponible',
  motivo: ModeloComparado['motivo'],
): ModeloComparado => ({
  id,
  tipo: id === 'lstm' || id === 'tcn' ? 'neuronal' : 'linea_base',
  estado,
  motivo,
  mae: null,
  mape: null,
  pronostico: [],
})

const VIGENTE: ComparacionModelos = {
  modelo_ganador: 'lstm',
  criterio: 'menor_mae',
  entrenado_en: '2026-12-01T09:00:00-03:00',
  semilla: 20261206,
  version: 'python 3.12.7, torch 2.5.1, optuna 4.1.0, abc1234',
  ventana_backtest: { primer_origen: '2025-11', ultimo_origen: '2026-05', horizonte_meses: 6, puntos: 42 },
  modelos: [
    ok('naive_estacional', 812_345, 6.12, 1_300_000),
    { ...ok('estadistico', 640_120, 4.87, 0), pronostico: PRONOSTICO },
    ok('lstm', 601_002, 4.33, 1_550_000),
    ok('tcn', 700_000, 5.1, 1_600_000),
  ],
}

function reporte(comparacion: ComparacionRecibida, motivos: ReporteVentas['fiabilidad']['motivos'] = []): ReporteVentas {
  return {
    generado_en: '2026-12-05T10:30:00-03:00',
    ultimo_mes_cerrado: '2026-11',
    fiabilidad: { nivel: motivos.length ? 'baja' : 'normal', motivos, meses_reales: 24, meses_sinteticos: 0 },
    historico: [{ mes: '2026-11', monto_real: 1_000_000, monto_sintetico: 0, monto_modelo: 1_000_000 }],
    pronostico: PRONOSTICO,
    mejores_meses: [],
    peores_meses: [],
    por_item: [{ tipo: 'servicio', item_id: 7, nombre: 'Manicure permanente', unidades: 41, monto: 615_000 }],
    a_reponer: [],
    comparacion,
  }
}

async function pintar(r: ReporteVentas) {
  dobles.obtenerVentas.mockResolvedValueOnce(r)
  render(<AdminReportes />)
  await screen.findByText('Manicure permanente')
}

const fila = (nombre: string) => {
  const celda = screen.getAllByRole('rowheader').find((c) => c.textContent?.startsWith(nombre))
  if (!celda) throw new Error(`sin fila ${nombre}`)
  return within(celda.closest('tr') ?? document.body)
}

beforeEach(() => dobles.obtenerVentas.mockReset())

describe('AdminReportes: comparación de modelos', () => {
  it('ok: tabla de 4 modelos con MAE en CLP, MAPE, ganador y aviso de entrenamiento fuera de línea', async () => {
    await pintar(reporte({ estado: 'valida', datos: VIGENTE }))

    expect(screen.getByRole('heading', { name: 'Comparación de modelos' })).toBeInTheDocument()
    const lstm = fila('LSTM')
    expect(lstm.getByText('$601.002')).toBeInTheDocument()
    expect(lstm.getByText('4,33 %')).toBeInTheDocument()
    expect(lstm.getByText('Red neuronal')).toBeInTheDocument()
    expect(lstm.getByText('Ganador')).toBeInTheDocument()
    expect(fila('Ingenuo estacional').getByText('Línea base')).toBeInTheDocument()
    expect(screen.getAllByText('Ganador')).toHaveLength(1)
    expect(screen.getByText(/Modelo ganador:/)).toHaveTextContent('Modelo ganador: LSTM (menor error promedio, MAE)')

    expect(screen.getByText(/entrenamiento hecho fuera de línea el 1 de diciembre de 2026/)).toHaveTextContent(
      /semilla 20261206 · versión python 3\.12\.7.*«Actualizar» no reentrena/,
    )
    expect(screen.getByText(/entre 2025-11 y 2026-05 \(42 meses evaluados/)).toBeInTheDocument()
  })

  it('ok: los pronósticos ok de los demás modelos van superpuestos en el gráfico, con leyenda y columna en la tabla', async () => {
    await pintar(reporte({ estado: 'valida', datos: VIGENTE }))
    for (const nombre of ['Ingenuo estacional', 'LSTM', 'TCN']) {
      expect(screen.getByText(`Pronóstico ${nombre}`)).toBeInTheDocument()
      expect(screen.getByRole('columnheader', { name: nombre })).toBeInTheDocument()
    }
    // El estadístico ya es la línea y la banda existentes: no se repite.
    expect(screen.queryByText('Pronóstico Estadístico (actual)')).not.toBeInTheDocument()
    expect(screen.getByText('Pronóstico estadístico (línea) y rango del 80 %')).toBeInTheDocument()
    expect(document.querySelectorAll('svg[role="img"] polyline')).toHaveLength(3)
  })

  it('ganador TCN: solo su fila lleva la insignia', async () => {
    await pintar(reporte({ estado: 'valida', datos: { ...VIGENTE, modelo_ganador: 'tcn' } }))
    expect(fila('TCN').getByText('Ganador')).toBeInTheDocument()
    expect(screen.getAllByText('Ganador')).toHaveLength(1)
  })

  it('degradado: la fila explica el motivo, sin métricas, y su línea no aparece en el gráfico', async () => {
    const [naive, estadistico, , tcn] = VIGENTE.modelos
    await pintar(
      reporte({
        estado: 'valida',
        datos: { ...VIGENTE, modelo_ganador: 'estadistico', modelos: [naive, estadistico, sinResultado('lstm', 'degradado', 'obsoleto'), tcn] },
      }),
    )
    const lstm = fila('LSTM')
    expect(lstm.getByText('Descartado')).toBeInTheDocument()
    expect(lstm.getByText(/Las ventas cambiaron desde el último entrenamiento/)).toBeInTheDocument()
    expect(lstm.getAllByText('—')).toHaveLength(2)
    expect(screen.queryByText('Pronóstico LSTM')).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'LSTM' })).not.toBeInTheDocument()
    expect(document.querySelectorAll('svg[role="img"] polyline')).toHaveLength(2)
  })

  it('no_disponible (tabla vacía): sin comparación vigente, sin insignia, con el motivo de cada modelo', async () => {
    await pintar(
      reporte({
        estado: 'valida',
        datos: {
          modelo_ganador: 'estadistico',
          criterio: 'sin_comparacion',
          entrenado_en: null,
          semilla: null,
          version: null,
          ventana_backtest: null,
          modelos: [
            sinResultado('naive_estacional', 'no_disponible', 'sin_resultados'),
            { ...ok('estadistico', 0, 0, 0), mae: null, mape: null, pronostico: PRONOSTICO },
            sinResultado('lstm', 'no_disponible', 'sin_resultados'),
            sinResultado('tcn', 'no_disponible', 'sin_resultados'),
          ],
        },
      }),
    )
    expect(screen.getByText('Sin comparación vigente')).toBeInTheDocument()
    expect(screen.queryByText('Ganador')).not.toBeInTheDocument()
    expect(screen.queryByText(/Modelo ganador/)).not.toBeInTheDocument()
    expect(screen.getAllByText('No disponible')).toHaveLength(3)
    expect(screen.getAllByText('Todavía no se ha entrenado este modelo.')).toHaveLength(3)
    expect(screen.getByText(/No hay un entrenamiento vigente/)).toBeInTheDocument()
    // El pronóstico estadístico se sigue mostrando, sin líneas de otros modelos.
    expect(screen.getByRole('img', { name: /con pronóstico de 2 meses/ })).toBeInTheDocument()
    expect(document.querySelectorAll('svg[role="img"] polyline')).toHaveLength(0)
  })

  it('con datos sintéticos avisa que ganar demuestra el método y no el rendimiento real', async () => {
    await pintar(reporte({ estado: 'valida', datos: VIGENTE }, ['usa_datos_sinteticos']))
    expect(screen.getByText(/pudo aprender la fórmula que generó los datos/)).toBeVisible()
  })

  it('sin datos sintéticos no muestra ese aviso', async () => {
    await pintar(reporte({ estado: 'valida', datos: VIGENTE }))
    expect(screen.queryByText(/pudo aprender la fórmula/)).not.toBeInTheDocument()
  })

  it('sin `comparacion` en la respuesta: el reporte actual se muestra igual y no hay bloque de comparación', async () => {
    await pintar(reporte({ estado: 'ausente' }))
    expect(screen.queryByText('Comparación de modelos')).not.toBeInTheDocument()
    expect(screen.queryByText(/No se pudo leer la comparación/)).not.toBeInTheDocument()
    expect(screen.getByText('Pronóstico (línea) y rango del 80 %')).toBeInTheDocument()
    expect(document.querySelectorAll('svg[role="img"] polyline')).toHaveLength(0)
  })

  it('comparación malformada: el resto del reporte se muestra y solo el bloque muestra error', async () => {
    await pintar(reporte({ estado: 'invalida' }))
    expect(screen.getByText('No se pudo leer la comparación de modelos')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Ventas mensuales y pronóstico/ })).toBeInTheDocument()
    expect(screen.getByText('Ventas por ítem')).toBeInTheDocument()
    expect(screen.queryByText('No se pudo cargar el reporte')).not.toBeInTheDocument()
  })
})
