import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {JSDOM} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'

// Locale is fixed at startup, just as on the phone.
if (!process.argv[2]) {
  for (const language of ['ru', 'en']) {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), language], {stdio: 'inherit'})
  }
  process.exit(0)
}

const en = process.argv[2] === 'en'
if (en) globalThis.PULSE_TEST_LANG = 'en'
const {window} = new JSDOM('<main></main>', {url: 'https://pulse.example'})
Object.assign(globalThis, {window, document: window.document, indexedDB})
const {mountMedia, mediaCommand} = await import('../www/media.js')
const {access, openDB} = await import('../www/vault.js')
const root = document.querySelector('main')
const find = selector => root.querySelector(selector)
const messages = [], shared = [], sent = [], urls = new Set()
let plays = 0, urlId = 0
const options = {back() {}, notify: msg => messages.push(msg), sendImage: async image => sent.push(image)}
Object.defineProperty(globalThis, 'navigator', {value: {share: async ({files}) => shared.push(files[0].name)}})
URL.createObjectURL = () => {
  const url = 'blob:mock-' + ++urlId
  urls.add(url)
  return url
}
URL.revokeObjectURL = url => assert.ok(urls.delete(url), 'each URL can be released only once')
Object.assign(window.HTMLMediaElement.prototype, {
  play() { this.playing = true; plays++; return Promise.resolve() },
  pause() { this.playing = false },
  load() {}
})
Object.defineProperty(window.HTMLMediaElement.prototype, 'paused', {get() { return !this.playing }})
const choose = (type, names) => {
  const input = find('input[accept="' + type + '/*"]')
  assert.ok(input)
  const files = names.map(name => new window.File(['demo'], name, {type: type + '/' + name.split('.').at(-1)}))
  Object.defineProperty(input, 'files', {value: files, configurable: true})
  input.dispatchEvent(new window.Event('change'))
}
const command = action => {
  const response = mediaCommand(action)
  assert.equal(typeof response, 'string', action)
  assert.ok(response.length > 0, action)
  assert.equal(/[А-Яа-яЁё]/.test(response), !en, response)
  return response
}

for (const kind of ['photo', 'camera', 'audio', 'video']) {
  const cleanup = mountMedia(root, kind, options)
  assert.equal(/[А-Яа-яЁё]/.test(root.textContent), !en)
  assert.equal(mediaCommand('play'), '')
  if (kind === 'camera') {
    assert.equal(root.querySelectorAll('input[capture="environment"]:not([multiple])').length, 2)
  } else {
    assert.ok(find('input[multiple]:not([capture])'))
  }
  cleanup()
}

let cleanup = mountMedia(root, 'photo', options)
choose('image', ['first.png', 'second.png'])
assert.equal(mediaCommand('next'), '')
find('.pm-pager button:last-child').click()
assert.equal(find('.pm-filename').textContent, 'second.png')
assert.equal(urls.size, 1)
assert.equal(shared.length + sent.length, 0)
cleanup()

