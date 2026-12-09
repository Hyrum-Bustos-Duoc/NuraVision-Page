// @vitest-environment jsdom
// jsdom: fileToStorableDataUrl usa FileReader. Los archivos de prueba pesan
// menos de 150 KB, asi que no pasan por canvas (que jsdom no implementa).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ImageError } from '@/shared/lib/image'
import { subirFoto } from './fotos'

const upload = vi.fn()
const getPublicUrl = vi.fn()
const from = vi.fn((_bucket: string) => ({ upload, getPublicUrl }))

vi.mock('./client', () => ({ supabase: { storage: { from: (b: string) => from(b) } } }))

function archivo(tipo: string, bytes = 64, nombre = 'foto') {
  return new File([new Uint8Array(bytes)], nombre, { type: tipo })
}

/** Ejecuta subirFoto y devuelve el error que lanzo, o falla si no lanzo. */
async function errorDe(promesa: Promise<unknown>): Promise<Error> {
  try {
    await promesa
  } catch (err) {
    return err as Error
  }
  throw new Error('se esperaba que subirFoto lanzara')
}

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ data: { path: 'x' }, error: null })
  getPublicUrl.mockReset().mockImplementation((ruta: string) => ({
    data: { publicUrl: `https://proyecto.supabase.co/storage/v1/object/public/contenido/${ruta}` },
  }))
  from.mockClear()
})

describe('subirFoto: camino feliz (criterio 1)', () => {
  it('sube al bucket contenido y devuelve la URL publica, no un data: URL', async () => {
    const url = await subirFoto(archivo('image/jpeg'), 'servicios')

    expect(url.startsWith('data:')).toBe(false)
    expect(url).toMatch(/^https:\/\/.+\/contenido\/servicios-\d+-[0-9a-f]{8}\.jpg$/)
    expect(from).toHaveBeenCalledWith('contenido')
    const [ruta, cuerpo, opciones] = upload.mock.calls[0]
    expect(ruta).toMatch(/^servicios-\d+-[0-9a-f]{8}\.jpg$/)
    expect(cuerpo).toBeInstanceOf(Blob)
    expect(opciones).toEqual({ contentType: 'image/jpeg', cacheControl: '31536000' })
    // La URL devuelta corresponde a la ruta subida, no a otra.
    expect(getPublicUrl).toHaveBeenCalledWith(ruta)
  })

  it('conserva la extension de PNG y WebP pequenos', async () => {
    await subirFoto(archivo('image/png'), 'productos')
    await subirFoto(archivo('image/webp'), 'productos')
    expect(upload.mock.calls[0][0]).toMatch(/\.png$/)
    expect(upload.mock.calls[1][0]).toMatch(/\.webp$/)
  })

  it('dos subidas seguidas usan nombres distintos (la cache del CDN no sirve la anterior)', async () => {
    await subirFoto(archivo('image/jpeg'), 'servicios')
    await subirFoto(archivo('image/jpeg'), 'servicios')
    expect(upload.mock.calls[0][0]).not.toBe(upload.mock.calls[1][0])
  })

  /**
   * La ruta de la foto de una ficha es el ALCANCE DE UN PERMISO, no un orden.
   *
   * La politica «La profesional sube la foto de su ficha» (0030, paso 7) concede
   * el insert solo si `name like 'profesionales/' || mi_profesional_id() ||
   * '-%'`. Es la unica escritura de Storage que no exige `es_staff()`, y depende
   * de que el front arme exactamente esa ruta: si alguien cambia el prefijo, la
   * subida vuelve al 403 que tenia antes de 0030 y NADA en la base lo delata.
   *
   * El guion final del prefijo tampoco es decorativo: sin el, `profesionales/1-%`
   * tambien casaria con la ficha 17.
   */
  it('una carpeta con el id de la ficha produce la ruta que exige la politica de 0030', async () => {
    await subirFoto(archivo('image/webp'), 'profesionales/7')

    const ruta = upload.mock.calls[0][0] as string
    expect(ruta).toMatch(/^profesionales\/7-\d+-[0-9a-f]{8}\.webp$/)
    // Lo mismo que evalua el `like` de la politica, escrito como lo evalua ella.
    expect(ruta.startsWith('profesionales/7-')).toBe(true)
    // Y no cae en el prefijo plano de las fotos que ya subio el estudio
    // (`profesionales-*`), que esa politica deja fuera a proposito.
    expect(ruta.startsWith('profesionales-')).toBe(false)
  })
})

