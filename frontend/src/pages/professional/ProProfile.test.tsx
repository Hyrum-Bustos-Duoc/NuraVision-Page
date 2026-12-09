// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastProvider } from '@/shared/state/Toast'
import type { Profesional } from '@/modules/profesionales/domain/profesional.types'
import ProProfile from './ProProfile'

/**
 * «Mi perfil» de la profesional.
 *
 * Antes guardaba con `updateProfessional` de `useAppState`, el estado en memoria
 * del prototipo: el cambio se veia y se perdia al recargar, y nadie recibia un
 * error porque no habia escritura que pudiera fallar. Esto comprueba que ahora
 * escribe de verdad, que el rechazo de la base llega con su mensaje, y que el
 * campo Telefono —que no tiene columna— ya no se pinta.
 */
const dobles = vi.hoisted(() => ({ actualizarMiFicha: vi.fn() }))

vi.mock('@/shared/infrastructure/supabase/client', () => ({ supabase: {} }))

vi.mock('@/modules/profesionales/infrastructure/supabase-profesional.repository', () => ({
  profesionalRepository: { actualizarMiFicha: dobles.actualizarMiFicha },
}))

// El subidor habla con el bucket de Storage; aqui solo interesa que la pantalla
// le pase el valor y recoja el que devuelve.
vi.mock('@/shared/components/ImageUploader', () => ({
  ImageUploader: ({
    value,
    onChange,
  }: {
    value?: string
    onChange: (url: string | null) => void
  }) => (
    <div>
      <span data-testid="foto">{value ?? 'sin foto'}</span>
      <button type="button" onClick={() => onChange('https://x/nueva.webp')}>
        Cambiar la foto
      </button>
    </div>
  ),
}))

const FICHA: Profesional = {
  id: '1',
  nombre: 'Daniela Soto',
  especialidad: 'Manicurista',
  avatarUrl: 'https://x/vieja.webp',
  avatarEncuadre: { x: 0, y: 0, zoom: 1 },
  activo: true,
  experienciaAnios: 4,
  biografia: 'Diez años de oficio.',
  categoria: 'unas',
}

const mia = vi.hoisted(() => ({ valor: {} as Record<string, unknown> }))

vi.mock('@/modules/profesionales/ui/useMiFichaProfesional', () => ({
  useMiFichaProfesional: () => mia.valor,
}))

function render_() {
  return render(
    <ToastProvider>
      <ProProfile />
    </ToastProvider>,
  )
}

beforeEach(() => {
  dobles.actualizarMiFicha.mockReset()
  mia.valor = {
    ficha: {
      id: '1',
      name: 'Daniela Soto',
      role: 'Manicurista',
      experienceYears: 4,
      bio: 'Diez años de oficio.',
      imageUrl: 'https://x/vieja.webp',
      imageEncuadre: { x: 0, y: 0, zoom: 1 },
      availability: {},
    },
    profesional: FICHA,
    equipo: [FICHA],
    cargando: false,
    cargandoAgenda: false,
    error: null,
    vinculoDeclarado: true,
    elegir: vi.fn(),
    aplicarHorario: vi.fn(),
  }
})

describe('ProProfile', () => {
  it('no pinta el campo Teléfono: no existe en la tabla', () => {
    render_()
    expect(screen.queryByLabelText(/Teléfono/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Teléfono$/i)).not.toBeInTheDocument()
  })

  it('dice lo que puede editar y lo que decide el estudio', () => {
    render_()
    expect(screen.getByText(/los mantiene el estudio/)).toBeInTheDocument()
  })

  it('guardar escribe en la base y adopta lo que la base devolvio', async () => {
    dobles.actualizarMiFicha.mockResolvedValue({
      biografia: 'Reseña nueva.',
      avatarUrl: 'https://x/vieja.webp',
      avatarEncuadre: { x: 0, y: 0, zoom: 1 },
    })

    render_()
    const usuario = userEvent.setup()

    const area = screen.getByRole('textbox', { name: /Reseña/i })
    await usuario.clear(area)
    await usuario.type(area, 'Reseña nueva.')
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    await waitFor(() =>
      expect(dobles.actualizarMiFicha).toHaveBeenCalledWith({
        biografia: 'Reseña nueva.',
        avatarUrl: 'https://x/vieja.webp',
        avatarEncuadre: { x: 0, y: 0, zoom: 1 },
      }),
    )

    // Persiste lo guardado, no el borrador: es lo que la base confirmo.
    expect(await screen.findByDisplayValue('Reseña nueva.')).toBeInTheDocument()
    expect(await screen.findByText(/ya se ven en la ficha pública/)).toBeInTheDocument()
  })

  it('cambiar la foto viaja junto a la reseña', async () => {
    dobles.actualizarMiFicha.mockResolvedValue({
      biografia: 'Diez años de oficio.',
      avatarUrl: 'https://x/nueva.webp',
      avatarEncuadre: null,
    })

    render_()
    const usuario = userEvent.setup()

    await usuario.click(screen.getByRole('button', { name: 'Cambiar la foto' }))
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    await waitFor(() =>
      expect(dobles.actualizarMiFicha).toHaveBeenCalledWith(
        expect.objectContaining({ avatarUrl: 'https://x/nueva.webp' }),
      ),
    )
    expect(await screen.findByTestId('foto')).toHaveTextContent('https://x/nueva.webp')
  })

  /**
   * El caso que de verdad ocurre: alguien entra al panel profesional con una
   * eleccion local de ficha en vez de un vinculo real en `app_metadata`. La base
   * lo rechaza con P0001 y su mensaje ya esta escrito para esta persona.
   */
  it('el P0001 de «sin ficha vinculada» llega a la pantalla con su mensaje', async () => {
    dobles.actualizarMiFicha.mockRejectedValue(
      new Error(
        'Tu cuenta no tiene una ficha del equipo vinculada. Pídele al estudio que la vincule.',
      ),
    )

    render_()
    const usuario = userEvent.setup()
    await usuario.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    expect(
      await screen.findByText(
        'Tu cuenta no tiene una ficha del equipo vinculada. Pídele al estudio que la vincule.',
      ),
    ).toBeInTheDocument()
  })

  it('una reseña por encima del tope no se puede enviar', async () => {
    render_()
    const usuario = userEvent.setup()

    const area = screen.getByRole('textbox', { name: /Reseña/i })
    await usuario.clear(area)
    // `paste` en vez de `type`: escribir 2001 caracteres uno a uno tarda
    // segundos y no prueba nada distinto.
    await usuario.click(area)
    await usuario.paste('a'.repeat(2001))

    expect(screen.getByRole('alert')).toHaveTextContent(/2.000 caracteres/)
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
    expect(dobles.actualizarMiFicha).not.toHaveBeenCalled()
  })

  it('sin ficha resuelta ofrece el selector en vez del formulario', () => {
    mia.valor = { ...mia.valor, ficha: undefined }
    render_()
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  })
})
