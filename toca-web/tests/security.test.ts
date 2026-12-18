import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest } from 'next/server'
import type { PayloadRequest, SanitizedCollectionConfig } from 'payload'
import { exactListingAddressReadAccess } from '@/access'
import { Listings } from '@/collections/Listings'
import { Media } from '@/collections/Media'
import { preventAnonymousBootstrapRace } from '@/collections/Users'
import { redactListingAddressDoc, redactPrivateListingAddress } from '@/hooks/tenant'
import { resolveSiteAssetUrl } from '@/lib/format'
import { getS3Credentials, isS3Configured } from '@/lib/env'
import { buildListingJsonLd } from '@/lib/seo'
import { proxyPublicSiteRequest, readBoundedUtf8Body } from '@/lib/site-proxy'
import type { Listing, Tenant } from '@/payload-types'
import { proxy } from '@/proxy'

const tenantFixture: Tenant = {
  id: 1,
  suiteeTenantId: '11111111-1111-4111-8111-111111111111',
  slug: 'cariri',
  name: 'Imobiliária Cariri',
  enabled: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
}

function makeListing(showExactAddress: boolean): Listing {
  return {
    id: 10,
    tenant: 1,
    propertyId: '22222222-2222-4222-8222-222222222222',
    seoSlug: 'casa-jardim-paulista',
    title: 'Casa no Jardim Paulista',
    description: 'Casa ampla com quintal.',
    listingType: 'sale',
    propertyType: 'house',
    salePrice: 950_000,
    address: {
      street: 'Rua Augusta',
      number: '1234',
      complement: 'Casa 2',
      neighborhood: 'Jardim Paulista',
      city: 'São Paulo',
      state: 'SP',
      postalCode: '01412-100',
      showExactAddress,
    },
    status: 'published',
    updatedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

test('redactListingAddressDoc hides exact address and CEP unless showExactAddress is true', () => {
  const hidden = redactListingAddressDoc(makeListing(false) as unknown as Record<string, unknown>) as unknown as Listing
  assert.equal(hidden.address?.street, null)
  assert.equal(hidden.address?.number, null)
  assert.equal(hidden.address?.complement, null)
  assert.equal(hidden.address?.postalCode, null)
  assert.equal(hidden.address?.neighborhood, 'Jardim Paulista')
  assert.equal(hidden.address?.city, 'São Paulo')
  assert.equal(hidden.address?.state, 'SP')

  const shown = redactListingAddressDoc(makeListing(true) as unknown as Record<string, unknown>) as unknown as Listing
  assert.equal(shown.address?.street, 'Rua Augusta')
  assert.equal(shown.address?.number, '1234')
  assert.equal(shown.address?.postalCode, '01412-100')
})

test('redactPrivateListingAddress preserves private address for internal service and super-admin only', () => {
  const hookArgs = {
    collection: Listings as unknown as SanitizedCollectionConfig,
    context: {},
    findMany: false,
    overrideAccess: true,
    query: {},
  }

  const anonymousDoc = redactPrivateListingAddress({
    ...hookArgs,
    doc: makeListing(false),
    req: { user: null } as unknown as PayloadRequest,
  }) as Listing
  assert.equal(anonymousDoc.address?.street, null)
  assert.equal(anonymousDoc.address?.postalCode, null)

  const internalDoc = redactPrivateListingAddress({
    ...hookArgs,
    doc: makeListing(false),
    req: {
      user: {
        _strategy: 'internal-service',
        internalService: true,
        internalSuiteeTenantId: '11111111-1111-4111-8111-111111111111',
      },
    } as unknown as PayloadRequest,
  }) as Listing
  assert.equal(internalDoc.address?.street, 'Rua Augusta')
  assert.equal(internalDoc.address?.postalCode, '01412-100')

  const superAdminDoc = redactPrivateListingAddress({
    ...hookArgs,
    doc: makeListing(false),
    req: {
      user: { collection: 'users', role: 'super-admin' },
    } as unknown as PayloadRequest,
  }) as Listing
  assert.equal(superAdminDoc.address?.street, 'Rua Augusta')
  assert.equal(superAdminDoc.address?.postalCode, '01412-100')
})

test('exactListingAddressReadAccess denies public where-queries and hidden addresses', () => {
  const reqAnon = { user: null } as unknown as PayloadRequest
  const reqInternal = {
    user: {
      _strategy: 'internal-service',
      internalService: true,
      internalSuiteeTenantId: '11111111-1111-4111-8111-111111111111',
    },
  } as unknown as PayloadRequest

  assert.equal(exactListingAddressReadAccess({ req: reqAnon, doc: undefined }), false)
  assert.equal(exactListingAddressReadAccess({ req: reqAnon, doc: makeListing(false) }), false)
  assert.equal(exactListingAddressReadAccess({ req: reqAnon, doc: makeListing(true) }), true)
  assert.equal(exactListingAddressReadAccess({ req: reqInternal, doc: undefined }), true)
  assert.equal(exactListingAddressReadAccess({ req: reqInternal, doc: makeListing(false) }), true)
})

test('buildListingJsonLd omits postalCode and streetAddress when showExactAddress is disabled', () => {
  const context = {
    host: 'cariri.imoveis.suitee.com.br',
    slug: 'cariri',
    origin: 'https://cariri.imoveis.suitee.com.br',
    tenant: tenantFixture,
  }

  const privateLd = buildListingJsonLd(context, makeListing(false))
  const privateAddress = privateLd.address as Record<string, unknown>
  assert.equal(privateAddress.streetAddress, undefined)
  assert.equal(privateAddress.postalCode, undefined)
  assert.equal(privateAddress.addressLocality, 'São Paulo')
  assert.equal(privateAddress.addressRegion, 'SP')

  const publicLd = buildListingJsonLd(context, makeListing(true))
  const publicAddress = publicLd.address as Record<string, unknown>
  assert.equal(publicAddress.streetAddress, 'Rua Augusta, 1234')
  assert.equal(publicAddress.postalCode, '01412-100')
})

test('resolveSiteAssetUrl blocks javascript, SVG data URIs, and protocol-relative URLs', () => {
  const origin = 'https://cariri.imoveis.suitee.com.br'
  assert.equal(resolveSiteAssetUrl('https://cdn.example/photo.jpg', origin), 'https://cdn.example/photo.jpg')
  assert.equal(resolveSiteAssetUrl('/logo.png', origin), 'https://cariri.imoveis.suitee.com.br/logo.png')
  assert.equal(resolveSiteAssetUrl('data:image/png;base64,AAAA', origin), 'data:image/png;base64,AAAA')

  assert.equal(resolveSiteAssetUrl('javascript:alert(1)', origin), null)
  assert.equal(resolveSiteAssetUrl('data:text/html,<script>alert(1)</script>', origin), null)
  assert.equal(resolveSiteAssetUrl('data:image/svg+xml;base64,PHN2Zz4=', origin), null)
  assert.equal(resolveSiteAssetUrl('//evil.example/a.png', origin), null)
})

test('Media collection forbids SVG wildcard uploads', () => {
  const upload = Media.upload
  assert.ok(upload && typeof upload === 'object')
  const mimeTypes = upload.mimeTypes
  assert.ok(Array.isArray(mimeTypes))
  assert.equal(mimeTypes.includes('image/*'), false)
  assert.equal(mimeTypes.includes('image/svg+xml'), false)
  assert.ok(mimeTypes.includes('image/png'))
  assert.ok(mimeTypes.includes('image/webp'))
})

test('readBoundedUtf8Body rejects oversized Content-Length and streams without full buffering', async () => {
  const declaredTooLarge = new Request('http://localhost/api/site-proxy/leads', {
    method: 'POST',
    headers: { 'Content-Length': '999999' },
    body: JSON.stringify({ name: 'Ana' }),
  })
  assert.deepEqual(await readBoundedUtf8Body(declaredTooLarge, 1024), { tooLarge: true })

  let pulledChunks = 0
  const largeStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulledChunks += 1
      controller.enqueue(new Uint8Array(600).fill(65))
      if (pulledChunks >= 10) {
        controller.close()
      }
    },
  })
  const streamedTooLarge = new Request('http://localhost/api/site-proxy/leads', {
    method: 'POST',
    duplex: 'half',
    body: largeStream,
  } as RequestInit)
  assert.deepEqual(await readBoundedUtf8Body(streamedTooLarge, 1024), { tooLarge: true })
  assert.ok(pulledChunks < 10, `expected early stream abort, pulled ${pulledChunks} chunks`)
})

