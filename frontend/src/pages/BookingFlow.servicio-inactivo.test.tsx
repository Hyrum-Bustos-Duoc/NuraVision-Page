// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { Servicio } from '@/modules/servicios/domain/servicio.types'
import type { DayAvailability, WeeklyAvailability } from '@/shared/types'
import BookingFlow from './BookingFlow'

/**
 * Un servicio dado de baja desde el panel no admite reservas nuevas (0001:
 * "false = fuera de catalogo ... ni se puede reservar"; el toast del panel:
 * "ya no admite nuevas reservas").
 *
 * El borrador puede traer el id de un servicio que se desactivo despues: una
 * pestaña con el catalogo abierto desde antes, o Nuria, que guarda la lista de
 * servicios la primera vez y no la refresca. `useServicioDetalle` lee por id
 * sin filtrar `activo`, y la base tampoco lo comprueba al insertar, asi que el
 * asistente es el ultimo punto donde se puede detener.
 */

const crear = vi.fn<(nueva: { codigo: string }, opciones?: { conCorreo?: boolean }) => Promise<boolean>>()
const pagar = vi.fn<(destino: { tipo: string; codigo: string }) => Promise<boolean>>()

const INACTIVO: Servicio = {
  id: '7',
  nombre: 'Corte de Pelo',
  categoria: 'cabello',
  descripcion: '',
  duracionMinutos: 60,
  precioBase: 18000,
  activo: false,
  imagenUrl: null,
  imagenEncuadre: null,
  descripcionLarga: '',
  incluye: [],
  variantes: null,
  abono: 0,
}

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))
vi.mock('@/shared/components/ScrollToTop', () => ({ useScrollToTopOnChange: () => {} }))
vi.mock('@/shared/state/AppState', () => ({
  useAppState: () => ({
    currentUser: null,
    bookingDraft: { serviceId: '7', professionalId: '3', dateISO: MANANA_30, time: '10:00' },
    setBookingDraft: vi.fn(),
    addBooking: vi.fn(),
    bookings: [],
  }),
}))
vi.mock('@/modules/auth/ui/useAuth', () => ({
  useAuth: () => ({
    usuario: { id: 'u1', nombre: 'Ana Pérez', email: 'ana@correo.cl', telefono: '+56911112222' },
  }),
}))
vi.mock('@/modules/servicios/ui/useServicioDetalle', () => ({
  useServicioDetalle: () => ({ estado: 'listo', servicio: INACTIVO }),
}))
vi.mock('@/modules/servicios/ui/useServicios', () => ({
  useServicios: () => ({ servicios: [], cargando: false, error: null }),
}))
vi.mock('@/modules/profesionales/ui/useProfesionalesPorServicio', () => ({
  useProfesionalesPorServicio: () => ({
    profesionales: [
      {
        id: '3',
        nombre: 'Camila Reyes',
        especialidad: 'Estilista',
        avatarUrl: null,
        activo: true,
        experienciaAnios: 5,
        biografia: null,
        categoria: null,
      },
    ],
    cargando: false,
    error: null,
  }),
}))
// Fecha futura calculada desde hoy: una fija envejece y, el dia que se valide
// la fecha pasada, el asistente saldria del paso de confirmacion.
const MANANA_30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
const dia: DayAvailability = { enabled: true, start: '09:00', end: '18:00', breaks: [] }
const HORARIO: WeeklyAvailability = { 0: dia, 1: dia, 2: dia, 3: dia, 4: dia, 5: dia, 6: dia }
vi.mock('@/modules/profesionales/ui/useDisponibilidad', () => ({
  useDisponibilidad: () => ({ bloques: [], horario: HORARIO, sinHorario: false, cargando: false, error: null }),
}))
vi.mock('@/modules/reservas/ui/useCrearReserva', () => ({
  useCrearReserva: () => ({
    crear,
    avisar: vi.fn(),
    guardando: false,
    error: null,
    correoEnviado: null,
    limpiarError: () => {},
  }),
}))
vi.mock('@/modules/pagos/ui/usePagoWebpay', () => ({
  usePagoWebpay: () => ({ pagar, enviando: false, error: null, yaPagado: false }),
}))

beforeEach(() => {
  window.sessionStorage.clear()
  crear.mockReset().mockResolvedValue(true)
  pagar.mockReset().mockResolvedValue(true)
})

describe('BookingFlow: servicio desactivado', () => {
  // Guarda: si se renombra el boton, esto se pone en rojo en vez de que el it.fails de abajo
  // siga "esperadamente" en verde por la excepcion de getByRole.
  it('guarda: el paso de confirmacion ofrece el boton "Confirmar reserva"', () => {
    render(
      <MemoryRouter>
        <BookingFlow />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Confirmar reserva' })).toBeTruthy()
  })

  // BUG CONOCIDO (nv-qa 2026-12-04): guardarReserva no mira service.activo. Quitar it.fails al arreglarlo.
  it.fails('no crea la reserva de un servicio inactivo que quedo en el borrador', async () => {
    const usuario = userEvent.setup()
    render(
      <MemoryRouter>
        <BookingFlow />
      </MemoryRouter>,
    )
    // Dentro de it.fails una excepcion de getByRole tambien cuenta como "fallo esperado":
    // lo que impide que pase en vacio es el test guarda de arriba, no esta linea.
    await usuario.click(screen.getByRole('button', { name: 'Confirmar reserva' }))
    expect(crear).not.toHaveBeenCalled()
  })
})
