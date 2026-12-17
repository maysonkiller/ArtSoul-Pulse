// The private Site supplies owner identity. The phone never receives a session,
// an account ID or a task payload. Its only authority is one ticket + instant.
const receiptUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const receiptMS = /^[1-9][0-9]{12}$/
const receiptBytes = h => Uint8Array.from(h.match(/../g), b => parseInt(b, 16))
const receiptDenied = () => json({error:'forbidden'}, 403)
const receiptInactive = () => json({error:'inactive'}, 409)
const receiptInvalid = () => json({error:'invalid'}, 400)

async function sweepReceipts(db, now) {
  await db.prepare('DELETE FROM pulse_alarm_receipts WHERE purge<=?').bind(now).run()
}

// This is an observation at "checked", not a guarantee of ringing later.
// Keep it only until the original task expires, independent of pairing changes.
async function receiptFor(db, user, id, now) {
  return db.prepare(`SELECT r.at, r.offset_min AS "offset", r.checked
    FROM pulse_alarm_receipts r JOIN pulse_tasks t ON t.id=r.task_id AND t.owner=r.owner
    WHERE r.owner=? AND r.task_id=? AND r.checked IS NOT NULL AND r.purge>?
      AND t.status='scheduled' AND t.kind='alarm' AND t.expires>?`).bind(user, id, now, now).first()
}

async function issueAlarmTicket(db, user, {id, at}, now) {
  if (typeof id !== 'string' || !receiptUUID.test(id) || !Number.isSafeInteger(at) ||
      !receiptMS.test(String(at)) || at % 60000 || at <= now || at > now + 366*86400000)
    return receiptInvalid()
  // The write and read are serialized together. A retry of the same instant
  // cannot extend the window or invalidate a reply already on the way.
  const limit = Math.min(now + 600000, at)
  const [, read] = await db.batch([
    db.prepare(`INSERT INTO pulse_alarm_receipts(task_id,owner,ticket,at,issued,expires,purge)
      SELECT id,owner,?,?,?,min(expires,?),min(expires,?) FROM pulse_tasks
      WHERE owner=? AND id=? AND kind='alarm' AND status='received' AND expires>?
      ON CONFLICT(task_id) DO UPDATE SET ticket=excluded.ticket, at=excluded.at,
        issued=excluded.issued, expires=excluded.expires, purge=excluded.purge
      WHERE pulse_alarm_receipts.owner=excluded.owner AND checked IS NULL
        AND (pulse_alarm_receipts.at<>excluded.at OR pulse_alarm_receipts.expires<=excluded.issued)`)
      .bind(crypto.randomUUID(), at, now, limit, limit, user, id, now),
    db.prepare(`SELECT r.ticket, r.at, r.expires FROM pulse_alarm_receipts r
      JOIN pulse_tasks t ON t.id=r.task_id AND t.owner=r.owner
      WHERE r.owner=? AND r.task_id=? AND r.checked IS NULL AND r.at=? AND r.expires>?
        AND t.kind='alarm' AND t.status='received' AND t.expires>?`)
      .bind(user, id, at, now, now)
  ])
  return read.results[0] ? json(read.results[0]) : receiptInactive()
}

async function verifyAlarmProof(fields) {
  const [ticket, at, offset, checked, key, signature] = fields
  const raw = receiptBytes(key)
  const host = new URL(HOME).hostname
  const message = ['v1', host, ticket, at, offset, checked, key].join('|')
  try {
    const device = await crypto.subtle.importKey('raw', raw, {name:'ECDSA', namedCurve:'P-256'}, false, ['verify'])
    const ok = await crypto.subtle.verify({name:'ECDSA', hash:'SHA-256'}, device,
      receiptBytes(signature), new TextEncoder().encode(message))
    if (!ok) return null
    const sha = await crypto.subtle.digest('SHA-256', raw)
    return Array.from(new Uint8Array(sha), n => n.toString(16).padStart(2,'0')).join('')
  } catch {
    return null
  }
}

