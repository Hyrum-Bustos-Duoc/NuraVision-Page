import { supabase } from './client'
import { fileToStorableDataUrl, ImageError } from '@/shared/lib/image'

/**
 * Bucket publico de fotos (migracion 0014). Solo el personal puede escribir;
 * cualquiera puede leer por URL. No hace falta SQL nuevo.
 */
const BUCKET = 'contenido'
const TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp']

async function aBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob()
}

/**
 * Comprime una foto, la sube a Storage y devuelve su URL publica.
 *
 * `carpeta` solo prefija el nombre ("servicios-...", "productos-...") para
 * poder distinguir las fotos en el panel de Supabase. El nombre lleva marca de
 * tiempo y sufijo aleatorio: una URL que no cambia se quedaria en la cache del
 * CDN mostrando la foto anterior.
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
      throw new ImageError('Se requiere una cuenta de personal del estudio para subir fotos.')
    }
    throw new ImageError(`No se pudo subir la foto: ${error.message}`)
  }
  return supabase.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl
}