describe('subirFoto: validacion local (criterio 2)', () => {
  it('rechaza un archivo que no es imagen sin llamar a Storage', async () => {
    const err = await errorDe(subirFoto(archivo('application/pdf'), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('El archivo debe ser una imagen (JPG, PNG o WebP).')
    expect(upload).not.toHaveBeenCalled()
  })

  it('rechaza un archivo sin tipo MIME (p. ej. HEIC en algunos sistemas)', async () => {
    const err = await errorDe(subirFoto(archivo(''), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(upload).not.toHaveBeenCalled()
  })

  it('rechaza una imagen de mas de 10 MB sin llamar a Storage', async () => {
    const err = await errorDe(subirFoto(archivo('image/jpeg', 10 * 1024 * 1024 + 1), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('La imagen supera los 10 MB.')
    expect(upload).not.toHaveBeenCalled()
  })

  /**
   * BUG: la validacion local acepta cualquier `image/*`, pero el bucket de 0014
   * solo admite image/jpeg, image/png e image/webp. Un GIF/SVG/HEIC de menos de
   * 150 KB se sube sin recomprimir, con extension `.jpg` y contentType real, y
   * Storage lo rechaza con un mensaje en ingles. El propio mensaje de error de
   * image.ts promete "JPG, PNG o WebP": deberia rechazarse antes de subir.
   */
  it.each(['image/gif', 'image/svg+xml', 'image/heic'])(
    'rechaza %s antes de llamar a Storage (el bucket no lo admite)',
    async (tipo) => {
      const err = await errorDe(subirFoto(archivo(tipo), 'servicios'))
      expect(err).toBeInstanceOf(ImageError)
      expect(upload).not.toHaveBeenCalled()
    },
  )
})

describe('subirFoto: errores de Storage (criterio 3)', () => {
  it('bucket inexistente: pide aplicar la migracion 0014', async () => {
    upload.mockResolvedValue({ data: null, error: { message: 'Bucket not found' } })
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('Falta el bucket de fotos: aplica la migración 0014_contenido_sitio.sql.')
    expect(getPublicUrl).not.toHaveBeenCalled()
  })

  it.each([
    'new row violates row-level security policy',
    'new row violates row-level security policy for table "objects"',
    'Unauthorized',
    'Request failed with status 403',
  ])('sin permiso (%s) subiendo una foto del sitio: pide cuenta de personal', async (mensaje) => {
    upload.mockResolvedValue({ data: null, error: { message: mensaje } })
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('Se requiere una cuenta de personal del estudio para subir fotos.')
  })

  /**
   * EL MISMO 403, OTRO CONSEJO, Y NO ES UN LUJO DE REDACCION.
   *
   * 0030 dejo de exigirle `es_staff()` a la profesional para subir su retrato:
   * le concedio el `insert` acotado a `profesionales/<su ficha>-`. Asi que un
   * 403 en ESE camino ya no significa que le falte ser personal, sino que su
   * cuenta no tiene ficha vinculada —`mi_profesional_id()` es null y el `like`
   * de la politica no casa nunca— o que eligio una ficha que no es la suya.
   * Mandarla a pedir una cuenta de administracion la manda a resolver el
   * problema equivocado, y es el unico que el estudio no deberia concederle.
   */
  it.each([
    'new row violates row-level security policy',
    'new row violates row-level security policy for table "objects"',
    'Unauthorized',
    'Request failed with status 403',
  ])('sin permiso (%s) subiendo su propia ficha: habla de la ficha vinculada', async (mensaje) => {
    upload.mockResolvedValue({ data: null, error: { message: mensaje } })
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'profesionales/7'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toContain('no tiene una ficha del equipo vinculada')
    // Y no la manda a conseguir permisos de administracion, que es justo lo que
    // este cambio dejo de ser necesario.
    expect(err.message).not.toContain('personal del estudio')
  })


  it('cualquier otro error de Storage llega como ImageError con el detalle', async () => {
    upload.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('No se pudo subir la foto: Failed to fetch')
    expect(getPublicUrl).not.toHaveBeenCalled()
  })

  /**
   * Sesion caducada a media accion: Storage responde con el error del JWT. Hoy
   * cae en el mensaje generico con el texto en ingles ("exp" claim...). Este
   * caso documenta el comportamiento actual; no es un criterio de la spec.
   */
  it('sesion caducada: hoy cae en el mensaje generico con el texto de Storage', async () => {
    upload.mockResolvedValue({ data: null, error: { message: 'jwt expired' } })
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'servicios'))
    expect(err).toBeInstanceOf(ImageError)
    expect(err.message).toBe('No se pudo subir la foto: jwt expired')
  })

  it('si upload lanza en vez de devolver error, la excepcion se propaga (no queda colgada)', async () => {
    upload.mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await errorDe(subirFoto(archivo('image/jpeg'), 'servicios'))
    expect(err).toBeInstanceOf(TypeError)
  })
})
