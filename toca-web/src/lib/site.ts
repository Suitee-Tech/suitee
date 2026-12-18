import { unstable_cache } from 'next/cache'
import { cache } from 'react'
import { headers } from 'next/headers'
import type { Tenant } from '@/payload-types'
import { getInternalApiKey, getSitesInternalApiUrl } from './env'
import {
  getCustomDomainHost,
  getSiteOriginFromHost,
  getSiteSlugFromHost,
  hostnameFromHost,
  normalizeHostHeader,
} from './site-host'
import { SITE_CACHE_SECONDS, siteCacheTag } from './cache'
import { getPayloadClient } from './payload'

export interface SiteEntitlement {
  controlEnabled: boolean
  siteActive: boolean
  whiteLabel: boolean
  customSeo: boolean
  customDomain: boolean
}

const DEFAULT_FALLBACK_ENTITLEMENT: SiteEntitlement = {
  controlEnabled: false,
  siteActive: true,
  whiteLabel: false,
  customSeo: false,
  customDomain: false,
}

export interface SiteContext {
  tenant: Tenant
  slug: string
  host: string
  origin: string
  entitlement?: SiteEntitlement
}

async function queryTenantBySlug(slug: string): Promise<Tenant | null> {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'tenants',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    where: {
      and: [{ slug: { equals: slug } }, { enabled: { equals: true } }],
    },
  })

  return result.docs[0] ?? null
}

async function queryTenantByCustomDomain(domain: string): Promise<Tenant | null> {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'tenants',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    where: {
      and: [
        { enabled: { equals: true } },
        {
          or: [
            { domain: { equals: domain } },
            { 'domains.domain': { equals: domain } },
          ],
        },
      ],
    },
  })

  return result.docs[0] ?? null
}

/**
 * Tenant lookup is cached across requests and always constrained by
 * slug AND enabled=true. Unknown/disabled tenants resolve to null and the
 * segment layout calls notFound(). The wrapper is constructed with a
 * slug-specific tag; unstable_cache keys include the supplied keyParts, so
 * entries remain tenant-isolated.
 */
export async function getTenantBySlug(slug: string): Promise<Tenant | null> {
  return unstable_cache(
    async () => queryTenantBySlug(slug),
    ['site-tenant-v1', slug],
    {
      revalidate: SITE_CACHE_SECONDS,
      tags: [siteCacheTag(slug)],
    },
  )()
}

export async function getTenantByCustomDomain(domain: string): Promise<Tenant | null> {
  return unstable_cache(
    async () => queryTenantByCustomDomain(domain),
    ['site-tenant-domain-v1', domain],
    {
      revalidate: SITE_CACHE_SECONDS,
      tags: [`site-domain:${domain}`],
    },
  )()
}

async function fetchSiteEntitlement(suiteeTenantId: string): Promise<SiteEntitlement> {
  const internalKey = getInternalApiKey()
  if (!internalKey || !suiteeTenantId) {
    return DEFAULT_FALLBACK_ENTITLEMENT
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const url = `${getSitesInternalApiUrl()}/api/v1/sites/internal/public-entitlement?tenant_id=${encodeURIComponent(suiteeTenantId)}`
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'X-Internal-Key': internalKey,
        'X-Tenant-Id': suiteeTenantId,
      },
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) {
      return DEFAULT_FALLBACK_ENTITLEMENT
    }
    const payload = (await response.json()) as {
      success?: boolean
      data?: {
        control_enabled?: boolean
        site_active?: boolean
        white_label?: boolean
        custom_seo?: boolean
        custom_domain?: boolean
      }
    }
    const data = payload?.data
    if (!payload?.success || !data) {
      return DEFAULT_FALLBACK_ENTITLEMENT
    }
    return {
      controlEnabled: Boolean(data.control_enabled),
      siteActive: data.site_active !== false,
      whiteLabel: Boolean(data.white_label),
      customSeo: Boolean(data.custom_seo),
      customDomain: Boolean(data.custom_domain),
    }
  } catch {
    return DEFAULT_FALLBACK_ENTITLEMENT
  } finally {
    clearTimeout(timeout)
  }
}

export async function getSiteEntitlement(suiteeTenantId: string, slug: string): Promise<SiteEntitlement> {
  return unstable_cache(
    async () => fetchSiteEntitlement(suiteeTenantId),
    ['site-entitlement-v1', suiteeTenantId],
    {
      revalidate: 60,
      tags: [siteCacheTag(slug)],
    },
  )()
}

/**
 * Request-scoped dedupe for the current Host. This function must remain
 * dynamic: the storefront never resolves a tenant from query params or cookies.
 */
export const getSiteContext = cache(async (): Promise<SiteContext | null> => {
  const requestHeaders = await headers()
  const rawHost = requestHeaders.get('host')
  const host = normalizeHostHeader(rawHost)
  if (!host) {
    return null
  }

  let slug: string | null = null
  let customDomain: string | null = null
  try {
    slug = getSiteSlugFromHost(host)
    if (!slug) {
      customDomain = getCustomDomainHost(host)
    }
  } catch {
    return null
  }

  if (!slug && !customDomain) {
    return null
  }

  const tenant = slug
    ? await getTenantBySlug(slug)
    : customDomain
      ? await getTenantByCustomDomain(customDomain)
      : null
  if (!tenant || tenant.enabled !== true || !tenant.slug) {
    return null
  }

  const entitlement = tenant.suiteeTenantId
    ? await getSiteEntitlement(tenant.suiteeTenantId, tenant.slug)
    : DEFAULT_FALLBACK_ENTITLEMENT
  if (entitlement.controlEnabled && !entitlement.siteActive) {
    return null
  }
  if (!slug && customDomain && entitlement.controlEnabled && !entitlement.customDomain) {
    return null
  }

  const origin = getSiteOriginFromHost(host)
  if (!origin) {
    return null
  }

  return { tenant, slug: tenant.slug, host, origin, entitlement }
})

export function tenantParamMatches(context: SiteContext, tenantParam: string): boolean {
  const normalizedParam = decodeURIComponent(tenantParam).toLowerCase()
  return context.slug === tenantParam || hostnameFromHost(context.host) === normalizedParam
}
