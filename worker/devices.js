// The Site authenticates the account. A random installation secret further
// restricts access to an addressed task. Its public UUID is only a selector.
const pulseDeviceTypes = ['iphone','android','pc','tablet','browser']
const pulseDeviceID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

async function installationHash(user,req) {
  const secret=req.headers.get('x-pulse-device')
  if(!user||!secret||!/^[a-f0-9]{64}$/.test(secret))return null
  return digest(JSON.stringify(['pulse-device-v1',user,secret]))
}

// A poll is evidence only of the last contact, never a guarantee of delivery.
// A delayed request cannot move the timestamp backward or recreate a device.
async function currentDevice(db,user,req,now) {
  const hash=await installationHash(user,req)
  if(!hash)return null
  const result=await db.prepare(`UPDATE pulse_devices SET last_seen=max(last_seen,?)
    WHERE owner=? AND token_hash=? RETURNING id`).bind(now,user,hash).all()
  return result.results[0]?.id??null
}

async function listDevices(db,user) {
  if(!user)return []
  const {results}=await db.prepare(`SELECT id,name,type,is_default,last_seen FROM pulse_devices
    WHERE owner=? ORDER BY is_default DESC,type,name,id`).bind(user).all()
  return results.map(({id,name,type,is_default,last_seen})=>({
    id,name,type,isDefault:is_default===1,lastSeen:last_seen
  }))
}

async function pickDevice(db,user,target='default') {
  const devices=await listDevices(db,user)
  if(target==='default'){
    const selected=devices.find(d=>d.isDefault)
    return selected?{device:selected}:{device:null,error:'unconfigured'}
  }
  // An exact ID cannot fall back to another browser, even on the same phone.
  // Never pick a computer because the selected phone is not currently polling.
  const matches=devices.filter(d=>target==='phone'?
    d.type==='iphone'||d.type==='android':target===d.id||target===d.type)
  if(!matches.length)return {device:null,error:'missing'}
  if(matches.length===1)return {device:matches[0]}
  const selected=matches.find(d=>d.isDefault)
  return selected?{device:selected}:{device:null,error:'ambiguous'}
}

async function linkInstallation(db,user,hash,name,type,now) {
  // A single statement chooses the first phone as default unless the owner
  // has explicitly chosen a different device. Replays preserve that decision.
  const [,read]=await db.batch([
    db.prepare(`INSERT INTO pulse_devices(id,owner,token_hash,name,type,last_seen,is_default)
      SELECT ?,?,?,?,?,?,? IN ('iphone','android') AND NOT EXISTS (
        SELECT 1 FROM pulse_devices WHERE owner=? AND (type IN ('iphone','android') OR is_default=1))
      WHERE (SELECT COUNT(*) FROM pulse_devices WHERE owner=?)<16
      ON CONFLICT(owner,token_hash) DO NOTHING`)
      .bind(crypto.randomUUID(),user,hash,name,type,now,type,user,user),
    db.prepare(`UPDATE pulse_devices SET last_seen=max(last_seen,?)
      WHERE owner=? AND token_hash=? AND name=? AND type=? RETURNING id`)
      .bind(now,user,hash,name,type)
  ])
  return read.results[0]?.id??null
}

async function setDefaultDevice(db,user,id) {
  // Do not unset the current default if the replacement has been revoked.
  const [,chosen]=await db.batch([
    db.prepare(`UPDATE pulse_devices SET is_default=0 WHERE owner=? AND is_default=1
      AND id<>? AND EXISTS (SELECT 1 FROM pulse_devices WHERE owner=? AND id=?)`)
      .bind(user,id,user,id),
    db.prepare('UPDATE pulse_devices SET is_default=1 WHERE owner=? AND id=?')
      .bind(user,id)
  ])
  return !!chosen.meta.changes
}

async function unlinkInstallation(db,user,id) {
  // Keep the original device_id on historical tasks. In particular we never
  // turn a revoked installation's queued jobs into an account-wide inbox.
  const [, ,removed]=await db.batch([
    db.prepare(`DELETE FROM pulse_alarm_receipts WHERE owner=? AND checked IS NULL
      AND task_id IN (SELECT id FROM pulse_tasks WHERE owner=? AND device_id=?)`)
      .bind(user,user,id),
    db.prepare(`UPDATE pulse_tasks SET status='dismissed',payload=''
      WHERE owner=? AND device_id=? AND status IN ('pending','received')`)
      .bind(user,id),
    db.prepare('DELETE FROM pulse_devices WHERE owner=? AND id=?').bind(user,id)
  ])
  return !!removed.meta.changes
}

// Called after the same authenticated POST + JSON + CSRF gate as /api/resolve.
// Signed-in users can revoke a lost installation from a different browser.
async function deviceAPI(path,data,db,user,now,req) {
  if(!user)return json({error:'sign-in required'},401)
  const invalid=()=>json({error:'invalid'},400)
  const conflict=()=>json({error:'conflict'},409)
  let current
  if(path==='/api/link'){
    if(!shape(data,['name','type'])||typeof data.name!=='string'||
       !pulseDeviceTypes.includes(data.type)||data.name.length>128)return invalid()
    const name=data.name.normalize('NFC').trim()
    if(!/^[\p{L}\p{N} ._-]{1,32}$/u.test(name)||!/[\p{L}\p{N}]/u.test(name))return invalid()
    const hash=await installationHash(user,req)
    if(!hash)return json({error:'device key required'},403)
    current=await linkInstallation(db,user,hash,name,data.type,now)
    if(!current)return conflict()
  }else{
    if(path==='/api/default-device'||path==='/api/unlink'){
      if(!shape(data,['id'])||typeof data.id!=='string'||!pulseDeviceID.test(data.id))return invalid()
      const edit=path==='/api/unlink'?unlinkInstallation:setDefaultDevice
      if(!await edit(db,user,data.id))return conflict()
    }else if(path!=='/api/devices'||!shape(data,[]))return invalid()
    current=await currentDevice(db,user,req,now)
  }
  const devices=await listDevices(db,user)
  return json({devices,current:devices.some(d=>d.id===current)?current:null})
}