async function acceptAlarmProof(db, user, {proof, code}, now) {
  if (typeof proof !== 'string' || proof.length > 340 ||
      (code !== undefined && (typeof code !== 'string' || !/^[0-9a-f]{8}$/.test(code)))) return receiptInvalid()
  const fields = proof.split('.')
  const [ticket, stamp, zone, when, key, sig] = fields
  if (fields.length !== 6 || !receiptUUID.test(ticket) || !receiptMS.test(stamp) || !receiptMS.test(when) ||
      !/^(?:0|-?[1-9][0-9]{0,2})$/.test(zone) || !/^04[0-9a-f]{128}$/.test(key) ||
      !/^[0-9a-f]{128}$/.test(sig)) return receiptInvalid()
  const at = Number(stamp), checked = Number(when), offset = Number(zone)
  if (offset < -720 || offset > 840 || at % 60000) return receiptInvalid()
  if (checked >= at || checked > now + 30000) return receiptInactive()

  const row = await db.prepare(`SELECT r.task_id, r.proof_hash, t.expires AS task_expiry, k.fingerprint
    FROM pulse_alarm_receipts r JOIN pulse_tasks t ON t.id=r.task_id AND t.owner=r.owner
    LEFT JOIN pulse_alarm_keys k ON k.owner=r.owner
    WHERE r.owner=? AND r.ticket=? AND r.at=? AND r.issued<=? AND r.expires>? AND r.expires>?
      AND t.kind='alarm' AND t.expires>? AND ((t.status='received' AND r.checked IS NULL)
        OR (t.status='scheduled' AND r.checked IS NOT NULL))`)
    .bind(user, ticket, at, checked, checked, now, now).first()
  if (!row) return receiptInactive()
  const fingerprint = await verifyAlarmProof(fields)
  if (!fingerprint || (row.fingerprint && row.fingerprint !== fingerprint)) return receiptDenied()
  const proofHash = await digest(proof)
  const success = () => json({ok:true,id:row.task_id,at,offset,checked})
  if (row.proof_hash) return row.proof_hash === proofHash ? success() : receiptInactive()
  if (!row.fingerprint) {
    // The first pairing requires the owner to compare the displayed fingerprint
    // with the native dialog. The Site never returns the comparison code.
    if (code === undefined) return json({pair:true})
    if (code !== fingerprint.slice(0,8)) return receiptDenied()
  }

  // Recheck identity, task, ticket, pin and expiry in the writing transaction.
  // A concurrent edit, unpair, or different device must not resurrect a ticket.
  const live = `owner=? AND task_id=? AND ticket=? AND at=? AND checked IS NULL AND expires>?
    AND EXISTS (SELECT 1 FROM pulse_tasks WHERE owner=? AND id=? AND kind='alarm'
      AND status='received' AND expires>?)`
  const args = [user, row.task_id, ticket, at, now, user, row.task_id, now]
  const ops = []
  if (!row.fingerprint) ops.push(db.prepare(`INSERT OR IGNORE INTO pulse_alarm_keys(owner,fingerprint)
    SELECT owner,? FROM pulse_alarm_receipts WHERE ${live}`).bind(fingerprint, ...args))
  ops.push(
    db.prepare(`UPDATE pulse_alarm_receipts SET checked=?, offset_min=?, proof_hash=?, purge=?
      WHERE ${live} AND EXISTS (SELECT 1 FROM pulse_alarm_keys WHERE owner=? AND fingerprint=?)`)
      .bind(checked, offset, proofHash, row.task_expiry, ...args, user, fingerprint),
    db.prepare(`UPDATE pulse_tasks SET status='scheduled',payload=''
      WHERE owner=? AND id=? AND kind='alarm' AND status='received' AND expires>?
        AND EXISTS (SELECT 1 FROM pulse_alarm_receipts WHERE owner=? AND task_id=? AND ticket=? AND proof_hash=?)`)
      .bind(user, row.task_id, now, user, row.task_id, ticket, proofHash),
    db.prepare(`SELECT k.fingerprint, r.proof_hash, t.status FROM pulse_alarm_receipts r
      JOIN pulse_alarm_keys k ON r.owner=k.owner JOIN pulse_tasks t ON t.id=r.task_id AND t.owner=r.owner
      WHERE r.owner=? AND r.task_id=? AND r.ticket=?`)
      .bind(user, row.task_id, ticket)
  )
  const stored = (await db.batch(ops)).at(-1).results[0]
  if (stored && stored.fingerprint !== fingerprint) return receiptDenied()
  return stored?.status === 'scheduled' && stored.proof_hash === proofHash ? success() : receiptInactive()
}

async function receiptAPI(path, data, db, user, now) {
  if (!user) return json({error:'sign-in required'},401)
  if (path === '/api/ticket' && shape(data, ['id','at'])) return issueAlarmTicket(db,user,data,now)
  if (path === '/api/receipt' && (shape(data,['proof']) || shape(data,['proof','code'])))
    return acceptAlarmProof(db,user,data,now)
  if (path === '/api/unpair' && shape(data,[])) {
    await db.batch([
      db.prepare('DELETE FROM pulse_alarm_keys WHERE owner=?').bind(user),
      db.prepare('DELETE FROM pulse_alarm_receipts WHERE owner=? AND checked IS NULL').bind(user)
    ])
    return json({ok:true})
  }
  return receiptInvalid()
}
