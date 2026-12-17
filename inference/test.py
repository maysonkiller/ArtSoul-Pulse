"""Offline smoke test. Generate a one-layer, constant-logit Llama in RAM."""
import math
import os
import shutil
import struct
from pathlib import Path
from playwright.sync_api import sync_playwright

def fixture():
    def u32(n): return struct.pack('<I', n)
    def u64(n): return struct.pack('<Q', n)
    def string(s):
        data = s.encode()
        return u64(len(data)) + data
    def array(t, values, encode):
        return u32(9) + u32(t) + u64(len(values)) + b''.join(map(encode, values))
    def pad(data): return data + bytes(-len(data) % 32)
    tokens = ['<unk>', '<s>', '</s>'] + ['<0x%02X>' % n for n in range(256)] + ['X', '▁']
    info = {
        'general.architecture': u32(8) + string('llama'),
        'llama.context_length': u32(4) + u32(1024),
        'llama.embedding_length': u32(4) + u32(32),
        'llama.block_count': u32(4) + u32(1),
        'llama.feed_forward_length': u32(4) + u32(64),
        'llama.attention.head_count': u32(4) + u32(2),
        'llama.attention.layer_norm_rms_epsilon': u32(6) + struct.pack('<f', 1e-5),
        'tokenizer.ggml.model': u32(8) + string('llama'),
        'tokenizer.ggml.tokens': array(8, tokens, string),
        'tokenizer.ggml.scores': array(6, [0] * len(tokens), u32),
        'tokenizer.ggml.token_type': array(5, [2,3,3] + [6]*256 + [1,1], u32),
        'tokenizer.chat_template': u32(8) + string('chatml')
    }
    tensors = {
        'token_embd.weight': (32, len(tokens)),
        'output.weight': (32, len(tokens)),
        'output_norm.weight': (32,),
        'blk.0.attn_norm.weight': (32,),
        'blk.0.attn_q.weight': (32,32),
        'blk.0.attn_k.weight': (32,32),
        'blk.0.attn_v.weight': (32,32),
        'blk.0.attn_output.weight': (32,32),
        'blk.0.ffn_norm.weight': (32,),
        'blk.0.ffn_gate.weight': (32,64),
        'blk.0.ffn_down.weight': (64,32),
        'blk.0.ffn_up.weight': (32,64)
    }
    header = b'GGUF' + u32(3) + u64(len(tensors)) + u64(len(info))
    header += b''.join(string(k) + v for k,v in info.items())
    data = b''
    for key, dims in tensors.items():
        header += string(key) + u32(len(dims)) + b''.join(map(u64,dims)) + u32(0) + u64(len(data))
        values = [float(key == 'token_embd.weight' or len(dims) == 1)] * math.prod(dims)
        if key == 'output.weight':
            values[259 * 32:260 * 32] = [10.0] * 32
        data += pad(struct.pack('<%df' % len(values), *values))
    return pad(header) + data

page_html = """<!doctype html><meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; connect-src blob:">
<input type=file accept=".gguf">"""
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME') or shutil.which('chromium'))
    page = browser.new_page()
    unexpected = []
    def serve(route):
        if route.request.url == 'https://pulse.test/':
            route.fulfill(content_type='text/html', body=page_html)
        elif route.request.url == 'https://pulse.test/gguf.js':
            route.fulfill(content_type='text/javascript', body=Path('dist/gguf.js').read_bytes())
        else:
            unexpected.append(route.request.url)
            route.abort()
    page.context.route('**/*', serve)
    page.on('pageerror', lambda e: print('Page error', e))
    page.on('console', lambda m: print(m.type, m.text[:160]))
    page.goto('https://pulse.test/')
    page.evaluate("async () => { window.api = await import('./gguf.js') }")
    page.context.set_offline(True)
    page.set_input_files('input', {'name': 'small.gguf', 'mimeType': 'application/octet-stream', 'buffer': fixture()})
    page.evaluate("""async () => {
      const file = document.querySelector('input').files[0]
      const reject = async (fn, error) => {
        try { await fn() } catch (e) { if (error.test(e.message)) return; throw e }
        throw Error('Expected failure')
      }
      await reject(() => api.loadGGUF('https://invalid.test/x.gguf'), /файл/)
      await reject(() => api.loadGGUF(new File([new Uint8Array(24)], 'invalid.gguf')), /GGUF/)
      const model = await api.loadGGUF(file)
      await reject(() => model.prompt('a'.repeat(1024)), /Сократите/)
      let progress = ''
      const result = await model.prompt('Hello', { onText: text => progress = text })
      if (result !== 'X'.repeat(128) || progress !== result) throw Error('Unexpected tokens')
      const abort = new AbortController()
      await reject(() => model.prompt('Hi', { signal: abort.signal, onText: () => abort.abort() }), /Остановлено/)
      await model.destroy()
      await model.destroy()
      await reject(() => model.prompt('Hi'), /заново/)
      const second = await api.loadGGUF(file)
      await second.destroy()
    }""")
    if model_path := os.getenv("PULSE_TEST_GGUF"):
        page.set_input_files('input', str(Path(model_path).resolve()))
        print(page.evaluate("""async () => {
          const model = await api.loadGGUF(document.querySelector('input').files[0])
          const answer = await model.prompt("Ответь одним словом. Как называется столица Франции?")
          await model.destroy()
          if (!answer) throw Error('Empty generation')
          return answer
        }"""))
    assert not unexpected, unexpected
    assert not page.evaluate('localStorage.length || sessionStorage.length')
    browser.close()
    print('OK · real single-thread WASM decode, offline, 128 tokens, cancellation, reload')
