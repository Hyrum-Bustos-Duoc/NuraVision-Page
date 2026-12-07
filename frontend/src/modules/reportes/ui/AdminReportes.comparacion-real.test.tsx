// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { COMPARACION_REAL, CUERPO_REAL } from '@/test/fixtures/reporte-ventas-api-real'
import AdminReportes from './AdminReportes'

/**
 * Tarea 8.2 (nv-qa): el panel con cuerpos que devolvio la API REAL contra una
 * base local, pasando por el repositorio de verdad (fetch -> esReporteVentas ->
 * leerComparacion -> UI). Los demas tests de comparacion usan objetos escritos a
 * mano; estos fallan si el JSON de Pydantic y el guard de TypeScript divergen.
 */

vi.mock('@/shared/infrastructure/supabase/client', () => ({
  supabase: { auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'jwt' } } }) } },
}))

async function pintar(cuerpo: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: 200 })))
  render(<AdminReportes />)
  await screen.findByRole('heading', { name: 'Ventas mensuales y pronóstico' })
}

const conComparacion = (comparacion: unknown) => ({ ...CUERPO_REAL, comparacion })

const fila = (nombre: string) => {
  const celda = screen.getAllByRole('rowheader').find((c) => c.textContent?.startsWith(nombre))
  if (!celda) throw new Error(`sin fila ${nombre}`)
  return within(celda.closest('tr') ?? document.body)
}

const lineasComparadas = () => document.querySelectorAll('svg[role="img"] polyline')

afterEach(() => vi.unstubAllGlobals())

describe('AdminReportes con respuestas reales de la API', () => {
  it('fila vigente: gana el ingenuo estacional, fecha en hora de Chile desde un timestamptz en UTC', async () => {
    await pintar(CUERPO_REAL)
    expect(screen.getAllByText('Ganador')).toHaveLength(1)
    expect(fila('Ingenuo estacional').getByText('Ganador')).toBeInTheDocument()
    expect(fila('Ingenuo estacional').getByText('2,19 %')).toBeInTheDocument()
    // PostgREST entrega '2026-12-07T14:12:27.658026+00:00': en Chile (UTC-3 en diciembre) son las 11:12.
    expect(screen.getByText(/fuera de línea el 7 de diciembre de 2026.*11:12/)).toBeInTheDocument()
    expect(screen.getByText(/pudo aprender la fórmula que generó los datos/)).toBeVisible()
    expect(lineasComparadas()).toHaveLength(3)
  })

  it('lectura_fallida: sin comparación vigente, motivo en las 3 filas guardadas, sin fecha ni líneas', async () => {
    await pintar(conComparacion(COMPARACION_REAL.lectura_fallida))
    expect(screen.getByText('Sin comparación vigente')).toBeInTheDocument()
    expect(screen.queryByText('Ganador')).not.toBeInTheDocument()
    expect(screen.getAllByText(/No se pudieron leer sus resultados en este momento/)).toHaveLength(3)
    expect(screen.getByText(/No hay un entrenamiento vigente/)).toBeInTheDocument()
    expect(fila('Estadístico (actual)').getByText('Disponible')).toBeInTheDocument()
    expect(lineasComparadas()).toHaveLength(0)
  })

  it('sin_resultados (tabla vacía): «Todavía no se ha entrenado» en las 3 filas guardadas', async () => {
    await pintar(conComparacion(COMPARACION_REAL.sin_resultados))
    expect(screen.getAllByText('Todavía no se ha entrenado este modelo.')).toHaveLength(3)
    expect(screen.getAllByText('No disponible')).toHaveLength(3)
    expect(lineasComparadas()).toHaveLength(0)
  })

  it('obsoleto: descartados con su motivo, y se informa cuándo se entrenó aunque no se usen sus valores', async () => {
    await pintar(conComparacion(COMPARACION_REAL.obsoleto))
    expect(screen.getAllByText('Descartado')).toHaveLength(3)
    expect(screen.getAllByText(/Las ventas cambiaron desde el último entrenamiento/)).toHaveLength(3)
    expect(screen.getByText('Sin comparación vigente')).toBeInTheDocument()
    expect(screen.getByText(/fuera de línea el 7 de diciembre de 2026/)).toBeInTheDocument()
    expect(lineasComparadas()).toHaveLength(0)
  })

  it('artefacto_invalido: la API lo degrada y el panel lo muestra como dato válido, no como error de formato', async () => {
    await pintar(conComparacion(COMPARACION_REAL.artefacto_invalido))
    expect(screen.getAllByText(/incompletos o dañados/)).toHaveLength(3)
    expect(screen.queryByText('No se pudo leer la comparación de modelos')).not.toBeInTheDocument()
  })

  it('cuerpo real sin la clave `comparacion` (API anterior): bloque oculto, sin error', async () => {
    const { comparacion: _, ...sinComparacion } = CUERPO_REAL
    await pintar(sinComparacion)
    expect(screen.queryByRole('heading', { name: 'Comparación de modelos' })).not.toBeInTheDocument()
    expect(screen.queryByText(/No se pudo leer la comparación/)).not.toBeInTheDocument()
  })

  it('cuerpo real con `comparacion` malformada: solo ese bloque muestra error', async () => {
    await pintar(conComparacion({ modelos: 'x' }))
    expect(screen.getByText('No se pudo leer la comparación de modelos')).toBeInTheDocument()
    expect(screen.queryByText('No se pudo cargar el reporte')).not.toBeInTheDocument()
    expect(lineasComparadas()).toHaveLength(0)
  })
})
