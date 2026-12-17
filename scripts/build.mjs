import {mkdir,readFile,writeFile,cp,readdir} from 'node:fs/promises'
const assets={}
for(const name of await readdir('www')){
 const binary=name.endsWith('.png')
 const type={png:'image/png',svg:'image/svg+xml',css:'text/css',html:'text/html',js:'text/javascript',webmanifest:'application/manifest+json'}[name.split('.').pop()]
 if(!type)throw Error('Unknown file '+name)
 assets['/'+name]=[type,await readFile('www/'+name,binary?'base64':'utf8')]
}
await mkdir('dist/server',{recursive:true})
// Keep the worker contract DOM-free and isolate symbols in each shared module.
async function bundle(name,names){
 const source=(await readFile('www/'+name+'.js','utf8')).replace(/^import .*$/gm,'').replace(/^export /gm,'')
 return 'const {'+names+'}=(()=>{\n'+source+'\nreturn {'+names+'}})();\n'
}
const shared=await bundle('locale','lang,locale,isEN,assistantName,stripGreeting,stripName,t')
 +await bundle('alarm','parseAlarm,validateAlarm')
 +await bundle('core','labels,validate,uuid7')
const server=(await readFile('worker/speech-assets.js','utf8'))+'\n'+(await readFile('worker/devices.js','utf8'))+'\n'+(await readFile('worker/receipt.js','utf8'))+'\n'+await readFile('worker/index.js','utf8')
await writeFile('dist/server/index.js','const files='+JSON.stringify(assets)+';\n'+shared+server)
await cp('drizzle','dist/drizzle',{recursive:true})
