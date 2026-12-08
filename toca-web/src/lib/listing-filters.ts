import type { Listing } from '@/payload-types'

export type ListingType = Listing['listingType']
export type PropertyType = Listing['propertyType']

export interface ListingFilters {
  page: number
  listingType?: ListingType
  propertyType?: PropertyType
  city?: string
  q?: string
  minPrice?: number
  maxPrice?: number
}

const LISTING_TYPES: readonly ListingType[] = ['sale', 'rent']
const PROPERTY_TYPES: readonly PropertyType[] = ['apartment', 'house', 'land', 'commercial']

function single(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0]
  }

  return value
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) {
    return fallback
  }

  const parsed = Number.parseInt(value, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

export function parsePrice(value: string | undefined): number | undefined {
  if (!value) {
    return undefined
  }

  const trimmed = value.trim()
  if (!trimmed || trimmed.startsWith('-')) {
    return undefined
  }

  const raw = trimmed.replace(/^R\$\s*/i, '').trim()
  if (!raw || /[^\d.,]/.test(raw)) {
    return undefined
  }

  let normalized = raw
  const hasDot = raw.includes('.')
  const hasComma = raw.includes(',')

  if (hasDot && hasComma) {
    if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
      normalized = raw.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = raw.replace(/,/g, '')
    }
  } else if (hasComma) {
    const parts = raw.split(',')
    if (parts.length === 2 && parts[1].length <= 2) {
      normalized = `${parts[0]}.${parts[1]}`
    } else if (/^\d{1,3}(?:,\d{3})+$/.test(raw)) {
      normalized = raw.replace(/,/g, '')
    } else {
      normalized = raw.replace(/,/g, '.')
    }
  } else if (hasDot) {
    if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      normalized = raw.replace(/\./g, '')
    } else if ((raw.match(/\./g) ?? []).length > 1) {
      return undefined
    }
  }

  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

export function parseListingFilters(
  searchParams: Record<string, string | string[] | undefined>,
): ListingFilters {
  const rawType = single(searchParams.listingType)
  const rawPropertyType = single(searchParams.propertyType)
  const city = single(searchParams.city)?.trim().slice(0, 120)
  const q = single(searchParams.q)?.trim().slice(0, 120)
  const minPrice = parsePrice(single(searchParams.minPrice))
  const maxPrice = parsePrice(single(searchParams.maxPrice))

  return {
    page: parsePositiveInteger(single(searchParams.page), 1),
    listingType: LISTING_TYPES.find((value) => value === rawType),
    propertyType: PROPERTY_TYPES.find((value) => value === rawPropertyType),
    city: city || undefined,
    q: q || undefined,
    minPrice,
    maxPrice:
      minPrice !== undefined && maxPrice !== undefined && maxPrice < minPrice ? minPrice : maxPrice,
  }
}
