import type { EntregaPedido, EstadoPedido, MetodoPagoPedido } from '@/shared/types/supabase'

export type { EntregaPedido, EstadoPedido, MetodoPagoPedido }

/**
 * Entregas que se pueden pedir hoy.
 *
 * `despacho` sigue en el enum de la base porque hay pedidos historicos que lo
 * usan (Postgres no permite quitar un valor de un enum sin recrear el tipo),
 * pero desde 0029_tienda_sin_despacho.sql crear_pedido() lo rechaza. Por eso
 * lo que se escribe usa este tipo y lo que se lee sigue usando EntregaPedido.
 */
export type EntregaTienda = Exclude<EntregaPedido, 'despacho'>

/**
 * Lo que el navegador manda para crear un pedido.
 *
 * NO lleva precios a proposito: crear_pedido() los lee de la base. Mandarlos
 * solo invitaria a creer que sirven de algo.
 */
export interface NuevoPedido {
  items: { slug: string; cantidad: number }[]
  nombre: string
  email: string
  telefono?: string
  entrega: EntregaTienda
  /** Solo con entrega en cita: la reserva propia donde se entrega. */
  reservaId?: string
  metodoPago: MetodoPagoPedido
}

/** Lo que devuelve la base al crear el pedido: los montos que valen. */
export interface PedidoCreado {
  id: string
  codigo: string
  subtotal: number
  descuento: number
  total: number
}

export interface ItemPedido {
  nombre: string
  precioUnitario: number
  cantidad: number
  descuento: number
}

/**
 * Pedido leido de la base (panel del estudio).
 *
 * Conserva `direccion`, `comuna` y `costoEnvio`: los pedidos con despacho
 * anteriores a 0029 siguen en la base y el panel tiene que poder mostrarlos.
 */
export interface Pedido {
  id: string
  codigo: string
  creadoEn: string
  clienteNombre: string
  clienteEmail: string
  clienteTelefono: string | null
  entrega: EntregaPedido
  direccion: string | null
  comuna: string | null
  reservaId: string | null
  metodoPago: MetodoPagoPedido
  estado: EstadoPedido
  subtotal: number
  costoEnvio: number
  descuento: number
  total: number
  items: ItemPedido[]
}
