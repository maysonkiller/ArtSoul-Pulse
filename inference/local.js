import { Wllama } from '@wllama/wllama/src/wllama.ts'
import { checkEnvironmentCompatible } from '@wllama/wllama/src/utils.ts'
import wasm from '@wllama/wllama/esm/single-thread/wllama.wasm'

const context = 1024
const reply = 128
const noop = () => {}

async function validate(file, t) {
  if (!(file instanceof File) || !/\.gguf$/i.test(file.name) || file.size < 24)
    throw Error(t('Выберите один файл модели .gguf.', 'Choose a single .gguf model file.'))
  if (file.size > 512 * 1024 ** 2)
    throw Error(t('Выберите модель размером до 512 МиБ.', 'Choose a model no larger than 512 MiB.'))
  const header = new DataView(await file.slice(0, 24).arrayBuffer())
  if (header.getUint32(0) !== 0x47475546 || ![2, 3].includes(header.getUint32(4, true))
      || !header.getBigUint64(8, true) || !header.getBigUint64(16, true))
    throw Error(t('Некорректный файл GGUF. Нужна модель версии 2 или 3.', 'Invalid GGUF file. Choose a version 2 or 3 model.'))
  if (typeof Worker !== 'function' || typeof file.stream !== 'function')
    throw Error(t('Обновите браузер или Android System WebView.', 'Update your browser or Android System WebView.'))
  try { await checkEnvironmentCompatible() }
  catch { throw Error(t('Нужен браузер с поддержкой WebAssembly SIMD и обработки исключений.', 'Your browser must support WebAssembly SIMD and exception handling.')) }
}

// Pass only a File returned by the native chooser. The application receives
// text, never an engine, executable command or handle to the selected file.
export async function loadGGUF(file, { signal, lang = 'ru' } = {}) {
  const t = (ru, en) => lang === 'en' ? en : ru
  const cancelled = () => new DOMException(t('Остановлено.', 'Stopped.'), 'AbortError')
  if (signal?.aborted) throw cancelled()
  await validate(file, t)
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
    if (closed) throw Error(t('Откройте модель заново.', 'Open the model again.'))
    if (pending) throw Error(t('Подождите окончания текущего ответа.', 'Wait for the current response to finish.'))
    if (signal?.aborted) throw cancelled()
    const stop = () => destroy()
    const timer = setTimeout(() => destroy(Error(t('Время ожидания истекло. Выберите меньшую модель.', 'The model timed out. Choose a smaller model.'))), 120000)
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
      logger: { debug: noop, log: noop, warn: noop, error: () => destroy(Error(t('Браузер остановил модель.', 'The browser stopped the model.'))) }
    })
    await run(signal, async () => {
      try {
        await engine.loadModel([file], { n_threads: 1, n_ctx: context, n_batch: 64 })
      } catch {
        throw Error(t('Не удалось открыть GGUF. Проверьте модель и свободную память.', 'Could not open the GGUF file. Check the model and available memory.'))
      }
    })
  } catch (error) {
    await destroy()
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }

  async function prompt(text, { signal, onText } = {}) {
    if (typeof text !== 'string' || !text.trim()) throw Error(t('Введите вопрос.', 'Enter a question.'))
    if (text.length > 8192) throw Error(t('Сократите запрос.', 'Shorten your prompt.'))
    return run(signal, async () => {
      const input = engine.getChatTemplate()
        ? await engine.formatChat([{ role: 'user', content: text }], true)
        : text
      const count = (await engine.tokenize(input, true)).length
      if (count + reply + 2 > context) throw Error(t('Сократите запрос для этой модели.', 'Shorten the prompt for this model.'))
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
