import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,createReadStream} from 'node:fs'
import {join,basename} from 'node:path'
import {createHash} from 'node:crypto'

// Shadow fetch in the imported module. Even an unexpected request has no
// access to a network client in these tests.
const source=readFileSync(new URL('../worker/speech-assets.js',import.meta.url),'utf8')
const moduleText=source+`
 let upstream
 const fetch=(...args)=>upstream(...args)
 export const mockFetch=handler=>{upstream=handler}
 export {speechAsset,speechAssets}
`
const {mockFetch,speechAsset,speechAssets}=await import(
 'data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'))
const base='https://example.github.io/fixture/v10/speech/'
const engine='/speech/engine-008.js',worker='/speech/worker-008.js'
const ru='/speech/vosk-model-small-ru-0.22.tar.gz',en='/speech/vosk-model-small-en-us-0.15.tar.gz'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

test('Only four exact paths and an HTTPS Pages release directory are accepted',async()=>{
 let requests=0
 mockFetch(()=>{requests++;throw Error()})
 assert.deepEqual(Object.keys(speechAssets).sort(),[engine,worker,ru,en].sort())
 for(const path of [null,'','/speech/','/speech/other.js','/speech/../worker-008.js',
   '/speech/worker-008.js?x=1',worker+'#x',worker+'/','/speech/%77orker-008.js',
   'worker-008.js','constructor','__proto__',new String(worker)])
  assert.equal((await speechAsset(path,base)).status,404)
 for(const invalid of [undefined,null,{},'','http://example.github.io/v10/speech/',
   'https://localhost/v10/speech/','https://example.github.io.evil.example/v10/speech/',
   'https://user@example.github.io/v10/speech/','https://example.github.io:44/v10/speech/',
   'https://example.github.io/%2e%2e/v10/speech/','https://example.github.io/../v10/speech/',
   base+'?q=1',base+'#',base.slice(0,-1),base.replace('v10','v11')])
  assert.equal((await speechAsset(engine,invalid)).status,503)
 assert.equal(requests,0)
})

test('Upstream requests are anonymous GETs and redirects or mismatched origins fail closed',async()=>{
 const requests=[]
 for(const result of [
  ()=>{throw Error('offline')},
  ()=>Response.redirect('https://elsewhere.example/'),
  ()=>new Response(null,{status:404}),
  ()=>new Response('partial',{status:206}),
  ()=>Object.defineProperty(new Response('redirected'),'redirected',{value:true}),
  ()=>Object.defineProperty(new Response('wrong origin'),'url',{value:'https://elsewhere.example/'}),
  ()=>new Response('wrong size',{headers:{'Content-Length':'10'}}),
  ()=>new Response('encoded',{headers:{'Content-Encoding':'gzip'}})
 ]){
  mockFetch((url,options)=>{requests.push([url,options]);return result()})
  const response=await speechAsset(ru,base)
  assert.equal(response.status,502)
  assert.equal(await response.text(),'')
  assert.match(response.headers.get('cache-control'),/no-store/)
 }
 assert.equal(requests.length,8)
 for(const [url,options] of requests){
  assert.equal(url,base+basename(ru))
  assert.deepEqual(options,{method:'GET',redirect:'error',credentials:'omit',
   referrerPolicy:'no-referrer',headers:{'Accept-Encoding':'identity'}})
 }
})

