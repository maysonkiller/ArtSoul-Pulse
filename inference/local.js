import { Wllama } from '@wllama/wllama/src/wllama.ts'
import { checkEnvironmentCompatible } from '@wllama/wllama/src/utils.ts'
import wasm from '@wllama/wllama/esm/single-thread/wllama.wasm'

const context = 1024
const reply = 128
const noop = () => {}
const cancelled = () => new DOMException('Остановлено.', 'AbortError')

async function validate(file) {
  if (!(file instanceof File) || !/\.gguf$/i.test(file.name) || file.size < 24)
    throw Error('Выберите один файл модели .gguf.')
  if (file.size > 512 * 1024 ** 2)
    throw Error('Выберите модель размером до 512 МиБ.')
  const header = new DataView(await file.slice(0, 24).arrayBuffer())
  if (header.getUint32(0) !== 0x47475546 || ![2, 3].includes(header.getUint32(4, true))
      || !header.getBigUint64(8, true) || !header.getBigUint64(16, true))
    throw Error('Некорректный файл GGUF. Нужна модель версии 2 или 3.')
  if (typeof Worker !== 'function' || typeof file.stream !== 'function')
    throw Error('Обновите браузер или Android System WebView.')
  try { await checkEnvironmentCompatible() }
  catch { throw Error('Нужен браузер с поддержкой WebAssembly SIMD и обработки исключений.') }
}

// Pass only a File returned by the native chooser. The application receives
// text, never an engine, executable command or handle to the selected file.
export async function loadGGUF(file, { signal } = {}) {
  if (signal?.aborted) throw cancelled()
  await validate(file)
  if (signal?.aborted) throw cancelled()

  const url = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
  let engine
  let pending
  let closed = false

  // wllama 2.3.7's exit() queues a request behind an in-flight decode or load.
  // Stop its dedicated worker immediately on lock, abort, timeout or teardown.
  async function destroy(reason = cancelled()) {
    if (closed) return
    closed = true
    engine?.proxy?.worker?.terminate()
    engine = null
    pending?.(reason)
  }

  async function run(signal, work) {
    if (closed) throw Error('Откройте модель заново.')
    if (pending) throw Error('Подождите окончания текущего ответа.')
    if (signal?.aborted) throw cancelled()
    const stop = () => destroy()
    const timer = setTimeout(() => destroy(Error('Время ожидания истекло. Выберите меньшую модель.')), 120000)
    signal?.addEventListener('abort', stop, { once: true })
    try {
      const interruption = new Promise((_, reject) => { pending = reject })
      return await Promise.race([interruption, work()])
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      pending = null
    }
  }

  try {
    engine = new Wllama({ 'single-thread/wllama.wasm': url }, {
      suppressNativeLog: true,
      logger: { debug: noop, log: noop, warn: noop, error: () => destroy(Error('Браузер остановил модель.')) }
    })
    await run(signal, async () => {
      try {
        await engine.loadModel([file], { n_threads: 1, n_ctx: context, n_batch: 64 })
      } catch {
        throw Error('Не удалось открыть GGUF. Проверьте модель и свободную память.')
      }
    })
  } catch (error) {
    await destroy()
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }

  async function prompt(text, { signal, onText } = {}) {
    if (typeof text !== 'string' || !text.trim()) throw Error('Введите вопрос.')
    if (text.length > 8192) throw Error('Сократите запрос.')
    return run(signal, async () => {
      const input = engine.getChatTemplate()
        ? await engine.formatChat([{ role: 'user', content: text }], true)
        : text
      const count = (await engine.tokenize(input, true)).length
      if (count + reply + 2 > context) throw Error('Сократите запрос для этой модели.')
      const answer = await engine.createCompletion(input, {
        useCache: false, nPredict: reply, abortSignal: signal,
        sampling: { temp: 0.3, top_p: 0.9 },
        onNewToken: (_token, _piece, current) => {
          if (!closed && !signal?.aborted) onText?.(current)
        }
      })
      return answer.trim()
    })
  }
  return { prompt, destroy }
}
