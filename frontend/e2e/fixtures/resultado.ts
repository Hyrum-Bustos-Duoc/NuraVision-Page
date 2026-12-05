import { expect, type Page } from '@playwright/test'

/**
 * El resultado del analisis agrupa la forma con las recomendaciones, la foto con sus
 * recortes y el reporte clinico en tres secciones desplegables que llegan colapsadas. Los specs que miran
 * su contenido las abren primero; el contenido ya esta montado (oculto), asi que
 * abrir no dispara ninguna peticion.
 */
export async function abrirSeccion(page: Page, titulo: 'Recomendación de Diseño' | 'Ver qué se analizó' | 'Análisis clínico') {
  const boton = page.getByRole('button', { name: titulo })
  await expect(boton).toHaveAttribute('aria-expanded', 'false')
  await boton.click()
  await expect(boton).toHaveAttribute('aria-expanded', 'true')
}
