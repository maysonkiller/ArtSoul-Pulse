import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {watchNetwork} from '../www/netwatch.js'

// Manually advanced timers and synthetic network events only.
const settle = () => new Promise(resolve => setImmediate(resolve))
function setup(t, {check = () => true, hidden = false, onLine = true, signal = true, interval} = {}) {
  const host = new EventTarget()
  const doc = host.document = Object.assign(new EventTarget(), {hidden})
  const connection = signal ? new EventTarget() : undefined
  host.navigator = {connection, onLine}
  const timers = new Map()
  let next = 0, calls = 0, invalidations = 0
  host.setInterval = (fn, delay) => {
    const id = next++
    timers.set(id, {fn, delay})
    return id
  }
  host.clearInterval = id => timers.delete(id)
  const cleanup = watchNetwork({
    host, interval, check: () => check(++calls), invalidate: () => { invalidations++ }
  })
  t.after(cleanup)
  function detached() {
    assert.equal(timers.size, 0)
    for (const type of ['online','offline','pagehide','pageshow'])
      assert.equal(getEventListeners(host, type).length, 0)
    assert.equal(getEventListeners(doc, 'visibilitychange').length, 0)
    if (connection) assert.equal(getEventListeners(connection, 'change').length, 0)
  }
  return {
    cleanup, detached, timers,
    counts: () => [calls, invalidations],
    event: type => host.dispatchEvent(new Event(type)),
    change: () => connection.dispatchEvent(new Event('change')),
    hide(value) {
      doc.hidden = value
      doc.dispatchEvent(new Event('visibilitychange'))
    },
    tick(delay = 60000) {
      assert.equal(timers.size, 1)
      const {fn, delay: actual} = timers.values().next().value
      assert.equal(actual, delay)
      return fn()
    }
  }
}

test('polls every minute only in the foreground and rechecks on network and page return', async t => {
  const w = setup(t)
  w.event('pageshow')
  assert.deepEqual(w.counts(), [0,0])
  await w.tick()
  w.event('online')
  await settle()
  w.change()
  await settle()
  assert.deepEqual(w.counts(), [3,0])
  w.hide(true)
  w.change()
  w.event('online')
  assert.equal(w.timers.size, 0)
  assert.deepEqual(w.counts(), [3,0])
  w.hide(false)
  await settle()
  w.event('pagehide')
  assert.equal(w.timers.size, 0)
  w.event('pageshow')
  await settle()
  assert.deepEqual(w.counts(), [5,0])
  await w.tick()
  w.cleanup()
  w.cleanup()
  w.detached()
  assert.deepEqual(w.counts(), [6,0])
})

test('a hidden page waits for return and works without the Connection API', async t => {
  const w = setup(t, {hidden:true, signal:false, interval:2500})
  assert.equal(w.timers.size, 0)
  w.hide(false)
  assert.deepEqual(w.counts(), [1,0])
  await settle()
  await w.tick(2500)
  assert.deepEqual(w.counts(), [2,0])
})

test('events during a successful check are coalesced into a fresh, serial check', async t => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const w = setup(t, {check: n => n === 1 ? first.promise : second.promise})
  const request = w.tick()
  w.change()
  w.hide(true)
  w.hide(false)
  w.event('online')
  assert.deepEqual(w.counts(), [1,0])
  first.resolve(true)
  await settle()
  assert.deepEqual(w.counts(), [2,0])
  w.change()
  second.resolve(false)
  await request
  w.detached()
  assert.deepEqual(w.counts(), [2,1])
})

test('errors and non-boolean success are terminal, including a synchronous throw', async t => {
  for (const check of [() => false, () => undefined, () => 'true',
    () => { throw Error('local test') }, async () => { throw Error('async test') }]) {
    const w = setup(t, {check})
    await w.tick()
    w.detached()
    w.event('offline')
    w.change()
    assert.deepEqual(w.counts(), [1,1])
  }
})

test('offline always invalidates once, even hidden, and a late failure cannot repeat it', async t => {
  const pending = Promise.withResolvers()
  const w = setup(t, {check: () => pending.promise})
  const request = w.tick()
  w.hide(true)
  w.event('offline')
  w.detached()
  assert.deepEqual(w.counts(), [1,1])
  w.event('offline')
  pending.reject(Error('late'))
  await request
  assert.deepEqual(w.counts(), [1,1])
})

test('cleanup cancels queued rechecks and prevents late results from locking another session', async t => {
  for (const result of [true,false]) {
    const pending = Promise.withResolvers()
    const w = setup(t, {check: () => pending.promise})
    const request = w.tick()
    w.change()
    w.cleanup()
    w.detached()
    pending.resolve(result)
    await request
    w.event('offline')
    assert.deepEqual(w.counts(), [1,0])
  }
})

test('an offline start closes only an active session after setup returns', async t => {
  const active = setup(t, {onLine:false})
  const disposed = setup(t, {onLine:false})
  disposed.cleanup()
  await settle()
  active.detached()
  disposed.detached()
  assert.deepEqual(active.counts(), [0,1])
  assert.deepEqual(disposed.counts(), [0,0])
})