for (const kind of ['audio','video']) {
  cleanup = mountMedia(root, kind, options)
  const ext = kind === 'audio' ? 'wav' : 'mp4'
  const names = [1,2,3].map(n => 'clip' + n + '.' + ext)
  const count = plays
  choose(kind, names)
  assert.equal(plays, count, 'selection must never start playback')
  const media = find(kind)
  assert.ok(media.controls)
  const url = media.src
  const name = () => find('.pm-filename').textContent
  assert.equal(mediaCommand('share'), '')
  assert.equal(mediaCommand('capture'), '')
  command('play')
  assert.equal(media.paused, false)
  command('pause')
  assert.equal(media.paused, true)
  command('toggle')
  assert.equal(media.paused, false)
  media.currentTime = 23
  command('forward')
  assert.equal(media.currentTime, 23, 'wait for duration')
  Object.defineProperty(media, 'duration', {value: 25})
  command('forward')
  assert.equal(media.currentTime, 25)
  command('rewind')
  assert.equal(media.currentTime, 15)
  command('restart')
  command('rewind')
  assert.equal(media.currentTime, 0)
  command('quieter')
  assert.equal(media.volume, 0.9)
  media.muted = true
  command('louder')
  assert.equal(media.volume, 1)
  assert.equal(media.muted, false)
  command('repeat')
  assert.ok(media.loop)
  assert.equal(find('[aria-pressed=true]').getAttribute('aria-label'), en ? 'Repeat one' : 'Повторять файл')
  command('repeat')
  assert.equal(media.loop, false)
  command('repeat-on')
  command('repeat-on')
  assert.equal(media.loop, true)
  command('repeat-off')
  command('repeat-off')
  assert.equal(media.loop, false)
  command('shuffle-on')
  command('shuffle-on')
  assert.equal(find('[aria-pressed=true]').getAttribute('aria-label'), en ? 'Shuffle' : 'Перемешать')
  command('shuffle-off')
  command('shuffle-off')
  assert.equal(find('[aria-pressed=true]'), null)
  assert.equal(media.src, url)
  assert.equal(media, find(kind))

  let completeFrame
  if (kind === 'video') {
    Object.defineProperties(media, {readyState: {value: 3}, videoWidth: {value: 320}, videoHeight: {value: 200}})
    window.HTMLCanvasElement.prototype.getContext = () => ({drawImage(){}})
    window.HTMLCanvasElement.prototype.toBlob = callback => { completeFrame = callback }
    find('.pm-capture button').click()
    assert.ok(media.paused)
  }
  command('next')
  assert.equal(name(), names[1])
  assert.equal(media.paused, kind === 'video')
  assert.equal(media, find(kind), 'changing tracks must keep the original player')
  assert.equal(urls.size, 1)
  assert.ok(!urls.has(url))
  if (completeFrame) {
    completeFrame(new Blob(['late frame']))
    assert.equal(find('.pm-frame'), null, 'a previous video must never replace a newer frame')
  }
  command('shuffle')
  const order = [name()]
  for (let i=0; i<2; i++) { command('next'); order.push(name()) }
  assert.deepEqual(order.slice().sort(), names)
  command('previous')
  assert.equal(name(), order[1])
  command('previous')
  assert.equal(name(), names[1])
  command('shuffle')
  command('previous')
  assert.equal(name(), names[0])
  command('previous')
  assert.equal(name(), names[2])
  command('next')
  assert.equal(name(), names[0])
  Object.defineProperty(media, 'ended', {value: true})
  media.dispatchEvent(new window.Event('ended'))
  assert.equal(name(), names[1])
  assert.equal(media.paused, false)
  assert.equal(sent.length, 0)
  assert.ok(!shared.includes(names[1]))
  find('.pm-primary').click()
  assert.equal(shared.at(-1), names[1])
  assert.equal(media.paused, true)
  Object.defineProperty(media, 'volume', {get: () => 1})
  assert.equal(mediaCommand('quieter'), '', 'hardware-only volume falls back to native controls')
  media.play = () => Promise.reject(new Error('browser requires user gesture'))
  command('play')
  await Promise.resolve()
  assert.match(messages.at(-1), en ? /Tap Play/ : /Нажмите/)
  cleanup()
  cleanup()
  assert.equal(mediaCommand('play'), '')
  assert.equal(urls.size, 0)
}

cleanup = mountMedia(root, 'audio', options)
choose('audio', ['only.wav'])
assert.match(command('shuffle'), en ? /one file/ : /один файл/)
assert.match(command('next'), en ? /one file/ : /один файл/)
cleanup()
await assert.rejects(access('short', '123456', true), en ? /passphrase/ : /Фраза/)
assert.equal(await openDB(), false)
const phrase = 'test fixture only'
const entry = {kind: 'note', value: 'sample'}
const first = await access(phrase, '123456', true)
await first.save([entry])
await assert.rejects(access(phrase, '123456', true), en ? /vault has changed/ : /Хранилище изменилось/)
await assert.rejects(access(phrase, '654321', false), en ? /Incorrect passphrase/ : /Фраза или код/)
const reopened = await access(phrase, '123456', false)
assert.deepEqual(reopened.items, [entry])
await assert.rejects(first.save([]), en ? /Close other tabs/ : /другие вкладки/)
console.log('PASS ' + process.argv[2] + ' — local player, playlists, camera, media actions, vault language and cleanup')
window.close()
