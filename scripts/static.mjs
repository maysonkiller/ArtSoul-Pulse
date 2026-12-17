// Usage: node scripts/static.mjs <directory>. No build dependencies or server required.
import {createHash} from 'node:crypto'
import {lstat, mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const www = new URL('../www/', import.meta.url)
const pwa = new URL('./static/', import.meta.url)
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const marker = '// ArtSoul Pulse static export\n'
const routes = {device:'Возможности телефона', companion:'Поговорить', alarm:'Будильник', voice:'Голосовые команды'}
const sizes = [152, 167, 180]
const appleIcon = size => `apple-touch-icon-${size}.png`

// A local model, backup or config next to the app must never silently become public.
export const publicFiles = [
  'alarm.css', 'alarm.js', 'app.js', 'app.webmanifest', 'companion.css', 'companion.js',
  'controls.js', 'core.js', 'device.css', 'device.js', 'icon-192.png', 'icon-512.png', 'index.html',
  'linked-devices.js', 'linked-devices.css', 'receiver.js', 'receiver.css', 'linked-hub.js', 'remote-voice.js', 'app-link.js',
  'locale.js', 'mark.svg', 'media.css', 'media.js', 'phrases.js', 'plan.js',
  'style.css','local-listen.js','mic-test.js','workspace.js','launcher.js', 'ui.js', 'vault.js','note-result.js','results.js','network.js','netwatch.js','handoff.js', 'voice.js'
]
async function source(base, name) {
  const file = new URL(name, base)
  if (!(await lstat(file)).isFile()) throw Error('Expected a regular file: ' + name)
  return readFile(file)
}

function staticHtml(template, speech) {
  const signIn=process.env.PULSE_PUBLIC_LOGIN||''
  if(signIn&&!/^https:\/\/[a-z\d.-]+\.chatgpt\.site\/$/.test(signIn))throw Error('Expected the managed login origin')
  const policy = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "worker-src 'self'",
    "manifest-src 'self'", speech?"connect-src https://api64.ipify.org":"connect-src 'none'", "img-src 'self' blob: data:", "media-src 'self' blob: data:",
    "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'"
  ].join('; ')
  const head = [
    ...(signIn?['<meta name="pulse-login" content="'+signIn+'">']:[]),
    ...(speech?['<meta name="pulse-asr" content="vosk">']:[]),
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    '<meta name="pulse-static" content="yes">',
    '<meta name="mobile-web-app-capable" content="yes">'
  ]
  const icons = sizes.map(size =>
    `<link rel="apple-touch-icon" sizes="${size}x${size}" href="./${appleIcon(size)}">`)
  const html = template.toString()
    .replace('<meta charset="utf-8">', '$&\n' + head.join('\n'))
    .replace(/<link rel="apple-touch-icon"[^>]*>/, icons.join('\n'))
    .replace('</head>', '<script defer src="./register.js"></script>\n</head>')
  if (![...head, ...icons, './register.js'].every(tag => html.includes(tag))) throw Error('Unexpected www/index.html layout')
  return html
}

async function serviceWorker(files) {
  const worker = await source(pwa, 'sw.js')
  const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, sha256(bytes)]))
  const config = 'const hashes = ' + JSON.stringify(hashes) + '\n' +
    'const routes = ' + JSON.stringify(['install','listen','workspace','chat','account','protect','settings', ...Object.keys(routes)]) + '\n'
  return marker + `const version = '${sha256(config + worker)}'\n` + config + worker
}

export async function exportStatic(directory, speech=false) {
  const output = resolve(directory)
  const files = new Map()
  for (const name of publicFiles) files.set(name, await source(www, name))
  for (const name of ['register.js', ...sizes.map(appleIcon)]) files.set(name, await source(pwa, name))
  files.set('index.html', staticHtml(files.get('index.html'),speech))
  const manifest = JSON.parse(files.get('app.webmanifest'))
  // An explicit id is relative to the origin. Default it to start_url so
  // that separate Pages projects on one origin have distinct identities.
  delete manifest.id
  manifest.scope = manifest.start_url = './'
  manifest.shortcuts = Object.entries(routes).map(([key, name]) => ({name, url:'./?open=' + key}))
  files.set('app.webmanifest', JSON.stringify(manifest, null, 2) + '\n')
  files.set('sw.js', await serviceWorker(files))

  // Permit rebuilding a previous export without publishing stray files or
  // overwriting a source tree. Write the new worker after all its inputs.
  await mkdir(output, {recursive:true})
  const existing = await readdir(output, {withFileTypes:true})
  if (!(await lstat(output)).isDirectory() || existing.some(f => !files.has(f.name) || !f.isFile()) ||
      (existing.length && !(await readFile(join(output, 'sw.js'), 'utf8').catch(() => '')).startsWith(marker))) {
    throw Error('Choose an empty output directory or an existing Pulse static export')
  }
  for (const [name, bytes] of files) await writeFile(join(output, name), bytes)
  return files.size
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3 || !process.argv[2]) throw Error('Usage: node scripts/static.mjs <directory>')
  const output = resolve(process.argv[2])
  console.log(`Pulse static export: ${await exportStatic(output,process.env.PULSE_WEB_SPEECH==='1')} files in ${output}`)
}
