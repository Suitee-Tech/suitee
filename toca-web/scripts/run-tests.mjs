import fs from 'node:fs'
import module from 'node:module'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = path.join(rootDir, 'src')

if (process.env.TOCA_WEB_TEST_CHILD === '1') {
  function resolveTsFile(basePath) {
    const candidates = [
      basePath,
      `${basePath}.ts`,
      `${basePath}.tsx`,
      path.join(basePath, 'index.ts'),
      path.join(basePath, 'index.tsx'),
    ]
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return pathToFileURL(candidate).href
      }
    }
    return null
  }

  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'next/server') {
        return nextResolve('next/server.js', context)
      }

      if (specifier.startsWith('@/')) {
        const resolved = resolveTsFile(path.join(srcDir, specifier.slice(2)))
        if (resolved) {
          return { url: resolved, shortCircuit: true }
        }
      }

      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        const parentPath = context.parentURL?.startsWith('file:')
          ? path.dirname(fileURLToPath(context.parentURL))
          : rootDir
        const resolved = resolveTsFile(path.resolve(parentPath, specifier))
        if (resolved) {
          return { url: resolved, shortCircuit: true }
        }
      }

      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.startsWith('file:') && (url.endsWith('.ts') || url.endsWith('.tsx'))) {
        const filename = fileURLToPath(url)
        if (!filename.includes(`${path.sep}node_modules${path.sep}`)) {
          const source = fs.readFileSync(filename, 'utf8')
          const mode = url.endsWith('.tsx') ? 'transform' : 'strip'
          const code = module.stripTypeScriptTypes(source, { mode, sourceUrl: url })
          return { format: 'module', source: code, shortCircuit: true }
        }
      }
      return nextLoad(url, context)
    },
  })
} else {
  const testFiles = fs
    .readdirSync(path.join(rootDir, 'tests'))
    .filter((file) => file.endsWith('.test.ts'))
    .map((file) => path.join(rootDir, 'tests', file))

  const result = spawnSync(
    process.execPath,
    ['--import', fileURLToPath(import.meta.url), '--test', ...testFiles],
    {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        TOCA_WEB_TEST_CHILD: '1',
      },
    },
  )

  process.exit(result.status ?? 1)
}
