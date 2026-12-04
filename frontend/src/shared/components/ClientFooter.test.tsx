// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CONTENIDO_POR_DEFECTO } from '@/modules/contenido/application'

/**
 * Redes del footer (spec interfaz-cliente, «Redes del footer»). El numero de
 * WhatsApp es una constante; se mockea el modulo para probar tambien la rama
 * sin numero, que la app real ya no muestra.
 */

const redes = vi.hoisted(() => ({ instagram: 'https://www.instagram.com/estudionura.1', whatsapp: '' }))

vi.mock('@/shared/content/sitio', async (original) => ({
  ...(await original<typeof import('@/shared/content/sitio')>()),
  REDES_ESTUDIO: redes,
}))
vi.mock('@/modules/nuria/ui/useNuria', () => ({ useNuria: () => ({ enviar: vi.fn() }) }))
vi.mock('@/modules/contenido/ui/useContenido', () => ({
  useContenido: () => ({ contenido: CONTENIDO_POR_DEFECTO }),
}))
vi.mock('@/modules/newsletter/ui/NewsletterForm', () => ({ NewsletterForm: () => null }))

const { ClientFooter } = await import('./ClientChrome')

function pintar() {
  render(
    <MemoryRouter>
      <ClientFooter />
    </MemoryRouter>,
  )
  return screen.getByRole('list', { name: 'Redes del estudio' })
}

describe('ClientFooter · redes', () => {
  beforeEach(() => {
    redes.whatsapp = ''
  })

  it('Instagram abre en pestaña nueva con noopener', () => {
    const ig = within(pintar()).getByRole('link', { name: /Instagram/ })
    expect(ig.getAttribute('href')).toMatch(/^https:\/\/www\.instagram\.com\/estudionura\.1\/?$/)
    expect(ig.getAttribute('target')).toBe('_blank')
    expect(ig.getAttribute('rel')).toMatch(/\bnoopener\b/)
  })

  it('con la constante vacia no hay WhatsApp ni TikTok en todo el footer', () => {
    pintar()
    const pie = screen.getByRole('contentinfo')
    expect(pie.textContent).not.toMatch(/whatsapp|tiktok/i)
    expect(pie.querySelector('a[href*="wa.me"]')).toBeNull()
  })

  it('con numero confirmado enlaza a wa.me con solo digitos', () => {
    redes.whatsapp = '56977432183'
    const wa = within(pintar()).getByRole('link', { name: /WhatsApp/ })
    expect(wa.getAttribute('href')).toBe('https://wa.me/56977432183')
    expect(wa.getAttribute('target')).toBe('_blank')
    expect(wa.getAttribute('rel')).toMatch(/\bnoopener\b/)
  })

  // La spec pide «sin +, espacios ni guiones»: un numero pegado como se
  // escribe en Chile no debe romper el enlace.
  it('un numero pegado con formato humano sale normalizado en el enlace', () => {
    redes.whatsapp = '+56 9 7743-2183'
    const wa = within(pintar()).getByRole('link', { name: /WhatsApp/ })
    expect(wa.getAttribute('href')).toBe('https://wa.me/56977432183')
  })
})
