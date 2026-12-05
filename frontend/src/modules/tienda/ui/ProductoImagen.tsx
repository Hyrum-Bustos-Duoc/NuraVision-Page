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
  producto: Pick<Producto, 'nombre' | 'imagenUrl' | 'imagenEncuadre'> & Partial<Pick<Producto, 'stock'>>
  className?: string
  marcador?: boolean
}) {
  if (producto.imagenUrl) {
    return (
      <div className={`relative overflow-hidden bg-nv-tint2 ${className}`}>
        <img
          src={producto.imagenUrl}
          alt={producto.nombre}
          loading="lazy"
          style={estiloEncuadre(producto.imagenEncuadre)}
          className="h-full w-full object-cover"
        />
        {producto.stock === 0 && <CintaSinStock />}
      </div>
    )
  }

  if (!marcador) return null

  return <div role="img" aria-label={`${producto.nombre}: sin foto`} className={`placeholder-stripes ${className}`} />
}

/**
 * Cinta roja en diagonal sobre la esquina de la foto cuando el producto se
 * agoto (`stock === 0`). `stock === null` es "sin control de stock": no se marca.
 */
function CintaSinStock() {
  return (
    <span
      aria-label="Sin stock"
      className="pointer-events-none absolute -left-[46px] top-[22px] w-[170px] -rotate-45 bg-red-600 py-1 text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-white shadow-md"
    >
      Sin stock
    </span>
  )
}
