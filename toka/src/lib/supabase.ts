import { createClient } from '@supabase/supabase-js'

import { getEnv } from './runtime-env'

const supabaseUrl = getEnv('VITE_SUPABASE_URL')
const supabaseAnonKey = getEnv('VITE_SUPABASE_ANON_KEY')

const missingEnvMessage = [
  'Supabase environment variables are missing.',
  'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in a .env file (e.g. toka/.env.local) and restart the dev server.',
].join(' ')

const isTest = Boolean(import.meta.env.MODE === 'test' || (import.meta.env as any).VITEST)

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
        },
      })
    : isTest
      ? ({
          auth: {
            onAuthStateChange: (callback: any) => {
              Promise.resolve().then(() => callback('INITIAL_SESSION', null))
              return { data: { subscription: { unsubscribe: () => {} } } }
            },
          },
        } as any)
      : (new Proxy(
          {},
          {
            get() {
              throw new Error(missingEnvMessage)
            },
          },
        ) as any)
