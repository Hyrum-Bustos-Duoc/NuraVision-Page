// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ImageError } from '@/shared/lib/image'
import { ImageUploader } from './ImageUploader'

const subirFoto = vi.fn<(archivo: File, carpeta: string) => Promise<string>>()
vi.mock('@/shared/infrastructure/supabase/fotos', () => ({
  subirFoto: (archivo: File, carpeta: string) => subirFoto(archivo, carpeta),
}))

const URL_PUBLICA = 'https://proyecto.supabase.co/storage/v1/object/public/contenido/servicios-1-abcd1234.jpg'
// 12 caracteres base64 -> 9 bytes aproximados.
const DATA_URL = 'data:image/jpeg;base64,AAAAAAAAAAAA'

function foto(nombre = 'a.jpg') {
  return new File([new Uint8Array(8)], nombre, { type: 'image/jpeg' })
}

function inputArchivo(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]')
  if (!(input instanceof HTMLInputElement)) throw new Error('no hay input de archivo')
  return input
}

function diferido<T>() {
  let resolver!: (v: T) => void
  const promesa = new Promise<T>((r) => {
    resolver = r
  })
  return { promesa, resolver }
}

beforeEach(() => {
  subirFoto.mockReset()
})

describe('ImageUploader: subida', () => {
  it('sube con la carpeta recibida y entrega la URL publica a onChange (criterio 1)', async () => {
    subirFoto.mockResolvedValue(URL_PUBLICA)
    const onChange = vi.fn()
    const { container } = render(
      <ImageUploader label="Fotografía" carpeta="servicios" onChange={onChange} />,
    )

    const archivo = foto()
    await userEvent.upload(inputArchivo(container), archivo)

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(URL_PUBLICA))
    expect(subirFoto).toHaveBeenCalledWith(archivo, 'servicios')
  })

  it('sin carpeta usa el prefijo por defecto "fotos"', async () => {
    subirFoto.mockResolvedValue(URL_PUBLICA)
    const { container } = render(<ImageUploader label="Foto" onChange={vi.fn()} />)
    await userEvent.upload(inputArchivo(container), foto())
    await waitFor(() => expect(subirFoto).toHaveBeenCalledWith(expect.any(File), 'fotos'))
  })

  it('muestra el mensaje de ImageError y no llama a onChange (criterios 2 y 3)', async () => {
    subirFoto.mockRejectedValue(
      new ImageError('Se requiere una cuenta de personal del estudio para subir fotos.'),
    )
    const onChange = vi.fn()
    const { container } = render(<ImageUploader label="Foto" onChange={onChange} />)

    await userEvent.upload(inputArchivo(container), foto())

    expect(
      await screen.findByText('Se requiere una cuenta de personal del estudio para subir fotos.'),
    ).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('un error que no es ImageError (red) muestra el generico y quita el spinner', async () => {
    subirFoto.mockRejectedValue(new TypeError('Failed to fetch'))
    const { container } = render(<ImageUploader label="Foto" onChange={vi.fn()} />)

    await userEvent.upload(inputArchivo(container), foto())

    expect(await screen.findByText('No pudimos procesar la imagen.')).toBeInTheDocument()
    expect(container.querySelector('.animate-spin')).toBeNull()
  })

  it('muestra spinner mientras sube y lo quita al terminar', async () => {
    const subida = diferido<string>()
    subirFoto.mockReturnValue(subida.promesa)
    const { container } = render(<ImageUploader label="Foto" onChange={vi.fn()} />)

    await userEvent.upload(inputArchivo(container), foto())
    expect(container.querySelector('.animate-spin')).not.toBeNull()

    await act(async () => subida.resolver(URL_PUBLICA))
    expect(container.querySelector('.animate-spin')).toBeNull()
  })

  it('un error previo se limpia al volver a subir con exito', async () => {
    subirFoto.mockRejectedValueOnce(new ImageError('La imagen supera los 10 MB.'))
    subirFoto.mockResolvedValueOnce(URL_PUBLICA)
    const { container } = render(<ImageUploader label="Foto" onChange={vi.fn()} />)

    await userEvent.upload(inputArchivo(container), foto())
    expect(await screen.findByText('La imagen supera los 10 MB.')).toBeInTheDocument()

    await userEvent.upload(inputArchivo(container), foto())
    await waitFor(() => expect(screen.queryByText('La imagen supera los 10 MB.')).toBeNull())
  })

  /**
   * BUG (concurrencia): el input sigue activo mientras sube. Si se elige la
   * foto A y, antes de que termine, la foto B, y A tarda mas que B, onChange
   * recibe A al final: el formulario guarda la foto que el usuario ya
   * descarto. Con base64 la ventana era de milisegundos; con red son segundos.
   */
  it('la ultima foto elegida es la que queda, aunque una subida anterior termine despues', async () => {
    const lenta = diferido<string>()
    const rapida = diferido<string>()
    subirFoto.mockReturnValueOnce(lenta.promesa).mockReturnValueOnce(rapida.promesa)
    const onChange = vi.fn()
    const { container } = render(<ImageUploader label="Foto" onChange={onChange} />)

    await userEvent.upload(inputArchivo(container), foto('a.jpg'))
    await userEvent.upload(inputArchivo(container), foto('b.jpg'))

    await act(async () => rapida.resolver('https://x/contenido/b.jpg'))
    expect(onChange).toHaveBeenCalledWith('https://x/contenido/b.jpg')
    await act(async () => lenta.resolver('https://x/contenido/a.jpg'))

    expect(onChange).toHaveBeenLastCalledWith('https://x/contenido/b.jpg')
  })
})

describe('ImageUploader: valor guardado', () => {
  it('muestra una URL publica sin etiqueta de tamano (criterio 4)', () => {
    const { container } = render(
      <ImageUploader label="Foto" value={URL_PUBLICA} onChange={vi.fn()} />,
    )
    expect(container.querySelector('img')).toHaveAttribute('src', URL_PUBLICA)
    expect(screen.queryByText(/\d+ (B|KB|MB)$/)).toBeNull()
  })

  it('sigue mostrando un base64 antiguo, con su etiqueta de tamano (criterio 4)', () => {
    const { container } = render(<ImageUploader label="Foto" value={DATA_URL} onChange={vi.fn()} />)
    expect(container.querySelector('img')).toHaveAttribute('src', DATA_URL)
    expect(screen.getByText('9 B')).toBeInTheDocument()
  })

  it('sin valor: placeholder y boton "Subir foto", sin "Quitar" ni tamano', () => {
    render(<ImageUploader label="Foto" onChange={vi.fn()} />)
    expect(screen.getByText('Sin imagen')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Subir foto' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Quitar/ })).toBeNull()
  })

  it.each([URL_PUBLICA, DATA_URL])(
    'Quitar llama a onChange(undefined) sin tocar Storage (criterio 5): %s',
    async (valor) => {
      const onChange = vi.fn()
      render(<ImageUploader label="Foto" value={valor} onChange={onChange} />)
      await userEvent.click(screen.getByRole('button', { name: /Quitar/ }))
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith(undefined)
      expect(subirFoto).not.toHaveBeenCalled()
    },
  )
})

describe('ImageUploader: encuadre', () => {
  const ENCUADRE = { x: 20, y: 30, zoom: 2 }

  it('sin onEncuadreChange no muestra controles de encuadre', () => {
    render(<ImageUploader label="Foto" value={URL_PUBLICA} onChange={vi.fn()} />)
    expect(screen.queryByLabelText(/Zoom/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Centrar/ })).toBeNull()
  })

  it('pinta la vista previa con el encuadre recibido, igual que el sitio', () => {
    render(
      <ImageUploader label="Foto" value={URL_PUBLICA} onChange={vi.fn()} encuadre={ENCUADRE} onEncuadreChange={vi.fn()} />,
    )
    const img = screen.getByRole('img', { name: 'Foto' })
    expect(img.style.objectPosition).toBe('20% 30%')
    expect(img.style.scale).toBe('2')
  })

  it('el zoom conserva el punto focal y «Centrar» lo deja en null', async () => {
    const onEncuadreChange = vi.fn()
    render(
      <ImageUploader
        label="Foto"
        value={URL_PUBLICA}
        onChange={vi.fn()}
        encuadre={ENCUADRE}
        onEncuadreChange={onEncuadreChange}
      />,
    )
    fireEvent.change(screen.getByLabelText('Zoom de Foto'), { target: { value: '2.5' } })
    expect(onEncuadreChange).toHaveBeenLastCalledWith({ x: 20, y: 30, zoom: 2.5 })

    await userEvent.click(screen.getByRole('button', { name: 'Centrar Foto' }))
    expect(onEncuadreChange).toHaveBeenLastCalledWith(null)
  })

  it('«Centrar» esta deshabilitado si ya esta centrado', () => {
    render(<ImageUploader label="Foto" value={URL_PUBLICA} onChange={vi.fn()} onEncuadreChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Centrar Foto' })).toBeDisabled()
  })

  it('subir otra foto devuelve el encuadre a null', async () => {
    subirFoto.mockResolvedValue(URL_PUBLICA)
    const onEncuadreChange = vi.fn()
    const { container } = render(
      <ImageUploader label="Foto" value={DATA_URL} onChange={vi.fn()} encuadre={ENCUADRE} onEncuadreChange={onEncuadreChange} />,
    )
    await userEvent.upload(inputArchivo(container), foto())
    await waitFor(() => expect(onEncuadreChange).toHaveBeenCalledWith(null))
  })

  it('quitar la foto devuelve el encuadre a null', async () => {
    const onEncuadreChange = vi.fn()
    render(
      <ImageUploader label="Foto" value={URL_PUBLICA} onChange={vi.fn()} encuadre={ENCUADRE} onEncuadreChange={onEncuadreChange} />,
    )
    await userEvent.click(screen.getByRole('button', { name: /Quitar/ }))
    expect(onEncuadreChange).toHaveBeenCalledWith(null)
  })
})
