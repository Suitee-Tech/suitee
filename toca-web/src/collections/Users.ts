import { APIError, type Access, type CollectionBeforeChangeHook, type CollectionConfig, type PayloadRequest } from 'payload'
import { isSuperAdminUser } from '@/access'
import { internalServiceStrategy } from '@/access/internal-auth'

let bootstrapQueue: Promise<unknown> = Promise.resolve()

async function runSerializedBootstrap<T>(fn: () => Promise<T>): Promise<T> {
  const next = bootstrapQueue.then(fn, fn)
  bootstrapQueue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

async function hasAnyUser(req: PayloadRequest): Promise<boolean> {
  const existing = await req.payload.count({
    collection: 'users',
    overrideAccess: true,
  })
  return existing.totalDocs > 0
}

/**
 * Users are Suitee internal staff only, never agencies. The agency panel lives
 * in Toka. There is intentionally no public signup path once the first
 * super-admin bootstraps the installation.
 */
const bootstrapOrSuperAdminCreate: Access = async ({ req }) => {
  if (isSuperAdminUser(req.user)) {
    return true
  }

  if (req.user) {
    return false
  }

  return !(await hasAnyUser(req))
}

export const preventAnonymousBootstrapRace: CollectionBeforeChangeHook = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== 'create' || isSuperAdminUser(req.user)) {
    return data
  }
  if (req.user) {
    throw new APIError('Forbidden', 403)
  }

  return runSerializedBootstrap(async () => {
    const db = req.payload.db as
      | {
          drizzle?: { execute?: (query: string) => Promise<unknown> }
          sessions?: Record<string, { db?: { execute?: (query: string) => Promise<unknown> } }>
        }
      | undefined
    const txKey = req.transactionID ? String(req.transactionID) : ''
    const runner = (txKey ? db?.sessions?.[txKey]?.db : undefined) ?? db?.drizzle
    if (typeof runner?.execute === 'function') {
      await runner.execute('SELECT pg_advisory_xact_lock(7842101)')
    }
    if (await hasAnyUser(req)) {
      throw new APIError('Initial super-admin bootstrap has already completed.', 403)
    }
    return data
  })
}

export const Users: CollectionConfig = {
  slug: 'users',
  labels: {
    singular: 'Usuário interno',
    plural: 'Usuários internos',
  },
  admin: {
    useAsTitle: 'email',
    group: 'Acesso',
    defaultColumns: ['email', 'role', 'updatedAt'],
    description: 'Equipe Suitee/Toka. O acesso é restrito a super-admins.',
  },
  auth: {
    tokenExpiration: 7200,
    useAPIKey: false,
    strategies: [internalServiceStrategy],
    cookies: {
      sameSite: 'Lax',
    },
  },
  hooks: {
    beforeChange: [preventAnonymousBootstrapRace],
  },
  access: {
    admin: ({ req }) => (req.user ? isSuperAdminUser(req.user) : true),
    create: bootstrapOrSuperAdminCreate,
    read: ({ req }) => isSuperAdminUser(req.user),
    update: ({ req }) => isSuperAdminUser(req.user),
    delete: ({ req }) => isSuperAdminUser(req.user),
  },
  fields: [
    {
      name: 'role',
      label: 'Papel',
      type: 'select',
      required: true,
      defaultValue: 'super-admin',
      saveToJWT: true,
      access: {
        create: ({ req }) => isSuperAdminUser(req.user) || !req.user,
        update: ({ req }) => isSuperAdminUser(req.user),
      },
      options: [{ label: 'Super-admin', value: 'super-admin' }],
      admin: {
        description: 'Somente super-admins acessam Payload Admin e os sites.',
      },
    },
  ],
  timestamps: true,
}
