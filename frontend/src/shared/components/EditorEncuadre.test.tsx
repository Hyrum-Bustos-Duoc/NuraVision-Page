// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ControlesEncuadre, FotoEncuadrable } from './EditorEncuadre'

/**
 * Gesto de arrastre del editor de encuadre (T13, nv-qa). jsdom no mide cajas
 * ni implementa la captura de puntero: se fija una caja de 200 x 100 y se
 * stubea `setPointerCapture`.
 */
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 100 })
  HTMLElement.prototype.setPointerCapture = vi.fn()
})

function pintar(props: Partial<Parameters<typeof FotoEncuadrable>[0]> = {}) {
  const onChange = vi.fn()
  render(<FotoEncuadrable src="/foto.webp" alt="Foto" encuadre={null} onChange={onChange} {...props} />)
  return { img: screen.getByRole('img', { name: 'Foto' }), onChange }
}

describe('FotoEncuadrable', () => {
  it('arrastrar desde el encuadre de partida, no acumulando cada movimiento', () => {
    const { img, onChange } = pintar({ encuadre: { x: 50, y: 50, zoom: 2 } })
    fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 50 })
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 120, clientY: 50 })
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 150, clientY: 70 })
    // 50 px de 200 = 25 puntos; 20 px de 100 = 20 puntos. Sin acumular el 1er paso.
    expect(onChange).toHaveBeenLastCalledWith({ x: 25, y: 30, zoom: 2 })
  })

  it('tras soltar, mover el puntero ya no cambia nada', () => {
    const { img, onChange } = pintar()
    fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 40, clientY: 0 })
    fireEvent.pointerUp(img, { pointerId: 1, clientX: 40, clientY: 0 })
    onChange.mockClear()
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 80, clientY: 0 })
    expect(onChange).not.toHaveBeenCalled()
  })

  describe('toque', () => {
    beforeAll(() => {
      HTMLElement.prototype.getBoundingClientRect = () =>
        ({ left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120, x: 10, y: 20, toJSON: () => ({}) }) as DOMRect
    })

    it('un toque fija el punto focal donde se toco y conserva el zoom', () => {
      const { img, onChange } = pintar({ encuadre: { x: 50, y: 50, zoom: 2 } })
      fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 40 })
      fireEvent.pointerUp(img, { pointerId: 1, clientX: 60, clientY: 40 })
      // (60-10)/200 = 25 %; (40-20)/100 = 20 %.
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith({ x: 25, y: 20, zoom: 2 })
    })

    it('un temblor de 2 px sigue siendo un toque', () => {
      const { img, onChange } = pintar()
      fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'touch', clientX: 110, clientY: 70 })
      fireEvent.pointerMove(img, { pointerId: 1, clientX: 112, clientY: 70 })
      fireEvent.pointerUp(img, { pointerId: 1, clientX: 112, clientY: 70 })
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith({ x: 51, y: 50, zoom: 1 })
    })

    it('un arrastre no cuenta ademas como toque', () => {
      const { img, onChange } = pintar()
      fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 50 })
      fireEvent.pointerMove(img, { pointerId: 1, clientX: 140, clientY: 50 })
      onChange.mockClear()
      fireEvent.pointerUp(img, { pointerId: 1, clientX: 140, clientY: 50 })
      expect(onChange).not.toHaveBeenCalled()
    })

    it('un toque fuera de la caja queda acotado a 0..100', () => {
      const { img, onChange } = pintar()
      fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'touch', clientX: 500, clientY: -50 })
      fireEvent.pointerUp(img, { pointerId: 1, clientX: 500, clientY: -50 })
      expect(onChange).toHaveBeenCalledWith({ x: 100, y: 0, zoom: 1 })
    })

    it('cancelado o deshabilitado no fija nada', () => {
      const a = pintar()
      fireEvent.pointerDown(a.img, { pointerId: 1, pointerType: 'touch', clientX: 60, clientY: 40 })
      fireEvent.pointerCancel(a.img, { pointerId: 1 })
      expect(a.onChange).not.toHaveBeenCalled()
    })
  })

  it('un segundo dedo no secuestra el arrastre del primero', () => {
    const { img, onChange } = pintar()
    fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 50 })
    fireEvent.pointerMove(img, { pointerId: 2, clientX: 0, clientY: 0 })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('el boton derecho del raton no arrastra', () => {
    const derecho = pintar()
    fireEvent.pointerDown(derecho.img, { pointerId: 1, pointerType: 'mouse', button: 2, clientX: 100, clientY: 50 })
    fireEvent.pointerMove(derecho.img, { pointerId: 1, clientX: 0, clientY: 0 })
    expect(derecho.onChange).not.toHaveBeenCalled()
  })

  it('deshabilitado no arrastra', () => {
    const { img, onChange } = pintar({ deshabilitado: true })
    fireEvent.pointerDown(img, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 50 })
    fireEvent.pointerMove(img, { pointerId: 1, clientX: 0, clientY: 0 })
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('ControlesEncuadre', () => {
  it('el deslizador va de 1 a 3 y parte en 1 con encuadre null', () => {
    render(<ControlesEncuadre foto="Foto" encuadre={null} onChange={vi.fn()} />)
    const zoom = screen.getByLabelText('Zoom de Foto') as HTMLInputElement
    expect(zoom.min).toBe('1')
    expect(zoom.max).toBe('3')
    expect(zoom.value).toBe('1')
  })

  it('un valor fuera de rango en el deslizador queda acotado a 3', () => {
    const onChange = vi.fn()
    render(<ControlesEncuadre foto="Foto" encuadre={{ x: 10, y: 10, zoom: 1 }} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Zoom de Foto'), { target: { value: '3' } })
    expect(onChange).toHaveBeenLastCalledWith({ x: 10, y: 10, zoom: 3 })
  })
})
