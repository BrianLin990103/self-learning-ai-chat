import { pipeline, TextStreamer } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

let generator = null;
let extractor = null;

async function detectDevice() {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    } catch (_) {}
  }
  return 'wasm';
}

self.onmessage = async (event) => {
  const { type, payload } = event.data;

  if (type === 'init') {
    try {
      const device = await detectDevice();
      self.postMessage({ type: 'device', device });

      const modelId = payload.modelId;
      const progressCallback = (info) => {
        if (info.status === 'progress') {
          self.postMessage({
            type: 'progress',
            file: info.file,
            progress: info.progress ?? 0,
          });
        }
      };

      extractor = await pipeline(
        'feature-extraction',
        'mixedbread-ai/mxbai-embed-xsmall-v1',
        { device, progress_callback: progressCallback }
      );

      generator = await pipeline('text-generation', modelId, {
        device,
        dtype: device === 'webgpu' ? 'q4f16' : 'q4',
        progress_callback: progressCallback,
      });

      self.postMessage({ type: 'ready', modelId });
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  }

  if (type === 'embed') {
    try {
      if (!extractor) throw new Error('Embedding 模型尚未載入');
      const output = await extractor(payload.text, { pooling: 'mean', normalize: true });
      self.postMessage({
        type: 'embedded',
        id: payload.id,
        text: payload.text,
        vector: Array.from(output.data),
      });
    } catch (err) {
      self.postMessage({ type: 'error', message: err?.message || String(err) });
    }
  }

  if (type === 'chat') {
    try {
      if (!generator || !extractor) throw new Error('模型尚未載入');

      const queryOut = await extractor(payload.userInput, { pooling: 'mean', normalize: true });
      const queryVec = Array.from(queryOut.data);

      self.postMessage({ type: 'query_vector', vector: queryVec });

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
