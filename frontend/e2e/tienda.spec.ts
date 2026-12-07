import { expect, test } from '@playwright/test'
import { simularTienda } from './fixtures/tienda'

test.describe('tienda', () => {
  test('compra con retiro en el estudio', async ({ page }) => {
    const { pedidos } = await simularTienda(page)
    await page.goto('/tienda')

    await page.getByRole('button', { name: 'Agregar Aceite de cutícula Nura al carrito' }).click()
    const carrito = page.getByRole('dialog', { name: 'Tu carrito' })
    await expect(carrito).not.toContainText(/despacho/i)
    await carrito.getByRole('button', { name: 'Ir a pagar' }).click()

    await expect(page.getByRole('heading', { name: '¿Cómo quieres recibirlo?' })).toBeVisible()
    // Retiro es la entrega por defecto: no hace falta elegirlo.
    await expect(page.getByRole('radio', { name: /Retiro en Estudio Nura/ })).toBeChecked()
    await page.getByLabel('Nombre', { exact: true }).fill('Ana Pérez')
    await page.getByLabel('Correo', { exact: true }).fill('ana@correo.cl')
    await page.getByRole('button', { name: 'Continuar al pago' }).click()

    // Webpay es el medio por defecto y saca del sitio; pagar en el estudio es
    // el que termina en la confirmacion local.
    await page.getByText('Pagar en el estudio').click()
    await page.getByRole('button', { name: /^Pagar \$9\.900$/ }).click()
    await expect(page.getByRole('heading', { name: 'Pedido confirmado' })).toBeVisible()
    await expect(page.getByText('Pedido NV-P-000123 · $9.900')).toBeVisible()
    await expect(page.getByRole('button', { name: /Abrir carrito, 0 productos/ })).toBeVisible()

    // El navegador manda productos y cantidades, nunca precios: los fija la base.
    const cuerpo = pedidos[0].postDataJSON()
    expect(cuerpo.p_items).toEqual([{ slug: 'aceite-de-cuticula-nura', cantidad: 1 }])
    expect(JSON.stringify(cuerpo)).not.toContain('9900')
    expect(cuerpo).toMatchObject({ p_entrega: 'retiro', p_metodo_pago: 'estudio' })
    // Desde 0029 la base ignora direccion y comuna: el navegador ya no las manda.
    expect(cuerpo).not.toHaveProperty('p_direccion')
    expect(cuerpo).not.toHaveProperty('p_comuna')
  })

  test('el checkout no ofrece despacho', async ({ page }) => {
    await simularTienda(page)
    await page.goto('/tienda/kit-ritual-manos')
    await expect(page.getByText(/Despacho a domicilio/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Comprar ahora' }).click()

    await expect(page.getByRole('heading', { name: '¿Cómo quieres recibirlo?' })).toBeVisible()
    const entregas = page.getByRole('group', { name: 'Modo de entrega' }).getByRole('radio')
    await expect(entregas).toHaveCount(2)
    await expect(page.getByRole('radio', { name: /Retiro en Estudio Nura/ })).toBeChecked()
    await expect(page.getByText(/despacho/i)).toHaveCount(0)
    await expect(page.getByLabel('Comuna')).toHaveCount(0)
    await expect(page.getByLabel('Calle y número')).toHaveCount(0)
  })

  test('el filtro viaja en la URL', async ({ page }) => {
    await simularTienda(page)
    await page.goto('/tienda?categoria=cabello')
    await expect(page.getByText('3 productos')).toBeVisible()
    await page.getByRole('button', { name: 'Piel' }).click()
    await expect(page).toHaveURL(/categoria=piel/)
    await expect(page.getByText('2 productos')).toBeVisible()
  })

  test('el carrito sobrevive a una recarga', async ({ page }) => {
    await simularTienda(page)
    await page.goto('/tienda')
    await page.getByRole('button', { name: 'Agregar Kit Ritual Manos en casa al carrito' }).click()
    await page.reload()
    await expect(page.getByRole('button', { name: /Abrir carrito, 1 producto/ })).toBeVisible()
  })
})

test.describe('nuria', () => {
  test('recomienda y agrega todo al carrito', async ({ page }) => {
    await simularTienda(page)
    await page.goto('/')
    await page.getByRole('button', { name: '“Mis uñas se quiebran, ¿qué uso?”' }).first().click()

    const panel = page.getByRole('dialog', { name: /Nuria/ })
    await expect(panel.getByText('Aceite de cutícula Nura')).toBeVisible()
    await panel.getByRole('button', { name: 'Agregar todo al carrito' }).click()
    await expect(panel.getByText(/Listo, agregué 3 productos/)).toBeVisible()
    await expect(page.getByRole('button', { name: /Abrir carrito, 3 productos/ })).toBeVisible()
  })
})
