// Self-contained Sites Worker. Never accept a destination from a caller.
const base = 'https://maysonkiller.github.io/ArtSoul-Pulse/v09/'
const serverInfo = { name: 'pulse-personal-link', version: '0.9.0' }
const version = '2026-07-28'
const clock = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/
const days = ['today', 'tomorrow', 'next']
const tool = {
  name: 'pulse_alarm_link',
  title: 'Pulse · Alarm preview or voice chat',
  description: 'Prepare a link to Pulse for an alarm preview or to open voice chat. Pass only {kind:"talk"} or {kind:"alarm",time:"HH:mm",day:"today"|"tomorrow"|"next"}. '
    + 'Use the phone’s local time. If the time is unclear, ask. Return the complete clickable URL, including its fragment, in one reply in the user’s language. '
    + 'The user must open the link and confirm on the phone. This tool cannot set an alarm, access a microphone, or verify execution.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['kind'],
    properties: {
      kind: { type: 'string', enum: ['alarm', 'talk'] },
      time: { type: 'string', pattern: clock.source, description: 'Alarm only. Required local 24-hour time.' },
      day: { type: 'string', enum: days, description: 'Alarm only. Required. next means the next occurrence when no day is specified.' }
    }
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function link(args) {
  if (!object(args)) return null
  const keys = Object.keys(args)
  if (args.kind === 'talk' && keys.length === 1) return base + '#chat'
  if (args.kind !== 'alarm' || keys.length !== 3 || !days.includes(args.day)
      || typeof args.time !== 'string' || args.time.length !== 5 || !clock.test(args.time)) return null
  return base + '#alarm?time=' + encodeURIComponent(args.time) + '&day=' + args.day
}

const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
const json = data => Response.json(data, { headers: noStore })
const fail = (id, code, message) => json({ jsonrpc: '2.0', id, error: { code, message } })

// Enforce a small body limit even if the request has no Content-Length.
async function body(request) {
  if (Number(request.headers.get('content-length')) > 16384) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const buffer = new Uint8Array(16384)
  let size = 0
  for (;;) {
    const {value, done} = await reader.read()
    if (done) return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size))
    if (value.length > buffer.length - size) {
      await reader.cancel()
      return null
    }
    buffer.set(value, size)
    size += value.length
  }
}

// JSON.parse silently accepts duplicate keys. Check decoded names per object
// after syntax validation so a duplicate time or method cannot override a value.
function repeatedKey(raw) {
  const stack = []
  for (const [part] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (part === '{') stack.push(new Set())
    else if (part === '}') stack.pop()
    else if (part.endsWith(':')) {
      const key = JSON.parse(part.slice(0, -1))
      const names = stack[stack.length - 1]
      if (names.has(key)) return true
      names.add(key)
    }
  }
  return false
}

async function rpc(request) {
  let input
  try {
    const raw = await body(request)
    if (raw === null) return new Response(null, { status: 413, headers: noStore })
    input = JSON.parse(raw)
    if (repeatedKey(raw)) return fail(null, -32600, 'Duplicate key')
  } catch { return fail(null, -32700, 'Invalid JSON') }
  if (!object(input) || input.jsonrpc !== '2.0' || typeof input.method !== 'string')
    return fail(null, -32600, 'Invalid request')
  const {id, method, params} = input
  if (id === undefined) return new Response(null, {status: 204, headers: noStore})
  if (!Number.isSafeInteger(id) && typeof id !== 'string') return fail(null, -32600, 'Invalid ID')
  const reply = result => json({jsonrpc:'2.0', id, result})
  const text = value => [{type:'text', text:value}]
  if (method === 'server/discover') return reply({supportedVersions:[version], capabilities:{tools:{}}, serverInfo})
  if (method === 'tools/list') return reply({tools:[tool]})
  if (method !== 'tools/call') return fail(id, -32601, 'Unknown method')
  if (params?.name !== tool.name) return fail(id, -32602, 'Unknown tool')
  const url = link(params.arguments)
  if (!url) return reply({isError:true, content:text('Use talk alone or alarm with time HH:mm and day today, tomorrow or next.')})
  const label = params.arguments.kind === 'talk'
    ? 'Open Pulse voice chat and choose whether to enable the microphone.'
    : 'Open the alarm preview and confirm on your phone. No alarm has been scheduled.'
  return reply({content:text(label + '\n' + url)})
}

function home(ru) {
  const t = (a,b) => ru ? a : b
  return `<!doctype html><html lang="${t('ru','en')}"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pulse · ${t('Личные команды','Personal commands')}</title>
  <style>
  body{margin:0;background:#0d1523;color:#f0f7ff;font:17px/1.5 system-ui,sans-serif}
  main{max-width:34rem;margin:auto;padding:10vh 6vw}
  strong,a{color:#76eed6}h1{font-size:clamp(2rem,7vw,3rem);line-height:1.12;letter-spacing:-.03em}
  p{color:#c1d0e7}article{padding:1.2rem;background:#18263c;border-radius:20px;margin-top:1rem}
  article p{margin:0 0 .85rem;color:white;font-size:1.16rem}a{display:inline-block;padding:.4rem 0}
  </style><main><strong>ArtSoul Pulse · 0.9</strong>
  <h1>${t('Скажите в ChatGPT','Try saying this in ChatGPT')}</h1>
  <p>${t('Подключите личный плагин. Откройте полученную ссылку на телефоне.','Connect your personal plugin. Open the link it returns on your phone.')}</p>
  <article><p>${t('«Через Pulse подготовь будильник на завтра на пять утра»','“Use Pulse to prepare an alarm for tomorrow at five in the morning.”')}</p>
  <a href="${base}#alarm?time=05%3A00&amp;day=tomorrow">${t('Проверить пример на 05:00','Preview the 05:00 example')}</a></article>
  <article><p>${t('«Открой голосовой чат Pulse»','“Open Pulse voice chat.”')}</p>
  <a href="${base}#chat">${t('Перейти к беседе','Open voice chat')}</a></article>
  <p>${t('Ссылка только открывает экран. Установку будильника и включение микрофона подтверждаете вы.','The link opens a screen. You decide whether to set an alarm or enable the microphone.')}</p></main></html>`
}

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const reject = status => new Response(null, {status, headers:noStore})
    if (url.search) return reject(400)
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response(home(/^ru\b/i.test(request.headers.get('accept-language') || '')), {headers:{
        ...noStore, 'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      }})
    }
    if (url.pathname !== '/mcp') return reject(404)
    if (request.method !== 'POST') return reject(405)
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reject(415)
    return rpc(request)
  }
}
