import {mkdir,readFile,writeFile,cp,readdir} from 'node:fs/promises'
const assets={}
for(const name of await readdir('www')){
 const binary=name.endsWith('.png')
 const type={png:'image/png',svg:'image/svg+xml',css:'text/css',html:'text/html',js:'text/javascript',webmanifest:'application/manifest+json'}[name.split('.').pop()]
 if(!type)throw Error('Unknown file '+name)
 assets['/'+name]=[type,await readFile('www/'+name,binary?'base64':'utf8')]
}
await mkdir('dist/server',{recursive:true})
const alarm=await readFile('www/alarm.js','utf8')
const shared='const {parseAlarm,validateAlarm}=(()=>{'+alarm.replace(/^export /gm,'')+'\nreturn {parseAlarm,validateAlarm}})();\n'
const core=(await readFile('www/core.js','utf8')).replace(/^import .*$/gm,'')
const server=await readFile('worker/index.js','utf8')
await writeFile('dist/server/index.js','const files='+JSON.stringify(assets)+';\n'+shared+core.replace(/^export /gm,'')+'\n'+server)

await cp('drizzle','dist/drizzle',{recursive:true})
