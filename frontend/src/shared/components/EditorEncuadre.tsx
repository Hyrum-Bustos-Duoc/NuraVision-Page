import { useId, useRef, type PointerEvent } from 'react'
import { Crosshair } from 'lucide-react'
import { conZoom, estiloEncuadre, moverEncuadre, puntoFocal } from '@/shared/lib/encuadre'
import type { Encuadre } from '@/shared/types'

/**
 * La foto del editor: se toca o se arrastra para elegir el punto focal.
 *
 * Se pinta con `estiloEncuadre`, el mismo que usa el sitio: lo que se ve aqui
 * es lo que se publica. Va dentro de una caja `relative overflow-hidden` con la
 * proporcion del hueco real; la caja la pone quien la usa.
 *
 * Pointer events y no mouse/touch por separado: cubren raton, dedo y lapiz.
 * `touch-none` evita que el dedo haga scroll de la pagina mientras arrastra, y
 * la captura del puntero sigue el gesto aunque salga de la foto.
 */
export function FotoEncuadrable({
  src,
  alt,
  encuadre,
  onChange,
  deshabilitado = false,
}: {
  src: string
  alt: string
  encuadre: Encuadre | null
  onChange: (encuadre: Encuadre) => void
  deshabilitado?: boolean
}) {
  // El encuadre de partida se congela al empezar: sumar cada movimiento al
  // valor ya movido aceleraria el arrastre.
  const arrastre = useRef<{
    id: number
    x: number
    y: number
    base: Encuadre | null
    movido: boolean
  } | null>(null)

  function soltar(e: PointerEvent<HTMLImageElement>) {
    arrastre.current = arrastre.current?.id === e.pointerId ? null : arrastre.current
  }

  // Un toque (sin arrastre) fija el punto focal donde se toco. Se mide contra
  // la caja contenedora y no contra la foto: la foto ya viene escalada por el
  // zoom y su rect no es el hueco que ve la clienta.
  function tocar(e: PointerEvent<HTMLImageElement>) {
    const inicio = arrastre.current
    if (!inicio || inicio.id !== e.pointerId || inicio.movido || e.type === 'pointercancel') return
    const caja = e.currentTarget.parentElement?.getBoundingClientRect()
    if (!caja || caja.width <= 0 || caja.height <= 0) return
    const x = ((e.clientX - caja.left) / caja.width) * 100
    const y = ((e.clientY - caja.top) / caja.height) * 100
    onChange(puntoFocal(inicio.base, x, y))
  }

  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      style={estiloEncuadre(encuadre)}
      className={`absolute inset-0 h-full w-full select-none object-cover ${
        deshabilitado ? '' : 'cursor-grab touch-none active:cursor-grabbing'
      }`}
      onPointerDown={(e) => {
        if (deshabilitado || (e.pointerType === 'mouse' && e.button !== 0)) return
        e.currentTarget.setPointerCapture(e.pointerId)
        arrastre.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: encuadre, movido: false }
      }}
      onPointerMove={(e) => {
        const inicio = arrastre.current
        if (!inicio || inicio.id !== e.pointerId) return
        // Menos de 4 px es el temblor de un toque, no un arrastre.
        if (!inicio.movido && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < 4) return
        inicio.movido = true
        // offsetWidth y no getBoundingClientRect: este mide la foto ya escalada
        // por el zoom, y el arrastre se haria mas lento cuanto mas zoom.
        const { offsetWidth, offsetHeight } = e.currentTarget
        onChange(moverEncuadre(inicio.base, e.clientX - inicio.x, e.clientY - inicio.y, offsetWidth, offsetHeight))
      }}
      onPointerUp={(e) => {
        tocar(e)
        soltar(e)
      }}
      onPointerCancel={soltar}
    />
  )
}

/**
 * Zoom 1-3 y «Centrar» (= `null`), bajo la foto que se arrastra. `foto` nombra
 * la foto para el lector de pantalla: en Panel -> Contenido hay dos editores
 * en la misma pagina y dos «Zoom» sin mas serian indistinguibles.
 */
export function ControlesEncuadre({
  foto,
  encuadre,
  onChange,
  deshabilitado = false,
}: {
  foto: string
  encuadre: Encuadre | null
  onChange: (encuadre: Encuadre | null) => void
  deshabilitado?: boolean
}) {
  const id = useId()
  const zoom = encuadre?.zoom ?? 1

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">Toca o arrastra la foto para elegir qué parte se ve.</p>
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={id} className="text-xs font-medium text-ink">
          Zoom<span className="sr-only"> de {foto}</span>
        </label>
        <input
          id={id}
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          disabled={deshabilitado}
          aria-valuetext={`${zoom.toFixed(2)} aumentos`}
          onChange={(e) => onChange(conZoom(encuadre, Number(e.target.value)))}
          className="w-32 cursor-pointer accent-olive-600 disabled:cursor-default"
        />
        <button
          type="button"
          disabled={deshabilitado || encuadre === null}
          onClick={() => onChange(null)}
          aria-label={`Centrar ${foto}`}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-ivory disabled:pointer-events-none disabled:opacity-40"
        >
          <Crosshair className="h-3.5 w-3.5" />
          Centrar
        </button>
      </div>
    </div>
  )
}
