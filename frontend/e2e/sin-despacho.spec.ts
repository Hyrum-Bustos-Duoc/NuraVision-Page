import { expect, test, type Page } from '@playwright/test'
import { simularTienda } from './fixtures/tienda'

/**
 * QA de quitar-despacho-tienda (2026-12-07): portada, pie y recorrido de compra
 * sin despacho. La base va simulada (catalogo, crear_pedido, contenido_sitio).
 */

async function contenidoGuardado(page: Page, datos: object) {
  await page.route('**/rest/v1/contenido_sitio*', (route) =>
    route.fulfill({ json: [{ datos, actualizado_en: '2026-12-01T12:00:00Z' }] }),
  )
}

function franjaEntregas(page: Page) {
  return page.locator('ul', { has: page.getByText('Retiro en el estudio', { exact: true }) })
}

test.describe('portada sin despacho', () => {
  test('sin contenido guardado: dos entregas que llenan la franja a 1280 px', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await simularTienda(page)
    await contenidoGuardado(page, {})
    await page.goto('/')

    const franja = franjaEntregas(page)
    await franja.scrollIntoViewIfNeeded()
    const celdas = franja.locator('li')
    await expect(celdas).toHaveCount(2)
    await expect(celdas.nth(0)).toContainText('Retiro en el estudio')
    await expect(celdas.nth(1)).toContainText('Entrega en tu cita')

    // Sin hueco: las dos celdas suman el ancho de la franja (gap de 1 px y borde).
    const ancho = (await franja.boundingBox())!.width
    const a = (await celdas.nth(0).boundingBox())!.width
    const b = (await celdas.nth(1).boundingBox())!.width
    expect(a + b).toBeGreaterThan(ancho - 4)
    expect(Math.abs(a - b)).toBeLessThan(2)

    await expect(page.locator('body')).not.toContainText(/despach/i)
  })

  test('R1: contenido guardado con despacho se sigue mostrando (se corrige en Admin)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await simularTienda(page)
    await contenidoGuardado(page, {
      tienda: {
        entregas: [
          { titulo: 'Despacho en 24–72 h', detalle: 'Gratis sobre $40.000 en Viña del Mar y Valparaíso' },
          { titulo: 'Retiro en el estudio', detalle: 'Listo en 2 horas, sin costo' },
          { titulo: 'Entrega en tu cita', detalle: 'Te lo dejamos listo para tu próxima reserva' },
        ],
      },
    })
    await page.goto('/')
    const franja = franjaEntregas(page)
    await franja.scrollIntoViewIfNeeded()
    await expect(franja.locator('li')).toHaveCount(3)
    await expect(franja).toContainText('Despacho en 24–72 h')
  })

  test('el pie dice «Retiro y entrega» y Nuria responde que no hay despacho', async ({ page }) => {
    await simularTienda(page)
    await contenidoGuardado(page, {})
    // Nuria espera a los servicios antes de responder; sin esto, contra un
    // proyecto que no responde, se queda en "escribiendo…".
    await page.route('**/rest/v1/servicios*', (route) => route.fulfill({ json: [] }))
    await page.goto('/')
    await expect(page.getByRole('contentinfo')).not.toContainText(/despach/i)
    await page.getByRole('button', { name: 'Retiro y entrega' }).click()

    const panel = page.getByRole('dialog', { name: /Nuria/ })
    await expect(panel.getByText('¿Cómo funcionan el retiro y la entrega?')).toBeVisible()
    await expect(
      panel.getByText(
        'No hacemos despacho a domicilio. Puedes retirar gratis en el estudio (listo en 2 horas) o te lo entregamos en tu próxima cita.',
      ),
    ).toBeVisible()
  })
})

test('recorrido: tienda → ficha → carrito → checkout con retiro y pago en estudio → confirmacion', async ({ page }) => {
  const { pedidos } = await simularTienda(page)
  await page.goto('/tienda/aceite-de-cuticula-nura')

  const ficha = page.getByRole('main')
  await expect(ficha.getByText('Retiro en Estudio Nura')).toBeVisible()
  await expect(ficha).not.toContainText(/despach/i)

  await page.getByRole('button', { name: /Agregar al carrito/ }).click()
  const carrito = page.getByRole('dialog', { name: 'Tu carrito' })
  await expect(carrito).not.toContainText(/despach/i)
  await carrito.getByRole('button', { name: 'Ir a pagar' }).click()

  await expect(page.getByRole('radio', { name: /Retiro en Estudio Nura/ })).toBeChecked()
  await page.getByLabel('Nombre', { exact: true }).fill('Ana Pérez')
  await page.getByLabel('Correo', { exact: true }).fill('ana@correo.cl')
  await page.getByRole('button', { name: 'Continuar al pago' }).click()
  await page.getByText('Pagar en el estudio').click()
  await page.getByRole('button', { name: /^Pagar \$9\.900$/ }).click()

  // El total de la confirmacion es el que devuelve la base (simulada).
  await expect(page.getByText('Pedido NV-P-000123 · $9.900')).toBeVisible()
  const cuerpo = pedidos[0].postDataJSON()
  expect(cuerpo).toMatchObject({ p_entrega: 'retiro', p_metodo_pago: 'estudio' })
  expect(cuerpo).not.toHaveProperty('p_direccion')
})
