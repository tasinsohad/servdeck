// Bundles the menu reader into functions/menu-reader/dist, ready for `sam deploy` (npm run menu-reader:build).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const dist = join(here, 'dist')
const { dependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })
await build({
  entryPoints: [join(here, 'handler.ts')],
  outfile: join(dist, 'index.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  tsconfig: join(root, 'tsconfig.json'),
  // `server-only` throws outside Next's server build; this always runs on a server.
  alias: { 'server-only': join(here, 'empty.mjs') },
  external: ['sharp'],
  define: { 'process.env.NODE_ENV': '"production"' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: 'warning',
})

// sharp has a native part: install the one for the function's machine (template.yaml: arm64 Linux), not this one's.
writeFileSync(
  join(dist, 'package.json'),
  `${JSON.stringify({ name: 'servdeck-menu-reader', private: true, type: 'module', dependencies: { sharp: dependencies.sharp } }, null, 2)}\n`,
)
execFileSync('npm', ['install', '--omit=dev', '--os=linux', '--cpu=arm64', '--libc=glibc', '--no-audit', '--no-fund', '--ignore-scripts'], {
  cwd: dist,
  stdio: 'inherit',
})
