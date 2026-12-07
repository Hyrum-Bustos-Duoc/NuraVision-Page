/**
 * Direccion del servicio Python (services/api): vision, recomendaciones y
 * reportes. En local es uvicorn en el puerto 8000; se cambia con
 * VITE_VISION_API_URL en frontend/.env.local.
 *
 * Vive en shared porque la usan dos modulos (analisis y reportes) y un modulo
 * no importa de otro.
 */
export const URL_API_VISION = String(import.meta.env.VITE_VISION_API_URL ?? 'http://localhost:8000').replace(
  /\/+$/,
  '',
)
