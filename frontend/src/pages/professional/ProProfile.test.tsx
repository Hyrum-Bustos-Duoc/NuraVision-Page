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
    carpeta,
    value,
    onChange,
  }: {
    carpeta: string
    value?: string
    onChange: (url: string | null) => void
  }) => (
    <div>
      {/* `carpeta` se pinta porque es el alcance del permiso de Storage, no un
          detalle de organizacion: ver el test que lo fija. */}
      <span data-testid="carpeta">{carpeta}</span>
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

/**
 * `pendientes` sirve para simular lo que de verdad hace el hook: devolver la
 * ficha sin resolver en el primer render y resuelta en uno posterior, porque el
 * equipo arranca vacio y lo llena un efecto. Cada llamada consume un valor; al
 * agotarse, se devuelve `valor`.
 */
const mia = vi.hoisted(() => ({
  valor: {} as Record<string, unknown>,
  pendientes: [] as Record<string, unknown>[],
}))

vi.mock('@/modules/profesionales/ui/useMiFichaProfesional', () => ({
  useMiFichaProfesional: () => (mia.pendientes.length > 0 ? mia.pendientes.shift()! : mia.valor),
}))

const arbol = () => (
  <ToastProvider>
    <ProProfile />
  </ToastProvider>
)

function render_() {
  return render(arbol())
}

beforeEach(() => {
  dobles.actualizarMiFicha.mockReset()
  mia.pendientes = []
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

  /**
   * LA CARPETA DE LA SUBIDA ES UN PERMISO.
   *
   * La politica «La profesional sube la foto de su ficha» (0030, paso 7) es la
   * unica escritura de Storage que no exige `es_staff()`, y concede el insert
   * solo si la ruta casa con `profesionales/<su ficha>-%`. `subirFoto` arma la
   * ruta como `${carpeta}-...`, asi que este prop es lo que decide si la subida
   * pasa o vuelve al 403 que recibia antes de 0030. Si alguien lo "simplifica"
   * a 'profesionales', la foto deja de poder subirse y nada en la base lo dice.
   */
  it('la foto se sube bajo el prefijo de su propia ficha', () => {
    render_()
    expect(screen.getByTestId('carpeta')).toHaveTextContent('profesionales/1')
  })

  it('con otra ficha, el prefijo cambia con ella', () => {
    mia.valor = {
      ...mia.valor,
      profesional: { ...FICHA, id: '17' },
      ficha: { ...(mia.valor.ficha as object), id: '17' },
    }
    render_()
    expect(screen.getByTestId('carpeta')).toHaveTextContent('profesionales/17')
  })

  /**
   * Los dos rechazos que anadio la auditoria de seguridad. No basta con que el
   * repositorio los propague: la pantalla tiene que pintarlos como ERROR. Un
   * P0001 mostrado como «Perfil actualizado» es el fallo que esta propuesta
   * viene a quitar —un control que dice que hizo algo que no hizo—.
   */
  for (const mensaje of [
    'Tu sesión ya no está vinculada a esa ficha. Cierra sesión y vuelve a entrar.',
    'La dirección de la foto es demasiado larga.',
  ]) {
    it(`«${mensaje.slice(0, 32)}…» se pinta como error, no como exito`, async () => {
      dobles.actualizarMiFicha.mockRejectedValue(new Error(mensaje))

      render_()
      await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar cambios' }))

      expect(await screen.findByText(mensaje)).toBeInTheDocument()
      expect(screen.getByText('No se guardó tu perfil')).toBeInTheDocument()
      expect(screen.queryByText(/ya se ven en la ficha pública/)).not.toBeInTheDocument()
      // Y lo escrito no se pierde ni se adopta ningun valor del servidor.
      expect(screen.getByRole('textbox', { name: /Reseña/i })).toHaveValue('Diez años de oficio.')
    })
  }
})

/**
 * Regresion del borrado silencioso (nv-qa, 2026-12-09).
 *
 * `useMiFichaProfesional` arranca con el equipo vacio y lo llena un efecto, asi
 * que en el PRIMER render no hay ficha. Con los `useState` del formulario en el
 * componente de pagina, sus valores iniciales se evaluaban en ese render y se
 * quedaban clavados —el valor inicial de `useState` se ignora despues—, de modo
 * que el formulario quedaba con reseña vacia y sin foto aunque la ficha llegara
 * un instante mas tarde. Y como `actualizar_mi_ficha` REEMPLAZA las tres
 * columnas, el primer «Guardar cambios» escribia null en las tres: la reseña y
 * el retrato desaparecian sin ningun error, porque la base confirmaba esos
 * nulos y la pantalla los adoptaba.
 *
 * Los siete tests de arriba no lo veian porque su doble devuelve la ficha ya
 * resuelta en el primer render: el bug solo aparece en la transicion
 * `undefined` -> ficha, que es la que estos dos recorren.
 */
describe('ProProfile: la ficha llega despues del primer render', () => {
  const SIN_RESOLVER = {
    ficha: undefined,
    profesional: undefined,
    equipo: [],
    cargando: true,
    cargandoAgenda: false,
    error: null,
    vinculoDeclarado: true,
    elegir: vi.fn(),
    aplicarHorario: vi.fn(),
  }

  it('guardar sin tocar nada envia la reseña y la foto guardadas, no nulos', async () => {
    mia.pendientes = [SIN_RESOLVER]
    dobles.actualizarMiFicha.mockResolvedValue({
      biografia: FICHA.biografia,
      avatarUrl: FICHA.avatarUrl,
      avatarEncuadre: FICHA.avatarEncuadre,
    })

    const vista = render_()
    // Primer render: todavia no hay ficha, asi que no hay formulario.
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()

    // Llega la ficha.
    vista.rerender(arbol())

    expect(screen.getByRole('textbox', { name: /Reseña/i })).toHaveValue('Diez años de oficio.')
    expect(screen.getByTestId('foto')).toHaveTextContent('https://x/vieja.webp')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Guardar cambios' }))

    await waitFor(() =>
      expect(dobles.actualizarMiFicha).toHaveBeenCalledWith({
        biografia: 'Diez años de oficio.',
        avatarUrl: 'https://x/vieja.webp',
        avatarEncuadre: { x: 0, y: 0, zoom: 1 },
      }),
    )
  })

  /**
   * El otro lado del arreglo: el `key` de la ficha. Con el selector manual se
   * puede cambiar de ficha sin salir de la pantalla, y sin remontar el
   * formulario la ficha nueva heredaria el borrador escrito para la anterior
   * —y lo guardaria sobre ella—.
   */
  it('al cambiar de ficha, el formulario no arrastra el borrador de la anterior', async () => {
    mia.valor = { ...mia.valor, vinculoDeclarado: false }
    const vista = render_()
    const usuario = userEvent.setup()

    const area = screen.getByRole('textbox', { name: /Reseña/i })
    await usuario.clear(area)
    await usuario.type(area, 'Borrador a medias')

    const BERENICE: Profesional = {
      ...FICHA,
      id: '2',
      nombre: 'Berenice',
      biografia: 'Soy Berenice.',
      avatarUrl: null,
      avatarEncuadre: null,
    }
    mia.valor = {
      ...mia.valor,
      profesional: BERENICE,
      ficha: { ...(mia.valor.ficha as object), id: '2', name: 'Berenice', imageUrl: undefined },
      equipo: [BERENICE],
    }
    vista.rerender(arbol())

    expect(screen.getByRole('textbox', { name: /Reseña/i })).toHaveValue('Soy Berenice.')
    expect(dobles.actualizarMiFicha).not.toHaveBeenCalled()
  })
})
