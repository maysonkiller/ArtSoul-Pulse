// Build with node scripts/public-account.mjs. Deploy ONLY behind the ChatGPT Sites
// dispatcher, which strips caller-supplied identity headers and owns sign-in/out.
// Never expose this worker on an untrusted ingress or use it as an OAuth handler.
import {lstat, mkdir, readFile, writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {publicFiles} from './static.mjs'
import {icon} from '../www/ui.js'

const signInStyles = `
*{box-sizing:border-box}
:root{color-scheme:dark;font:100%/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#f6f7fc;background:#0a0c11}
body{margin:0;display:grid;place-items:center;min-height:100vh;min-height:100svh;padding:max(20px,env(safe-area-inset-top)) 16px max(20px,env(safe-area-inset-bottom));background:radial-gradient(ellipse at 50% 30%,#18304c,transparent 58%),#0a0c11}
main{width:min(100%,27rem);min-width:0;padding:clamp(20px,6vw,36px);border:1px solid #91abdb35;border-radius:32px;background:linear-gradient(165deg,#17263b,#101620 65%);box-shadow:0 24px 96px #0005;text-align:center;overflow-wrap:anywhere}
header{display:flex;align-items:center;justify-content:center;gap:8px;font-size:1.2rem;letter-spacing:-.04em}
svg{flex:none;color:#76efd5}
img{display:block;width:clamp(86px,16vh,128px);height:auto;margin:32px auto;border-radius:28%;box-shadow:0 0 42px #73ffe020}
h1{font-size:clamp(1.6rem,6.6vw,2rem);line-height:1.18;letter-spacing:-.042em;margin:0;text-wrap:balance}
p{color:#c6d2e3;margin:14px 0 0;text-wrap:pretty}
a{display:block;margin:24px auto 0;padding:15px 12px;color:#0b1524;background:white;border-radius:32px;text-decoration:none;font-weight:650;line-height:1.4}
a:focus-visible{outline:3px solid #76efd5;outline-offset:5px}
a:active{background:#dde7f7}
footer{display:flex;align-items:flex-start;gap:10px;text-align:left;border-top:1px solid #93aed42e;margin-top:24px;padding-top:20px}
footer p{font-size:.92rem;color:#bac9dc;margin:0}
@media(max-height:620px){img{margin:18px auto;width:72px}main{padding-block:20px}footer{margin-top:18px;padding-top:15px}}
`

function signInPage(lang) {
  const t = (ru,en) => lang==='ru' ? ru : en
  const title = t('Войти в Pulse','Sign in to Pulse')
  return `<!doctype html>
<html lang="${lang}"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c11">
<title>${title} · ArtSoul Pulse</title>
<link rel="icon" href="/mark.svg">
<link rel="manifest" href="/app.webmanifest">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="stylesheet" href="/signin.css">
</head><body>
<main>
<header>${icon('home')}<span>ArtSoul <strong>Pulse</strong></span></header>
<img src="/mark.svg" width="128" height="128" alt="">
<h1>${title}</h1>
<p>${t('ChatGPT подтвердит ваш вход. Pulse откроет ваш профиль на этом устройстве.','ChatGPT confirms your sign-in. Pulse opens your profile on this device.')}</p>
<a href="/signin-with-chatgpt" target="_top" data-oai-siwc-button>${t('Продолжить с ChatGPT','Continue with ChatGPT')}</a>
<p>${t('Вход не расходует лимит ChatGPT.','Signing in uses none of your ChatGPT allowance.')}</p>
<footer>${icon('shield')}<p>${t('Pulse не получает доступ к вашей переписке. Для разговора с Dot или в режиме Live откройте приложение ChatGPT отдельно.','Pulse cannot read your chats. To talk to your Dot or use Live, open the ChatGPT app separately.')}</p></footer>
</main></body></html>`
}

// This function is embedded in the ESM artifact. Request identity only lives
// in the current request. The profile is a vault namespace, never a credential.
function accountWorker(assets,pages) {
  const policy = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'",
    "connect-src 'self' https://api64.ipify.org", "img-src 'self' blob: data:",
    "media-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'",
    "form-action 'none'", "frame-src 'none'", "frame-ancestors 'none'"
  ].join('; ')

  function language(header) {
    let best=0, selected='en'
    for (const entry of (header || '').slice(0,512).split(',')) {
      const match = /^\s*(ru|en)(?:-[a-z0-9-]+)?(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(entry)
      const score = match ? Number(match[2] ?? 1) : 0
      if (score>best) { best=score; selected=match[1].toLowerCase() }
    }
    return selected
  }

  async function profileFor(req,origin) {
    const user = req.headers.get('oai-authenticated-user-id')
    if (!user || user.length>512 || /[,\s]/.test(user)) return null
    const bytes = new TextEncoder().encode(JSON.stringify(['pulse-profile-v1',origin,user]))
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
    return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')
  }

  return {async fetch(req) {
    function response(body,type='text/plain',status=200,extra={}) {
      return new Response(req.method==='HEAD' ? null : body,{status,headers:{
        'Content-Type': type==='image/png' ? type : type+'; charset=utf-8',
        'Cache-Control':'private, no-store', 'Content-Security-Policy':policy,
        'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer',
        'Cross-Origin-Resource-Policy':'same-origin', 'X-Frame-Options':'DENY',
        ...extra
      }})
    }
    try {
      if (!['GET','HEAD'].includes(req.method)) return response('Method not allowed','text/plain',405,{Allow:'GET, HEAD'})
      const {pathname,origin}=new URL(req.url)
      const session=pathname==='/api/session'
      if (session || pathname==='/' || pathname==='/index.html') {
        if (session && (req.headers.get('sec-fetch-site')==='cross-site' ||
          (req.headers.has('origin') && req.headers.get('origin')!==origin))) {
          return response('{}','application/json',403)
        }
        const profile=await profileFor(req,origin)
        if (session) return response(profile ? JSON.stringify({profile}) : '{}','application/json',profile?200:401)
        if (!profile) {
          const lang=language(req.headers.get('accept-language'))
          return response(pages[lang],'text/html',200,{'Content-Language':lang,Vary:'Accept-Language'})
        }
        const meta='<meta name="pulse-static" content="yes">\n<meta name="pulse-account" content="'+profile+'">'
        return response(assets['/index.html'][1].replace('<meta charset="utf-8">','$&\n'+meta),'text/html')
      }
      const file=assets[pathname]
      if (!Array.isArray(file)) return response('Not found','text/plain',404)
      const [type,data]=file
      return response(type==='image/png'?Uint8Array.from(atob(data),c=>c.charCodeAt(0)):data,type)
    } catch { return response('Unavailable','text/plain',503) }
  }}
}

export async function accountSource() {
  const types = {js:'application/javascript',css:'text/css',html:'text/html',
    webmanifest:'application/manifest+json',svg:'image/svg+xml',png:'image/png'}
  const assets = {'/signin.css':['text/css',signInStyles]}
  for (const name of publicFiles) {
    const type = types[name.split('.').pop()]
    if (!/^[\w-]+\.\w+$/.test(name) || !type || (type==='text/html' && name!=='index.html')) throw Error('Unexpected public asset')
    const path = new URL('../www/'+name,import.meta.url)
    if (!(await lstat(path)).isFile()) throw Error('Expected regular file: '+name)
    assets['/'+name]=[type,await readFile(path,type==='image/png'?'base64':'utf8')]
  }
  const index=assets['/index.html'][1]
  if (!index.includes('<meta charset="utf-8">') || /name="pulse-(account|static)"/.test(index)) throw Error('Unexpected www/index.html layout')
  const pages={ru:signInPage('ru'),en:signInPage('en')}
  return `// ChatGPT Sites managed ingress only. No standalone identity verification.\nexport default (${accountWorker.toString()})(${JSON.stringify(assets)},${JSON.stringify(pages)})\n`
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const directory=new URL('../dist/account/',import.meta.url)
  await mkdir(directory,{recursive:true})
  await writeFile(new URL('index.js',directory),await accountSource())
}
