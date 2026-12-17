import {createServer} from 'node:http'
import {makeDB} from '../tests/db.mjs'
import './build.mjs'
const {default:worker}=await import('../dist/server/index.js')
const DB=makeDB()
createServer(async(req,res)=>{
 try{
  const parts=[]
  for await(const chunk of req)parts.push(chunk)
  const headers=new Headers(req.headers)
  headers.set('oai-authenticated-user-id','local-fixture')
  const response=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers,method:req.method,body:parts.length?Buffer.concat(parts):undefined}),{DB,TRUSTED_INGRESS:true})
  res.writeHead(response.status,Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
 }catch{res.writeHead(500);res.end()}
}).listen(Number(process.argv[process.argv.indexOf('--port')+1])||Number(process.env.PORT)||4173,'127.0.0.1',()=>console.log('Preview running'))
