import type { DatosServicio } from '../domain/servicio.types'
import { SupabaseServicioRepository } from './supabase-servicio.repository'

/**
 * Las respuestas de PostgREST que el panel de servicios tiene que distinguir:
 * borrado frenado por reservas (23503) y escrituras que RLS filtra a cero filas
 * sin dar error (sesion sin `es_staff`).
 */
const resultado = vi.hoisted(() => ({ valor: { data: null as unknown, error: null as unknown } }))

vi.mock('@/shared/infrastructure/supabase/client', () => {
  // Cadena minima de PostgREST: cualquier metodo devuelve la misma cadena, y
  // al esperarla resuelve lo que la prueba haya dejado en `resultado`.
  const cadena: Record<string, unknown> = {}
  for (const m of ['insert', 'update', 'delete', 'select', 'eq', 'order', 'in']) {
    cadena[m] = () => cadena
  }
  cadena.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado.valor).then(ok)
  return { supabase: { from: () => cadena } }
})

const DATOS: DatosServicio = {
  nombre: 'Corte',
  categoria: 'cabello',
  descripcion: 'Corte personalizado.',
  descripcionLarga: '',
  duracionMinutos: 60,
  precioBase: 20000,
  activo: false,
  imagenUrl: null,
  incluye: [],
  variantes: null,
  abono: 0,
}

const repo = new SupabaseServicioRepository()

describe('SupabaseServicioRepository: escrituras del panel', () => {
  it('borrar con reservas (23503) propone desactivar', async () => {
    resultado.valor = { data: null, error: { code: '23503', message: 'violates foreign key' } }
    await expect(repo.eliminar('11')).rejects.toThrow(/Desactívalo en lugar de borrarlo/)
  })

  it('desactivar sin es_staff: RLS deja 0 filas y se informa, no se da por guardado', async () => {
    resultado.valor = { data: [], error: null }
    await expect(repo.actualizar('10', DATOS)).rejects.toThrow(/permisos de personal/)
  })

  it('borrar sin es_staff: 0 filas se informa como rechazo', async () => {
    resultado.valor = { data: [], error: null }
    await expect(repo.eliminar('10')).rejects.toThrow(/permisos de personal/)
  })

  it('id no numerico: no llega a la base', async () => {
    await expect(repo.actualizar('manicure-ritual', DATOS)).rejects.toThrow(/identificador/)
  })
})
