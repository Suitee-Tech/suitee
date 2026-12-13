import { isIP } from 'node:net'
import { getSitesInternalApiUrl } from './env'
import {
  getSiteSlugFromHost,
  hostnameFromHost,
  isValidPublicCustomDomain,
  normalizeHostHeader,
  normalizeSiteHostSuffix,
} from './site-host'

type ProxyResource = 'views' | 'leads'

const MAX_BODY_BYTES = 32 * 1024
const ALLOWED_RESOURCES: ReadonlySet<ProxyResource> = new Set(['views', 'leads'])

function extractSingleValidIp(rawHeader: string | null): string | null {
  if (!rawHeader) {
    return null
  }
  const candidate = rawHeader.trim()
  if (!candidate || candidate.includes(',')) {
    return null
  }
  return isIP(candidate) ? candidate : null
}

function isSameOriginPost(request: Request, host: string): { ok: true; origin: string | null } | { ok: false } {
  const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase()
  if (secFetchSite === 'cross-site') {
    return { ok: false }
  }

  const rawOrigin = request.headers.get('origin')?.trim()
  if (!rawOrigin) {
    return { ok: true, origin: null }
  }

  try {
    const parsedOrigin = new URL(rawOrigin)
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
      return { ok: false }
    }
    if (parsedOrigin.host.toLowerCase() !== host.toLowerCase()) {
      return { ok: false }
    }
    return { ok: true, origin: parsedOrigin.origin }
  } catch {
    return { ok: false }
  }
}

export async function readBoundedUtf8Body(
  request: Request,
  maxBytes: number,
): Promise<{ body: string; tooLarge: false } | { tooLarge: true }> {
  const declaredLength = request.headers.get('content-length')?.trim()
  if (declaredLength) {
    const parsedLength = Number(declaredLength)
    if (!/^\d+$/.test(declaredLength) || !Number.isSafeInteger(parsedLength) || parsedLength > maxBytes) {
      return { tooLarge: true }
    }
  }

  if (!request.body) {
    const raw = await request.text()
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      return { tooLarge: true }
    }
    return { body: raw, tooLarge: false }
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (!value) {
      continue
    }

    totalBytes += value.byteLength
    if (totalBytes > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return { tooLarge: true }
    }

    chunks.push(value)
  }

  return {
    body: Buffer.concat(chunks, totalBytes).toString('utf8'),
    tooLarge: false,
  }
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

/**
 * Same-origin fallback used only when NEXT_PUBLIC_SITES_API_URL is not
 * configured. It forwards exactly the two public Go endpoints and derives the
 * site host from the actual request Host, never from the JSON body.
 */
export async function proxyPublicSiteRequest(
  request: Request,
  resource: ProxyResource,
): Promise<Response> {
  if (!ALLOWED_RESOURCES.has(resource)) {
    return jsonResponse(404, { error: 'not_found' })
  }

  if (request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
    })
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  if (!contentType.includes('application/json')) {
    return jsonResponse(415, { error: 'unsupported_media_type' })
  }

  const host = normalizeHostHeader(request.headers.get('host'))
  if (!host) {
    return jsonResponse(404, { error: 'not_found' })
  }

  const originCheck = isSameOriginPost(request, host)
  if (!originCheck.ok) {
    return jsonResponse(403, { error: 'invalid_origin' })
  }

  try {
    const suffix = normalizeSiteHostSuffix(
      process.env.PUBLIC_SITE_HOST_SUFFIX || process.env.NEXT_PUBLIC_SITE_HOST_SUFFIX || '',
    )
    const slug = getSiteSlugFromHost(host, suffix)
    if (!slug && !isValidPublicCustomDomain(hostnameFromHost(host), suffix)) {
      return jsonResponse(404, { error: 'not_found' })
    }
  } catch {
    return jsonResponse(404, { error: 'not_found' })
  }

  const bodyResult = await readBoundedUtf8Body(request, MAX_BODY_BYTES)
  if (bodyResult.tooLarge) {
    return jsonResponse(413, { error: 'payload_too_large' })
  }
  const rawBody = bodyResult.body

  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return jsonResponse(400, { error: 'invalid_json' })
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return jsonResponse(400, { error: 'invalid_body' })
  }

  const target = `${getSitesInternalApiUrl()}/api/v1/sites/public/${resource}`
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Site-Host': hostnameFromHost(host),
  })
  if (originCheck.origin) {
    headers.set('Origin', originCheck.origin)
  }
  const realIp = extractSingleValidIp(request.headers.get('x-real-ip'))
  if (realIp) {
    headers.set('X-Real-IP', realIp)
    headers.set('X-Forwarded-For', realIp)
  }

  try {
    const upstream = await fetch(target, {
      method: 'POST',
      headers,
      body: JSON.stringify(parsed),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })

    if (upstream.status === 204) {
      return new Response(null, {
        status: 204,
        headers: {
          'Cache-Control': 'no-store',
        },
      })
    }

    const upstreamBody = await upstream.text()
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase()
    if (!contentType.includes('application/json')) {
      return jsonResponse(upstream.status >= 400 ? upstream.status : 502, {
        error: 'upstream_invalid_response',
      })
    }

    return new Response(upstreamBody, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return jsonResponse(502, { error: 'upstream_unavailable' })
  }
}