test('Scripts require exact SHA-256 and only the checked worker gets same-origin access and WASM',async t=>{
 const call="fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})"
 for(const path of [engine,worker]){
  const original=speechAssets[path]
  t.after(()=>{speechAssets[path]=original})
  const text=path===worker?'/* fixture */ '+call:'/* fixture */ self.engine=true'
  // Synthetic pins exist only inside this isolated module, never in the worker.
  speechAssets[path]={...original,size:Buffer.byteLength(text),sha:sha(text)}
  for(const changed of [text.slice(0,-1),text+'x','x'+text.slice(1)]){
   mockFetch(()=>new Response(changed))
   assert.equal((await speechAsset(path,base)).status,502)
  }
  mockFetch(()=>new Response(text,{headers:{'Set-Cookie':'untrusted=1','Content-Type':'text/html',
   'Access-Control-Allow-Origin':'*','Content-Security-Policy':"default-src *"}}))
  const result=await speechAsset(path,base)
  assert.equal(result.status,200)
  assert.equal(result.headers.get('content-type'),'text/javascript; charset=utf-8')
  assert.equal(result.headers.get('set-cookie'),null)
  assert.equal(result.headers.get('access-control-allow-origin'),null)
  assert.equal(result.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(result.headers.get('x-content-type-options'),'nosniff')
  const csp=result.headers.get('content-security-policy')
  assert.doesNotMatch(csp,/'unsafe-inline'|\*/)
  assert.equal(csp.includes("'unsafe-eval'"),path===worker)
  if(path===worker)assert.match(csp,/default-src 'none'; script-src 'unsafe-eval'; connect-src 'self'; worker-src 'none'/)
  if(path===worker)assert.match(csp,/connect-src 'self';/)
  assert.equal(await result.text(),path===worker?text.replace("'omit'","'same-origin'"):text)
 }
 for(const changed of ['unknown worker',call+call]){
  speechAssets[worker]={worker:true,size:changed.length,sha:sha(changed)}
  mockFetch(()=>new Response(changed))
  assert.equal((await speechAsset(worker,base)).status,502)
 }
})

test('Models stream before EOF, propagate cancellation, and reject truncated streams',async()=>{
 let pulls=0,cancelled=false
 mockFetch(()=>new Response(new ReadableStream({
  pull(controller){
   if(++pulls>5)throw Error('Unbounded eager reads')
   controller.enqueue(Uint8Array.of(31,139))
  },
  cancel(){cancelled=true}
 })))
 const result=await speechAsset(en,base)
 assert.equal(result.status,200)
 assert.equal(result.headers.get('content-type'),'application/gzip')
 assert.doesNotMatch(result.headers.get('content-security-policy'),/wasm/)
 const reader=result.body.getReader()
 assert.deepEqual((await reader.read()).value,Uint8Array.of(31,139))
 assert.ok(pulls<=4)
 await reader.cancel()
 assert.ok(cancelled)
 for(const path of [ru,en]){
  mockFetch(()=>new Response('incomplete'))
  const stream=await speechAsset(path,base)
  assert.equal(stream.status,200)
  await assert.rejects(stream.arrayBuffer(),/Incomplete speech asset/)
 }
})

test('Both model sizes are checked even for chunked bodies, without buffering a full archive',async()=>{
 for(const [path,expected] of [[ru,46425822],[en,41355578]]){
  for(const excess of [0,1]){
   const chunk=new Uint8Array(64*1024)
   let left=expected+excess
   mockFetch(()=>new Response(new ReadableStream({
    pull(controller){
     if(!left)return controller.close()
     const block=chunk.subarray(0,left)
     left-=block.length
     controller.enqueue(block)
    }
   }),{headers:excess?{}:{'content-length':String(expected)}}))
   const response=await speechAsset(path,base)
   assert.equal(response.status,200)
   async function count(){
    let total=0
    for await(const block of response.body)total+=block.length
    return total
   }
   if(excess)await assert.rejects(count(),/Oversized speech asset/)
   else assert.equal(await count(),expected)
  }
 }
})

// Supply an unpacked, locally verified bundle to exercise the exact release pins.
const pack=process.env.PULSE_SPEECH_FIXTURES
if(pack)test('The local Vosk release matches both production pins and both worker archive digests',async()=>{
 const scripts={}
 for(const path of [engine,worker]){
  const bytes=readFileSync(join(pack,basename(path)))
  mockFetch(()=>new Response(bytes))
  const response=await speechAsset(path,base)
  assert.equal(response.status,200)
  scripts[path]=await response.text()
  const original=bytes.toString('utf8')
  const expected=path===worker?original.replace("credentials:'omit'","credentials:'same-origin'"):original
  assert.equal(sha(scripts[path]),sha(expected))
 }
 assert.ok(scripts[worker].includes('url!==new URL(name,self.location.href).href'))
 assert.ok(scripts[engine].includes("new Worker(new URL('./speech/worker-008.js',document.baseURI))"))
 for(const path of [ru,en]){
  mockFetch(()=>new Response(createReadStream(join(pack,basename(path)))))
  const response=await speechAsset(path,base)
  const hash=createHash('sha256')
  for await(const block of response.body)hash.update(block)
  assert.ok(scripts[worker].includes(JSON.stringify(basename(path))+': "'+hash.digest('hex')+'"'))
 }
})
