// Called only after consent. Never persist or log the address, or send the salt.
const endpoint='https://api64.ipify.org/?format=json'
const failure=()=>Error('Network check unavailable')
function check(ok){if(!ok)throw failure()}

// Accept strict dotted decimal or native global IPv6 unicast. Exclude local,
// shared, benchmarking, documentation, transition and other special ranges.
function canonical(ip){
  check(typeof ip==='string' && ip.length>0 && ip.length<=39)
  if(ip.includes(':')){
    check(!/[^0-9a-f:]/i.test(ip))
    // The URL parser canonicalizes the numeric literal without resolving a host.
    const normalized=new URL('https://['+ip+']/').hostname.slice(1,-1)
    const [first,second]=normalized.split(':',2)
    const a=parseInt(first,16), b=parseInt(second||'0',16)
    check(a>=0x2000 && a<0x4000 && a!==0x2002 && a!==0x3ffe &&
      !(a===0x2001 && (b<0x200 || b===0xdb8)) && !(a===0x3fff && b<0x1000))
    return normalized
  }
  const octets=ip.split('.')
  check(octets.length===4 && octets.every(n=>/^(0|[1-9][0-9]{0,2})$/.test(n) && Number(n)<=255))
  const [a,b,c]=octets.map(Number)
  check(!(a===0 || a===10 || a===127 || a>=224 ||
    a===100 && b>=64 && b<128 || a===169 && b===254 ||
    a===172 && b>=16 && b<32 ||
    a===192 && (b===168 || b===0 && (c===0 || c===2) || b===88 && c===99) ||
    a===198 && (b===18 || b===19 || b===51 && c===100) ||
    a===203 && b===0 && c===113))
  return ip
}

async function webAddress(fetcher,signal){
  const res=await fetcher(endpoint,{
    method:'GET',mode:'cors',credentials:'omit',cache:'no-store',
    redirect:'error',referrerPolicy:'no-referrer',signal
  })
  check(res.status===200 && !res.redirected && (!res.url || res.url===endpoint))
  const mime=res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  check(mime==='application/json' && Number(res.headers.get('content-length'))<=256)
  const reader=res.body.getReader()
  const buffer=new Uint8Array(256)
  let length=0
  while(true){
    const {value,done}=await reader.read()
    check(!signal.aborted)
    if(done)break
    check(length+value.length<=buffer.length)
    buffer.set(value,length)
    length+=value.length
  }
  // Require a single property. A JSON parser alone would accept duplicate keys.
  const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,length))
  const match=/^\s*\{\s*"ip"\s*:\s*"([0-9a-fA-F.:]{2,39})"\s*\}\s*$/.exec(text)
  check(match && JSON.parse(text).ip===match[1])
  return match[1]
}

export async function networkTag(salt,{signal,fetcher=globalThis.fetch,host=globalThis.window}={}){
  check(salt instanceof Uint8Array && salt.length>=16 && !signal?.aborted && globalThis.crypto?.subtle)
  const controller=new AbortController()
  const abort=()=>controller.abort()
  const timer=setTimeout(abort,7000)
  const bytes=new Uint8Array(salt.length+39)
  bytes.set(salt)
  const prefix=salt.length
  let receive
  try{
    signal?.addEventListener('abort',abort,{once:true})
    const stopped=new Promise(resolve=>{
      controller.signal.addEventListener('abort',()=>resolve(null),{once:true})
    })
    let lookup
    if(host && ('PulseChatPlan' in host || 'PulseAndroid' in host ||
      host.webkit?.messageHandlers?.pickPhone || host.webkit?.messageHandlers?.pulsePlan)){
      // An offline native build or an older bridge must never fall back to web fetch.
      check(typeof host.PulseChatPlan?.checkNetwork==='function')
      const id=crypto.randomUUID()
      lookup=new Promise(resolve=>{
        receive=({detail})=>{if(detail?.id===id)resolve(detail.ip)}
        host.addEventListener('pulse-network',receive)
        host.PulseChatPlan.checkNetwork(id)
      })
    }else lookup=webAddress(fetcher,controller.signal)
    const address=canonical(await Promise.race([lookup,stopped]))
    bytes.set(new TextEncoder().encode(address),prefix)
    const digest=await Promise.race([
      crypto.subtle.digest('SHA-256',bytes.subarray(0,prefix+address.length)),stopped
    ])
    check(!controller.signal.aborted)
    return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  }catch{
    // Do not surface the provider response or an exception containing an address.
    throw failure()
  }finally{
    bytes.fill(0)
    clearTimeout(timer)
    signal?.removeEventListener('abort',abort)
    if(receive)host.removeEventListener('pulse-network',receive)
    abort()
  }
}
