/**
 * Ramas recortadas de la lamina acuarela que entrego la clienta (2026-12-03),
 * con el fondo negro quitado a alfa real. El ancho/alto son los del archivo:
 * reservan la proporcion y evitan el salto de maquetacion al cargar.
 */
const RAMAS = {
  1: { src: '/olivo-1.webp', width: 370, height: 568 },
  2: { src: '/olivo-2.webp', width: 457, height: 404 },
  3: { src: '/olivo-3.webp', width: 309, height: 575 },
} as const

/**
 * Rama de olivo decorativa.
 *
 * Va detras del contenido (`-z-10`), asi que el contenedor necesita
 * `relative isolate`: `isolate` abre un contexto de apilamiento propio y evita
 * que la rama se vaya detras del fondo de la seccion. Quien la usa solo decide
 * cual rama, posicion, tamaño y giro con `className`.
 */
export function RamaOlivo({ variante = 1, className = '' }: { variante?: keyof typeof RAMAS; className?: string }) {
  const rama = RAMAS[variante]
  return (
    <img
      src={rama.src}
      alt=""
      aria-hidden="true"
      width={rama.width}
      height={rama.height}
      loading="lazy"
      decoding="async"
      className={`pointer-events-none absolute -z-10 h-auto select-none opacity-30 ${className}`}
    />
  )
}
