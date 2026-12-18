
/** Server-only environment helpers. Never import this from a client component. */

export function getRequiredServerEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`${name} is required`)
  }

  return value
}

export function getPayloadPublicServerUrl(): string {
  return (process.env.PAYLOAD_PUBLIC_SERVER_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '')
}

export function getSitesInternalApiUrl(): string {
  return (process.env.SITES_INTERNAL_API_URL?.trim() || 'http://localhost:8094').replace(/\/+$/, '')
}

export function getDatabaseUri(): string {
  return getRequiredServerEnv('DATABASE_URI')
}

export function getPayloadSecret(): string {
  const secret = getRequiredServerEnv('PAYLOAD_SECRET')
  if (secret.length < 32) {
    throw new Error('PAYLOAD_SECRET must be at least 32 characters long')
  }

  return secret
}

export function getInternalApiKey(): string | null {
  const value = process.env.INTERNAL_API_KEY?.trim()
  return value ? value : null
}

export function getS3Credentials():
  | { accessKeyId: string; secretAccessKey: string }
  | undefined {
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim()
  if (accessKeyId && secretAccessKey) {
    return { accessKeyId, secretAccessKey }
  }
  return undefined
}

export function isS3Configured(): boolean {
  const bucket = process.env.S3_BUCKET?.trim()
  const region = process.env.S3_REGION?.trim()
  if (!bucket || !region) {
    return false
  }
  if (getS3Credentials()) {
    return true
  }
  const provider = process.env.STORAGE_PROVIDER?.trim().toLowerCase()
  const endpoint = process.env.S3_ENDPOINT?.trim()
  // No ECS da AWS, STORAGE_PROVIDER=s3 sem S3_ENDPOINT usa o IAM Task Role
  // via cadeia padrão de credenciais do AWS SDK v3.
  return provider === 's3' && !endpoint
}

export function getMediaDirectory(): string {
  return process.env.MEDIA_DIR?.trim() || 'media'
}
