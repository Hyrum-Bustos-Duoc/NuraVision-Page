import { expect, test } from '@playwright/test'
import { simularPanelStaff } from './fixtures/panel'

type Guardado = { encuadres: { bandaIA: { x: number; y: number; zoom: number } | null } }

/**
 * Editor de encuadre (mejoras-visuales-cliente-2026-12, T5) sobre la foto de la
 * banda IA: es la unica foto con encuadre cuyo guardado esta simulado entero
 * en memoria (contenido_sitio), asi que no depende de que 0024 este aplicada.
 */
test('arrastrar y hacer zoom en el panel se publica igual en la portada', async ({ page }) => {
  const { guardados } = await simularPanelStaff(page)
  await page.goto('/admin/contenido')

  const foto = page.getByRole('img', { name: 'Banda NuraVision IA' })
  await foto.scrollIntoViewIfNeeded()
  const caja = (await foto.boundingBox())!
  const cx = caja.x + caja.width / 2
  const cy = caja.y + caja.height / 2

  // Arrastrar la foto 20 % a la izquierda y 10 % hacia abajo lleva el punto
  // focal a la derecha (x 70) y arriba (y 40): se arrastra la foto, no el punto.
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx - caja.width * 0.2, cy + caja.height * 0.1, { steps: 8 })
  await page.mouse.up()

  await page.getByRole('slider', { name: 'Zoom de Banda NuraVision IA' }).fill('2')
  await expect(foto).toHaveCSS('scale', '2')

  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Contenido publicado')).toBeVisible()

  const encuadre = (guardados[0] as Guardado).encuadres.bandaIA!
  expect(encuadre.x).toBeCloseTo(70, 0)
  expect(encuadre.y).toBeCloseTo(40, 0)
  expect(encuadre.zoom).toBe(2)

  await page.goto('/')
  const publicada = page.getByRole('img', { name: /Mano con manicura natural/ })
  await expect(publicada).toHaveCSS('object-position', `${encuadre.x}% ${encuadre.y}%`)
  await expect(publicada).toHaveCSS('scale', '2')

  // «Centrar» vuelve a null y se publica asi.
  await page.goto('/admin/contenido')
  await page.getByRole('button', { name: 'Centrar Banda NuraVision IA' }).click()
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('Contenido publicado')).toBeVisible()
  expect((guardados[1] as Guardado).encuadres.bandaIA).toBeNull()
})
