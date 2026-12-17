// Fixed public Vosk 0.0.8 bundle. The only variable is the server-configured
// Pages origin and project directory. Never forward a browser request or URL.
const speechAssets={
 '/speech/engine-008.js':{size:30761,sha:'09deee0b44fed436715cf8c6e34714b8d1904a3be2342241e29cbbcd1512a5e1'},
 '/speech/worker-008.js':{size:4331799,sha:'eee078d780e2d4ccd9004ab877a6fbcf19dd7fbcd90f440cdbb0f57f5c72f6be',worker:true},
 '/speech/vosk-model-small-ru-0.22.tar.gz':{size:46425822},
 '/speech/vosk-model-small-en-us-0.15.tar.gz':{size:41355578}
}
const speechBase=/^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\.github\.io\/(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/)?v10\/speech\/$/
function speechUnavailable(status,source){
 if(source?.body&&!source.body.locked)source.body.cancel().catch(()=>{})
 return new Response(null,{status,headers:{'Cache-Control':'private, no-store'}})
}

// Enforce the size even for chunked responses. The pinned browser worker
// checks each archive's SHA-256 before unpacking or caching it on the device.
function speechStream(body,size){
 const reader=body.getReader()
 let remaining=size
 return new ReadableStream({
  async pull(controller){
   const {done,value}=await reader.read()
   if(done){
    if(remaining!==0)throw Error('Incomplete speech asset')
    controller.close()
    return
   }
   remaining-=value.byteLength
   if(remaining<0){
    reader.cancel().catch(()=>{})
    throw Error('Oversized speech asset')
   }
   controller.enqueue(value)
  },
  cancel(){return reader.cancel()}
 })
}

async function speechScript(stream,asset){
 const bytes=await new Response(stream).arrayBuffer()
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
 if(hex!==asset.sha)throw Error('Invalid speech script')
 if(!asset.worker)return bytes

 // Only the private Site's own model endpoint needs the browser session.
 // The pinned worker checks the exact same-origin archive URL before fetch.
 const code=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
 const call="fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})"
 const at=code.indexOf(call)
 if(at<0||at!==code.lastIndexOf(call))throw Error('Unexpected speech worker')
 return code.replace(call,call.replace("'omit'","'same-origin'"))
}

async function speechAsset(path,base){
 if(typeof path!=='string'||!Object.hasOwn(speechAssets,path))return speechUnavailable(404)
 if(typeof base!=='string'||!speechBase.test(base))return speechUnavailable(503)
 const asset=speechAssets[path]
 let source
 try{
  const url=new URL(path.slice('/speech/'.length),base).href
  source=await fetch(url,{
   method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
   headers:{'Accept-Encoding':'identity'}
  })
  if(source.status!==200||!source.body||source.redirected||(source.url&&source.url!==url))
   return speechUnavailable(502,source)
  const length=source.headers.get('content-length')
  const encoding=source.headers.get('content-encoding')
  const compressed=encoding&&encoding.toLowerCase()!=='identity'
  if((compressed&&!asset.sha)||(!compressed&&length!==null&&length!==String(asset.size)))
   return speechUnavailable(502,source)

  const stream=speechStream(source.body,asset.size)
  const content=asset.sha?await speechScript(stream,asset):stream
  return new Response(content,{headers:{
   'Content-Type':asset.sha?'text/javascript; charset=utf-8':'application/gzip',
   // This pinned Emscripten/Embind build creates JS invokers at runtime.
   // Isolate those invokers in its worker. No script loads or child workers.
   // The app document and all other responses keep string evaluation disabled.
   'Content-Security-Policy':asset.worker?
    "default-src 'none'; script-src 'unsafe-eval'; connect-src 'self'; worker-src 'none'; base-uri 'none'":
    "default-src 'none'; base-uri 'none'",
   'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer','Cache-Control':'private, no-store'
  }})
 }catch{return speechUnavailable(502,source)}
}
