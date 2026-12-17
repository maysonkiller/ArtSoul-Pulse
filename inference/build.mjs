import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'

const upstream = 'node_modules/@wllama/wllama/'
const notices = [
  'wllama 2.3.7 • https://github.com/ngxson/wllama',
  await readFile(upstream + 'LICENCE', 'utf8'),
  'llama.cpp b7179-4abef75 • https://github.com/ggml-org/llama.cpp',
  await readFile('LICENSE-llama.cpp.txt', 'utf8')
]
await build({
  entryPoints: ['local.js'],
  outfile: 'dist/gguf.js',
  format: 'esm',
  platform: 'browser',
  bundle: true,
  minify: true,
  target: ['chrome105', 'safari16.4'],
  banner: { js: '/*!\n' + notices.join('\n\n') + '\n*/' },
  loader: { '.wasm': 'binary' }
})
