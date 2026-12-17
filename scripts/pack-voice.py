"""Reproducibly package the optional public, client-only recognizer. No audio files are read.
Run python3 scripts/pack-voice.py <source-directory> <output-directory>.
Input: npm pack vosk-browser@0.0.8 --ignore-scripts, plus two official model archives
from https://alphacephei.com/vosk/models/ saved as ru.zip and en.zip.
"""
import base64, gzip, hashlib, io, re, sys, tarfile, zipfile
from pathlib import Path
src, target = map(Path, sys.argv[1:])
target.mkdir(parents=True, exist_ok=True)
def require(value):
    if not value:
        raise ValueError('Unrecognized public speech asset')
def verified(file, sha256):
    data=(src/file).read_bytes()
    require(hashlib.sha256(data).hexdigest()==sha256)
    return data

with tarfile.open(src/'vosk-browser-0.0.8.tgz','r:gz') as package:
    raw=package.extractfile('package/dist/vosk.js').read()
require(hashlib.sha256(raw).hexdigest()=='29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c')
source=raw.decode()
match=re.search(r"var WorkerFactory = createBase64WorkerFactory\('([a-zA-Z0-9+/=]+)', null, false\);",source)
require(match)
# A separate same-origin Worker avoids enabling blob scripts on the app page.
notice='// Vosk Browser 0.0.8 (Apache-2.0), repackaged as a same-origin worker for Pulse.\n'
worker=base64.b64decode(match[1],validate=True)
loader=source[:match.start()]+"function WorkerFactory(){return new Worker(new URL('./speech/worker-008.js',document.baseURI))}"+source[match.end():]
(target/'engine-008.js').write_bytes((notice+loader).encode())
# Retaining all extracted model files in IDBFS both doubles memory use and
# fails on some WebKit and Chromium builds. Cache the pinned archive only.
def replace_once(a,b):
    global worker
    require(worker.count(a)==1)
    worker=worker.replace(a,b)
replace_once(b'this.Vosk.FS.mount(this.Vosk.IDBFS, {}, storagePath);',b'')
replace_once(b'return this.Vosk.syncFilesystem(true);',b'return true;')
replace_once(b'return this.Vosk.syncFilesystem(false);',b'return true;')
replace_once(b'let response=yield fetch(url);',b'let response=yield pulseArchive(url);')
hashes={}

for lang, version, checksum in [
 ('ru','vosk-model-small-ru-0.22','961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4'),
 ('en','vosk-model-small-en-us-0.15','30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498')]:
    with zipfile.ZipFile(io.BytesIO(verified(lang+'.zip',checksum))) as z, \
            gzip.GzipFile(filename='',fileobj=(target/(version+'.tar.gz')).open('wb'),mode='wb',mtime=0,compresslevel=5) as gz, \
            tarfile.open(fileobj=gz,mode='w|',format=tarfile.USTAR_FORMAT) as out:
        for path in sorted(z.namelist()):
            require(path.startswith(version+'/') and '..' not in path and '\\' not in path)
            if path.endswith('/'):
                info=tarfile.TarInfo(path)
                info.type=tarfile.DIRTYPE
                info.mode=0o755
                out.addfile(info)
                continue
            data=z.read(path)
            info=tarfile.TarInfo(path)
            info.size=len(data)
            out.addfile(info,io.BytesIO(data))
    archive=target/(version+'.tar.gz')
    hashes[archive.name]=hashlib.sha256(archive.read_bytes()).hexdigest()
import json
helper="""const pulseDigests = """+json.dumps(hashes)+""";
async function pulseArchive(url) {
  const name=new URL(url).pathname.split('/').pop()
  if(!Object.hasOwn(pulseDigests,name)||url!==new URL(name,self.location.href).href)throw Error('Unknown archive')
  let cache
  try {cache=await caches.open('pulse-asr:'+new URL('./',self.location.href).pathname)} catch{}
  const saved=await cache?.match(url).catch(()=>null)
  const response=saved||await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'})
  if(!response.ok)throw Error('Model unavailable')
  const data=await response.arrayBuffer()
  const digest=await crypto.subtle.digest('SHA-256',data)
  const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  if(hex!==pulseDigests[name]){
    if(cache)await cache.delete(url).catch(()=>{})
    throw Error('Archive check failed')
  }
  if(!saved&&cache)await cache.put(url,new Response(data)).catch(()=>{})
  return new Response(data,{headers:{'Content-Length':String(data.byteLength)}})
}
"""
(target/'worker-008.js').write_bytes(notice.encode()+helper.encode()+worker)
(target/'NOTICE.txt').write_text("""Pulse optional speech pack
The two model archives were repackaged from ZIP to tar.gz. Model data are unchanged.
Vosk small Russian 0.22 and English (US) 0.15, Alpha Cephei, Apache License 2.0.
https://alphacephei.com/vosk/models
Vosk API, Alpha Cephei, Apache License 2.0. https://github.com/alphacep/vosk-api
Vosk Browser 0.0.8 by C. O'Reilly and contributors, Apache License 2.0.
https://github.com/ccoreilly/vosk-browser
Pulse separates the worker and replaces IDBFS persistence with verified compressed model caching. See LICENSE.txt and the library files for notices.
""")
(target/'LICENSE.txt').write_bytes((Path(__file__).parent/'static-voice-license.txt').read_bytes())
for p in sorted(target.iterdir()):
    print(hashlib.sha256(p.read_bytes()).hexdigest(),p.name)
