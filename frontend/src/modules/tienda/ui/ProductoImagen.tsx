import { estiloEncuadre } from '@/shared/lib/encuadre'
import type { Producto } from '../domain/producto.types'

/**
 * Foto del producto. La proporcion la pone quien lo usa: 1:1 en tarjeta, 4:5
 * en el detalle.
 *
 * Sin foto, en el sitio de clientas no se pinta nada (design.md §3 de
 * mejoras-visuales-cliente-2026-12, 2026-12-03): un cuadro vacio o con el
 * nombre en mono se leia como "imagen pendiente". Quien envuelve la imagen en
 * un enlace o boton debe comprobar `imagenUrl` antes, para no dejar un control
 * vacio. `marcador` es solo para el panel, donde el hueco a rayas si informa.
 */
export function ProductoImagen({
  producto,
  className = '',
  marcador = false,
}: {
  producto: Pick<Producto, 'nombre' | 'imagenUrl' | 'imagenEncuadre'>
  className?: string
  marcador?: boolean
}) {
  if (producto.imagenUrl) {
    return (
      <div className={`overflow-hidden bg-nv-tint2 ${className}`}>
        <img
          src={producto.imagenUrl}
          alt={producto.nombre}
          loading="lazy"
          style={estiloEncuadre(producto.imagenEncuadre)}
          className="h-full w-full object-cover"
        />
      </div>
    )
  }

  if (!marcador) return null

  return <div role="img" aria-label={`${producto.nombre}: sin foto`} className={`placeholder-stripes ${className}`} />
}
