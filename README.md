# NeuroLocal — 免 API Key 自我學習本地 AI 聊天網站

100% 在瀏覽器端運行的 AI 聊天網站，不需要任何後端伺服器或 API Key。

## 特色
- **免 API Key**：直接從 Hugging Face 下載量化 ONNX 模型並快取於瀏覽器中。
- **WebGPU 硬體加速**：優先使用 WebGPU，不支援時自動降級至 WASM。
- **越聊越聰明（自我學習記憶庫）**：透過本地 Embedding 模型與 IndexedDB 建立長期語意記憶，自動學習對話重點與使用者偏好，並支援手動教學與強化記憶。

## 線上體驗
- [https://self-learning-ai-chat.vercel.app](https://self-learning-ai-chat.vercel.app)