test('proxyPublicSiteRequest drops spoofed X-Forwarded-For and rejects non-JSON upstream responses', async () => {
  const prevSuffix = process.env.PUBLIC_SITE_HOST_SUFFIX
  const prevSitesUrl = process.env.SITES_INTERNAL_API_URL
  const originalFetch = globalThis.fetch

  process.env.PUBLIC_SITE_HOST_SUFFIX = 'imoveis.localhost'
  process.env.SITES_INTERNAL_API_URL = 'http://sites.internal:8094'

  let capturedHeaders: Headers | undefined
  globalThis.fetch = (async (_input, init) => {
    capturedHeaders = new Headers(init?.headers)
    return new Response('<html>502 Bad Gateway</html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    })
  }) as typeof fetch

  try {
    const req = new Request('http://cariri.imoveis.localhost/api/site-proxy/leads', {
      method: 'POST',
      headers: {
        Host: 'cariri.imoveis.localhost',
        'Content-Type': 'application/json',
        Origin: 'http://cariri.imoveis.localhost',
        'X-Forwarded-For': '1.2.3.4, 5.6.7.8',
      },
      body: JSON.stringify({ name: 'Ana', phone: '11999990000' }),
    })

    const res = await proxyPublicSiteRequest(req, 'leads')
    assert.equal(res.status, 502)
    assert.equal(capturedHeaders?.get('x-forwarded-for'), null)
    assert.equal(capturedHeaders?.get('x-site-host'), 'cariri.imoveis.localhost')
    assert.equal(capturedHeaders?.get('origin'), 'http://cariri.imoveis.localhost')
    assert.deepEqual(await res.json(), { error: 'upstream_invalid_response' })

    const nonJsonReq = new Request('http://cariri.imoveis.localhost/api/site-proxy/leads', {
      method: 'POST',
      headers: {
        Host: 'cariri.imoveis.localhost',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'name=Ana',
    })
    assert.equal((await proxyPublicSiteRequest(nonJsonReq, 'leads')).status, 415)

    const crossOriginReq = new Request('http://cariri.imoveis.localhost/api/site-proxy/leads', {
      method: 'POST',
      headers: {
        Host: 'cariri.imoveis.localhost',
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ name: 'Ana' }),
    })
    assert.equal((await proxyPublicSiteRequest(crossOriginReq, 'leads')).status, 403)

    const trustedIpReq = new Request('http://cariri.imoveis.localhost/api/site-proxy/leads', {
      method: 'POST',
      headers: {
        Host: 'cariri.imoveis.localhost',
        'Content-Type': 'application/json',
        'X-Real-IP': '198.51.100.42',
      },
      body: JSON.stringify({ name: 'Ana' }),
    })
    await proxyPublicSiteRequest(trustedIpReq, 'leads')
    assert.equal(capturedHeaders?.get('x-forwarded-for'), '198.51.100.42')
    assert.equal(capturedHeaders?.get('x-real-ip'), '198.51.100.42')
  } finally {
    globalThis.fetch = originalFetch
    process.env.PUBLIC_SITE_HOST_SUFFIX = prevSuffix
    process.env.SITES_INTERNAL_API_URL = prevSitesUrl
  }
})

test('proxy rewrites public tenant hosts, custom domains, and hides internal site paths', () => {
  const prevSuffix = process.env.PUBLIC_SITE_HOST_SUFFIX
  process.env.PUBLIC_SITE_HOST_SUFFIX = 'imoveis.localhost'

  try {
    const internalReq = new NextRequest('https://cariri.imoveis.localhost/site/cariri/imoveis', {
      headers: { host: 'cariri.imoveis.localhost' },
    })
    assert.equal(proxy(internalReq).status, 404)

    const tenantReq = new NextRequest('https://cariri.imoveis.localhost/imoveis', {
      headers: { host: 'cariri.imoveis.localhost' },
    })
    const res = proxy(tenantReq)
    assert.equal(res.headers.get('x-middleware-rewrite'), 'https://cariri.imoveis.localhost/site/cariri/imoveis')

    const customDomainReq = new NextRequest('https://imobiliariax.com.br/imoveis', {
      headers: { host: 'imobiliariax.com.br' },
    })
    const customRes = proxy(customDomainReq)
    assert.equal(customRes.headers.get('x-middleware-rewrite'), 'https://imobiliariax.com.br/site/imobiliariax.com.br/imoveis')

    const localhostReq = new NextRequest('http://localhost:3000/imoveis', {
      headers: { host: 'localhost:3000' },
    })
    assert.equal(proxy(localhostReq).headers.get('x-middleware-rewrite'), null)
  } finally {
    process.env.PUBLIC_SITE_HOST_SUFFIX = prevSuffix
  }
})

test('isS3Configured accepts AWS ECS IAM Task Role without static keys when STORAGE_PROVIDER=s3', () => {
  const prev = {
    STORAGE_PROVIDER: process.env.STORAGE_PROVIDER,
    S3_BUCKET: process.env.S3_BUCKET,
    S3_REGION: process.env.S3_REGION,
    S3_ENDPOINT: process.env.S3_ENDPOINT,
    S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  }

  try {
    process.env.STORAGE_PROVIDER = 's3'
    process.env.S3_BUCKET = 'example-properties-bucket'
    process.env.S3_REGION = 'us-east-1'
    delete process.env.S3_ENDPOINT
    delete process.env.S3_ACCESS_KEY_ID
    delete process.env.S3_SECRET_ACCESS_KEY

    assert.equal(isS3Configured(), true)
    assert.equal(getS3Credentials(), undefined)

    process.env.S3_ENDPOINT = 'http://minio:4566'
    assert.equal(isS3Configured(), false)

    process.env.S3_ACCESS_KEY_ID = 'minioadmin'
    process.env.S3_SECRET_ACCESS_KEY = 'minioadmin'
    assert.equal(isS3Configured(), true)
    assert.deepEqual(getS3Credentials(), {
      accessKeyId: 'minioadmin',
      secretAccessKey: 'minioadmin',
    })
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('preventAnonymousBootstrapRace preserves drizzle/session receiver binding on execute', async () => {
  class FakeRunner {
    dialect = 'postgres'
    queries: string[] = []
    async execute(query: string) {
      if (!this || !this.dialect) {
        throw new TypeError("Cannot read properties of undefined (reading 'dialect')")
      }
      this.queries.push(query)
      return []
    }
  }

  const drizzle = new FakeRunner()
  const txSessionDb = new FakeRunner()

  await preventAnonymousBootstrapRace({
    collection: {} as SanitizedCollectionConfig,
    context: {},
    data: { email: 'admin@suitee.com.br' },
    operation: 'create',
    originalDoc: {},
    req: {
      user: null,
      transactionID: 'tx-1',
      payload: {
        count: async () => ({ totalDocs: 0 }),
        db: {
          drizzle,
          sessions: { 'tx-1': { db: txSessionDb } },
        },
      },
    } as unknown as PayloadRequest,
  })
  assert.deepEqual(txSessionDb.queries, ['SELECT pg_advisory_xact_lock(7842101)'])
  assert.deepEqual(drizzle.queries, [])

  await preventAnonymousBootstrapRace({
    collection: {} as SanitizedCollectionConfig,
    context: {},
    data: { email: 'admin@suitee.com.br' },
    operation: 'create',
    originalDoc: {},
    req: {
      user: null,
      payload: {
        count: async () => ({ totalDocs: 0 }),
        db: { drizzle },
      },
    } as unknown as PayloadRequest,
  })
  assert.deepEqual(drizzle.queries, ['SELECT pg_advisory_xact_lock(7842101)'])
})
