// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { COMPARACION_REAL, CUERPO_REAL } from '@/test/fixtures/reporte-ventas-api-real'
import { PanelVentas } from './PanelVentas'

/**
 * La seccion es para la duena del estudio: la API sigue enviando `comparacion`
 * (modelos y su evaluacion), pero el panel no muestra nada de ella. Usa cuerpos
 * reales de la API y el repositorio de verdad (fetch -> validador -> UI).
 */

vi.mock('@/shared/infrastructure/supabase/client', () => ({
  supabase: { auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'jwt' } } }) } },
}))

const TECNICO = /modelo|lstm|tcn|ingenuo|naive|backtest|\bmae\b|mape|ganador|comparaci|entrenamiento|neuronal|estadístico/i

async function pintar(cuerpo: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: 200 })))
  const { container } = render(<PanelVentas />)
  await screen.findByRole('heading', { name: 'Ventas mensuales y pronóstico' })
  return container
}

afterEach(() => vi.unstubAllGlobals())

describe('PanelVentas no muestra información de modelos', () => {
  it.each([
    ['comparación válida con 4 modelos ok', CUERPO_REAL],
    ['comparación obsoleta', { ...CUERPO_REAL, comparacion: COMPARACION_REAL.obsoleto }],
    ['comparación malformada', { ...CUERPO_REAL, comparacion: { modelos: 'x' } }],
  ])('%s: ni texto técnico ni líneas de otros modelos, y el resto del reporte sí', async (_, cuerpo) => {
    const container = await pintar(cuerpo)
    // textContent incluye <title>/<desc> del SVG y la tabla plegada del grafico.
    expect(container.textContent).not.toMatch(TECNICO)
    expect(container.querySelectorAll('svg[role="img"] polyline')).toHaveLength(0)
    expect(screen.queryByText('No se pudo cargar el reporte')).not.toBeInTheDocument()
    // Lo que se mantiene: pronostico con rango, mejores/peores meses, reponer, demostracion.
    expect(screen.getByText('Pronóstico (línea) y rango del 80 %')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mejores meses del año' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Peores meses del año' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Productos a reponer' })).toBeInTheDocument()
    expect(screen.getByText('Fiabilidad baja: tómalo como una orientación')).toBeInTheDocument()
    expect(screen.getAllByText(/datos de demostración/i).length).toBeGreaterThan(0)
  })
})
