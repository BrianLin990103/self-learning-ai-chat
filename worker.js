import { pipeline, TextStreamer, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

env.allowLocalModels = false;

let generator = null;

async function canUseWebGPU(isMobile) {
  if (isMobile) return false;
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return true;
    } catch (_) {}
  }
  return false;
}

async function loadGeneratorWithFallback(modelId, isMobile, progressCallback) {
  const tryWebGPU = await canUseWebGPU(isMobile);

  if (tryWebGPU) {
    try {
      self.postMessage({ type: 'status', text: '下載中 (WebGPU)...' });
      return await pipeline('text-generation', modelId, {
        device: 'webgpu',
        dtype: 'q4f16',
        progress_callback: progressCallback,
      });
    } catch (e) {
      self.postMessage({ type: 'status', text: '切換至相容模式...' });
    }
  }

  self.postMessage({ type: 'status', text: '下載中...' });
  return await pipeline('text-generation', modelId, {
    device: 'wasm',
    dtype: 'q4',
    progress_callback: progressCallback,
  });
}

self.onmessage = async (event) => {
  const { type, payload } = event.data;

  if (type === 'init') {
    try {
      const { modelId, isMobile } = payload;
      const progressCallback = (info) => {
        if (info.status === 'progress') {
          self.postMessage({
            type: 'progress',
            file: info.file || '',
            progress: info.progress ?? 0,
          });
        } else if (info.status === 'done') {
          self.postMessage({ type: 'status', text: '初始化中...' });
        }
      };

      generator = await loadGeneratorWithFallback(modelId, isMobile, progressCallback);
      self.postMessage({ type: 'ready', modelId });
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  }

  if (type === 'chat') {
    try {
      if (!generator) throw new Error('模型尚未載入');

      const { messages } = payload;
      const streamer = new TextStreamer(generator.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (token) => {
          self.postMessage({ type: 'token', token });
        },
      });

      const result = await generator(messages, {
        max_new_tokens: 512,
        do_sample: true,
        temperature: 0.7,
        top_p: 0.9,
        streamer,
      });

      const reply = result[0]?.generated_text?.at(-1)?.content || '';
      self.postMessage({ type: 'done', reply });
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  }
};
