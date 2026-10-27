import type { Metadata } from 'next'
import type { Listing, Page, Tenant } from '@/payload-types'
import {
  activeListingPrice,
  listingLocation,
  pageOgImageUrl,
  primaryListingImage,
  resolveSiteAssetUrl,
  tenantCoverUrl,
  tenantDisplayName,
  tenantLogoUrl,
  tenantTagline,
  truncateMeta,
} from './format'
import { listingPath } from './site-host'
import type { SiteContext } from './site'

function fullPageTitle(context: SiteContext, rawTitle: string): string {
  const name = tenantDisplayName(context.tenant)
  return rawTitle === name ? rawTitle : `${rawTitle} | ${name}`
}

function defaultDescription(tenant: Tenant): string {
  return `${tenantTagline(tenant)}. Imóveis selecionados e atendimento próximo com ${tenantDisplayName(tenant)}.`
}

export function buildTenantMetadata(context: SiteContext): Metadata {
  const { tenant, origin } = context
  const logo = tenantLogoUrl(tenant, origin)
  const cover = tenantCoverUrl(tenant, origin)
  const description = defaultDescription(tenant)
  const name = tenantDisplayName(tenant)

  return {
    metadataBase: new URL(origin),
    applicationName: name,
    title: {
      default: `${name} | Imóveis`,
      template: `%s | ${name}`,
    },
    description,
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: name,
      title: `${name} | Imóveis`,
      description,
      url: origin,
      ...(cover || logo ? { images: [{ url: cover || logo, alt: name }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
    },
    icons: logo
      ? [
          { rel: 'icon', url: logo },
          { rel: 'apple-touch-icon', url: logo },
        ]
      : [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
    other: {
      'og:site_name': name,
    },
  }
}

interface PageMetadataArgs {
  context: SiteContext
  page: Page | null
  pathname: string
  fallbackTitle: string
  fallbackDescription?: string
}

export function buildPageMetadata({
  context,
  page,
  pathname,
  fallbackTitle,
  fallbackDescription,
}: PageMetadataArgs): Metadata {
  const title = page?.seo?.metaTitle?.trim() || page?.title?.trim() || fallbackTitle
  const description = truncateMeta(
    page?.seo?.metaDescription?.trim() ||
      page?.subtitle?.trim() ||
      fallbackDescription ||
      defaultDescription(context.tenant),
    170,
  )
  const canonical = `${context.origin}${pathname}`
  const image =
    pageOgImageUrl(page, context.tenant, context.origin) ??
    tenantLogoUrl(context.tenant, context.origin)
  const noindex = page?.seo?.noindex === true
  const openGraphTitle = fullPageTitle(context, title)

  return {
    title,
    description,
    alternates: {
      canonical,
    },
    robots: noindex
      ? { index: false, follow: false, googleBot: { index: false, follow: false } }
      : { index: true, follow: true },
    openGraph: {
      type: 'website',
      locale: 'pt_BR',
      siteName: tenantDisplayName(context.tenant),
      title: openGraphTitle,
      description,
      url: canonical,
      ...(image ? { images: [{ url: image, alt: tenantDisplayName(context.tenant) }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: openGraphTitle,
      description,
      ...(image ? { images: [image] } : {}),
    },
    other: {
      'og:site_name': tenantDisplayName(context.tenant),
    },
  }
}

export function buildListingMetadata(context: SiteContext, listing: Listing): Metadata {
  const title = `${listing.title} | ${tenantDisplayName(context.tenant)}`
  const description = truncateMeta(listing.description, 170)
  const pathname = listingPath(listing.seoSlug)
  const canonical = `${context.origin}${pathname}`
  const rawImage = primaryListingImage(listing)
  const image =
    resolveSiteAssetUrl(rawImage, context.origin) ??
    tenantLogoUrl(context.tenant, context.origin)
  const location = listingLocation(listing)

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    },
    openGraph: {
      type: 'article',
      locale: 'pt_BR',
      siteName: tenantDisplayName(context.tenant),
      title,
      description: location ? `${description} — ${location}` : description,
      url: canonical,
      ...(image ? { images: [{ url: image, alt: listing.title }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
    other: {
      'og:site_name': tenantDisplayName(context.tenant),
    },
  }
}

export function buildListingJsonLd(
  context: SiteContext,
  listing: Listing,
): Record<string, unknown> {
  const { tenant, origin } = context
  const price = activeListingPrice(listing)
  const pathname = listingPath(listing.seoSlug)
  const canonical = `${origin}${pathname}`
  const images = (listing.images ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((image) => resolveSiteAssetUrl(image.url, origin))
    .filter((url): url is string => Boolean(url))

  const seller: Record<string, unknown> = {
    '@type': 'RealEstateAgent',
    name: tenantDisplayName(tenant),
    url: origin,
  }
  if (tenant.contact?.phone) {
    seller.telephone = tenant.contact.phone
  }
  if (tenant.contact?.email) {
    seller.email = tenant.contact.email
  }
  const logo = tenantLogoUrl(tenant, origin)
  if (logo) {
    seller.logo = logo
  }

  const address = listing.address
  const addressLocality = address?.city || undefined
  const addressRegion = address?.state || undefined

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: listing.title,
    description: truncateMeta(listing.description, 5000),
    url: canonical,
    mainEntityOfPage: canonical,
    identifier: listing.propertyId,
    seller,
    ...(images.length > 0 ? { image: images } : {}),
    ...(listing.publishedAt ? { datePosted: listing.publishedAt } : {}),
    ...(address
      ? {
          address: {
            '@type': 'PostalAddress',
            addressCountry: 'BR',
            ...(listingLocation(listing) ? { name: listingLocation(listing) } : {}),
            ...(address.showExactAddress && address.street
              ? { streetAddress: [address.street, address.number].filter(Boolean).join(', ') }
              : {}),
            ...(address.neighborhood ? { addressNeighborhood: address.neighborhood } : {}),
            ...(addressLocality ? { addressLocality } : {}),
            ...(addressRegion ? { addressRegion } : {}),
            ...(address.postalCode ? { postalCode: address.postalCode } : {}),
          },
        }
      : {}),
    ...(listing.features?.bedrooms ? { numberOfRooms: listing.features.bedrooms } : {}),
    ...(listing.features?.bathrooms
      ? { numberOfBathroomsTotal: listing.features.bathrooms }
      : {}),
    ...(listing.features?.areaBuilt || listing.features?.areaTotal
      ? {
          floorSize: {
            '@type': 'QuantitativeValue',
            value: listing.features.areaBuilt || listing.features.areaTotal,
            unitCode: 'MTK',
          },
        }
      : {}),
  }

  if (price !== null) {
    jsonLd.offers = {
      '@type': 'Offer',
      price,
      priceCurrency: 'BRL',
      availability: 'https://schema.org/InStock',
      url: canonical,
      seller,
      ...(listing.listingType === 'rent'
        ? {
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              price,
              priceCurrency: 'BRL',
              unitCode: 'MON',
            },
          }
        : {}),
    }
  }

  return jsonLd
}

export function serializeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}
