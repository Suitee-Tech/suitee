import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseListingFilters, parsePrice } from '@/lib/listing-filters'
import { resolveSiteAssetUrl } from '@/lib/format'
import { buildPageMetadata } from '@/lib/seo'
import type { Page, Tenant } from '@/payload-types'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('parsePrice preserves decimal dots, parses PT-BR thousands, and rejects negatives', () => {
  assert.equal(parsePrice('1500.5'), 1500.5)
  assert.equal(parsePrice('350000.00'), 350000)
  assert.equal(parsePrice('1.500'), 1500)
  assert.equal(parsePrice('1.500.000'), 1500000)
  assert.equal(parsePrice('1.500.000,75'), 1500000.75)
  assert.equal(parsePrice('R$ 450,50'), 450.5)
  assert.equal(parsePrice('-100'), undefined)
  assert.equal(parsePrice('abc'), undefined)

  const filters = parseListingFilters({ minPrice: '1500.5', maxPrice: '-10', q: 'Vila Mariana' })
  assert.equal(filters.minPrice, 1500.5)
  assert.equal(filters.maxPrice, undefined)
  assert.equal(filters.q, 'Vila Mariana')
})

test('resolveSiteAssetUrl rejects dangerous URIs and accepts safe image URLs', () => {
  assert.equal(resolveSiteAssetUrl('javascript:alert(1)', ''), null)
  assert.equal(resolveSiteAssetUrl('data:image/svg+xml;base64,PHN2Zz4=', ''), null)
  assert.equal(resolveSiteAssetUrl('//evil.example/a.png', ''), null)
  assert.equal(resolveSiteAssetUrl('/suitee-logo.png', ''), '/suitee-logo.png')
  assert.equal(resolveSiteAssetUrl('https://cdn.example.com/foto.jpg', ''), 'https://cdn.example.com/foto.jpg')
})

test('home search uses q across city/neighborhood and header uses MobileNavMenu', () => {
  const homeSource = fs.readFileSync(
    path.join(webRoot, 'src/app/(site)/site/[tenant]/page.tsx'),
    'utf8',
  )
  assert.match(homeSource, /name="q"/)
  assert.doesNotMatch(homeSource, /name="city"/)

  const headerSource = fs.readFileSync(
    path.join(webRoot, 'src/components/site/SiteHeader.tsx'),
    'utf8',
  )
  assert.match(headerSource, /MobileNavMenu/)

  for (const relPath of [
    'src/components/site/ListingCard.tsx',
    'src/components/site/ListingGallery.tsx',
    'src/components/site/FavoritesList.tsx',
    'src/components/site/BrandMark.tsx',
  ]) {
    const src = fs.readFileSync(path.join(webRoot, relPath), 'utf8')
    assert.match(src, /resolveSiteAssetUrl/, `${relPath} must sanitize asset URLs`)
  }
})

test('buildPageMetadata respects customSeo entitlement and SiteFooter watermark visibility', () => {
  const tenant: Tenant = {
    id: 1,
    suiteeTenantId: '11111111-1111-4111-8111-111111111111',
    slug: 'cariri',
    name: 'Cariri Imóveis',
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const page = {
    id: 1,
    title: 'Sobre a Cariri',
    subtitle: 'Tradição e confiança',
    seo: {
      metaTitle: 'SEO Personalizado Pro',
      metaDescription: 'Meta description personalizada no Pro.',
    },
  } as unknown as Page

  const starterMeta = buildPageMetadata({
    context: {
      tenant,
      slug: 'cariri',
      host: 'cariri.imoveis.suitee.com.br',
      origin: 'https://cariri.imoveis.suitee.com.br',
      entitlement: {
        controlEnabled: true,
        siteActive: true,
        whiteLabel: false,
        customSeo: false,
        customDomain: false,
      },
    },
    page,
    pathname: '/sobre',
    fallbackTitle: 'Sobre nós',
  })
  assert.equal(starterMeta.title, 'Sobre a Cariri')
  assert.equal(starterMeta.description, 'Tradição e confiança')

  const proMeta = buildPageMetadata({
    context: {
      tenant,
      slug: 'cariri',
      host: 'cariri.imoveis.suitee.com.br',
      origin: 'https://cariri.imoveis.suitee.com.br',
      entitlement: {
        controlEnabled: true,
        siteActive: true,
        whiteLabel: true,
        customSeo: true,
        customDomain: false,
      },
    },
    page,
    pathname: '/sobre',
    fallbackTitle: 'Sobre nós',
  })
  assert.deepEqual(proMeta.title, { absolute: 'SEO Personalizado Pro' })
  assert.equal(proMeta.description, 'Meta description personalizada no Pro.')

  const footerSrc = fs.readFileSync(path.join(webRoot, 'src/components/site/SiteFooter.tsx'), 'utf8')
  assert.match(footerSrc, /showWatermark\s*\?/)
  assert.match(footerSrc, /Vitrine por Suitee/)
})
