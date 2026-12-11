import { supabase } from './client'
import { fileToStorableDataUrl, ImageError } from '@/shared/lib/image'

/**
 * Bucket publico de fotos (migracion 0014); cualquiera puede leer por URL.
 *
 * Escribir es otra cosa. 0014 lo dejo en manos del personal (`es_staff()`), y
 * 0030 abrio una sola rendija mas: una profesional puede AÑADIR objetos bajo el
 * prefijo `profesionales/<su ficha>-`, y nada mas —ni pisar, ni borrar, ni
 * escribir bajo el prefijo de otra ficha—. De ahi que un 403 de aqui ya no
 * signifique una sola cosa; ver `motivoDelRechazo` mas abajo.
 *
 * El bucket tambien acota por su cuenta: 5 MiB y solo jpeg, png y webp,
 * declarados en 0014:92-97. El filtro de tipo de unas lineas mas abajo es para
 * no gastar la subida, no la frontera.
 */

const BUCKET = 'contenido'
const TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp']

async function aBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}

/**
 * Comprime una foto, la sube a Storage y devuelve su URL publica.
 *
 * `carpeta` prefija el nombre. Para las fotos del sitio eso es cosmetico
 * ("servicios-...", "productos-...": sirve para distinguirlas en el panel de
 * Supabase), pero con una barra deja de serlo: `profesionales/7` produce
 * `profesionales/7-...`, que es un prefijo real en el bucket y la frontera
 * exacta que mira la politica de 0030. Cambiar esta plantilla —quitar el guion,
 * mover la barra— le devuelve el 403 a la profesional sin que nada en la base
 * lo delate; `fotos.test.ts` fija la cadena resultante por eso.
 *
 * El nombre lleva marca de tiempo y sufijo aleatorio: una URL que no cambia se
 * quedaria en la cache del CDN mostrando la foto anterior. De paso es lo que
 * impide pisar una foto existente, porque la subida no usa `upsert` y la
 * profesional no tiene permiso de UPDATE.

 */
export async function subirFoto(archivo: File, carpeta: string): Promise<string> {
  // El bucket (0014) solo admite estos tipos: se rechaza antes de gastar red.
  if (!TIPOS_PERMITIDOS.includes(archivo.type)) {
    throw new ImageError('El archivo debe ser una imagen (JPG, PNG o WebP).')
  }
  const comprimida = await aBlob(await fileToStorableDataUrl(archivo, { maxDimension: 1400, quality: 0.82 }))
  const extension = comprimida.type === 'image/png' ? 'png' : comprimida.type === 'image/webp' ? 'webp' : 'jpg'
  const ruta = `${carpeta}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`

  const { error } = await supabase.storage.from(BUCKET).upload(ruta, comprimida, {
    contentType: comprimida.type,
    cacheControl: '31536000',
  })
  if (error) {
    if (/bucket not found/i.test(error.message)) {
      throw new ImageError('Falta el bucket de fotos: aplica la migración 0014_contenido_sitio.sql.')
    }
    if (/row-level security|unauthorized|403/i.test(error.message)) {
      throw new ImageError(motivoDelRechazo(carpeta))
    }

    throw new ImageError(`No se pudo subir la foto: ${error.message}`)
  }
  return supabase.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl
}

/**
 * Por que el 403 de Storage ya no puede tener un solo mensaje.
 *
 * Hasta 0030 solo el personal escribia el bucket, asi que «pide una cuenta de
 * personal» era siempre el consejo correcto. Ahora una profesional sube su
 * propio retrato, y si recibe un 403 en ESE camino el motivo no es que le falte
 * ser personal —0030 dejo de exigirlo— sino que su cuenta no tiene ficha
 * vinculada, o que la ruta no corresponde a su ficha. Mandarla a pedir una
 * cuenta de administracion seria enviarla a resolver el problema equivocado.
 *
 * Se decide por el PREFIJO y no por el rol a proposito: aqui no hay forma
 * fiable de saber que marcas lleva el token —el JWT puede ir por detras de la
 * base—, mientras que la carpeta dice sin ambiguedad que camino se intento.
 */
function motivoDelRechazo(carpeta: string): string {
  if (carpeta.startsWith('profesionales/')) {
    return 'No pudimos subir tu fotografía: tu cuenta no tiene una ficha del equipo vinculada, o la ficha elegida no es la tuya. Pídele al estudio que la vincule.'
  }
  return 'Se requiere una cuenta de personal del estudio para subir fotos.'
}
