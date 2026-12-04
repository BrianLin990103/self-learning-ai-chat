const DB_NAME = 'self_learning_ai_db';
const STORE_NAME = 'memories';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllMemories() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function addMemoryRecord(text, vector) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).add({ text, vector, createdAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteMemoryRecord(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearAllMemories() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
}

const worker = new Worker('./worker.js', { type: 'module' });

const modelSelect = document.getElementById('model-select');
const loadModelBtn = document.getElementById('load-model-btn');
const deviceBadge = document.getElementById('device-badge');
const modelStatus = document.getElementById('model-status');
const progressWrap = document.getElementById('progress-wrap');
const progressFill = document.getElementById('progress-fill');
const progressLabel = document.getElementById('progress-label');
const memoryCountEl = document.getElementById('memory-count');
const memoryListEl = document.getElementById('memory-list');
const teachInput = document.getElementById('teach-input');
const teachBtn = document.getElementById('teach-btn');
const clearMemoryBtn = document.getElementById('clear-memory-btn');
const messagesEl = document.getElementById('messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const toggleSidebar = document.getElementById('toggle-sidebar');
const sidebar = document.getElementById('sidebar');

let isReady = false;
let isGenerating = false;
let currentBotBubble = null;
let currentBotMeta = null;
let currentUserText = '';
let chatHistory = [];
let pendingEmbedCallbacks = new Map();
let embedCounter = 0;

if ('gpu' in navigator) {
  deviceBadge.textContent = '支援 WebGPU 加速';
} else {
  deviceBadge.textContent = 'WASM 模式';
}

toggleSidebar?.addEventListener('click', () => {
  sidebar.classList.toggle('open');
});

async function refreshMemoriesUI() {
  const memories = await getAllMemories();
  memoryCountEl.textContent = memories.length;
  memoryListEl.innerHTML = '';

  if (memories.length === 0) {
    memoryListEl.innerHTML = '<div class="empty-memory">尚無記憶。開始聊天後，AI 會自動從對話中學習你的偏好與知識！</div>';
    return;
  }

  for (const m of memories.slice().reverse()) {
    const item = document.createElement('div');
    item.className = 'memory-item';
    const span = document.createElement('span');
    span.textContent = m.text;
    const del = document.createElement('button');
    del.className = 'memory-del';
    del.textContent = '✕';
    del.title = '刪除此記憶';
    del.onclick = async () => {
      await deleteMemoryRecord(m.id);
      refreshMemoriesUI();
    };
    item.append(span, del);
    memoryListEl.appendChild(item);
  }
}

function requestEmbedding(text) {
  return new Promise((resolve) => {
    const id = ++embedCounter;
    pendingEmbedCallbacks.set(id, resolve);
    worker.postMessage({ type: 'embed', payload: { id, text } });
  });
}

async function learnFact(text) {
  if (!isReady || !text.trim()) return;
  const vector = await requestEmbedding(text.trim());
  await addMemoryRecord(text.trim(), vector);
  await refreshMemoriesUI();
}

function appendMessage(role, content) {
  const wrapper = document.createElement('div');
  wrapper.className = `msg ${role}`;
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.textContent = content;
  wrapper.appendChild(bubble);

  let meta = null;
  if (role === 'assistant') {
    meta = document.createElement('div');
    meta.className = 'msg-meta';
    wrapper.appendChild(meta);
  }

  messagesEl.appendChild(wrapper);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return { bubble, meta };
}

loadModelBtn.addEventListener('click', () => {
  isReady = false;
  loadModelBtn.disabled = true;
  modelStatus.textContent = '下載中...';
  progressWrap.classList.remove('hidden');
  progressFill.style.width = '5%';
  progressLabel.textContent = '正在連線至 Hugging Face...';

  worker.postMessage({
    type: 'init',
    payload: { modelId: modelSelect.value },
  });
});

teachBtn.addEventListener('click', async () => {
  const text = teachInput.value.trim();
  if (!text) return;
  if (!isReady) {
    alert('請先下載並啟動本地模型，才能將文字轉為語意記憶向量！');
    return;
  }
  teachBtn.disabled = true;
  await learnFact(text);
  teachInput.value = '';
  teachBtn.disabled = false;
});

clearMemoryBtn.addEventListener('click', async () => {
  if (confirm('確定要清空所有已學習的記憶嗎？')) {
    await clearAllMemories();
    refreshMemoriesUI();
  }
});

chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const userInput = chatInput.value.trim();
  if (!userInput || !isReady || isGenerating) return;

  isGenerating = true;
  currentUserText = userInput;
  chatInput.value = '';
  sendBtn.disabled = true;

  appendMessage('user', userInput);
  const botMsg = appendMessage('assistant', '思考與檢索記憶中...');
  currentBotBubble = botMsg.bubble;
  currentBotMeta = botMsg.meta;

  const memories = await getAllMemories();
  let retrieved = [];
  if (memories.length > 0) {
    const qVec = await requestEmbedding(userInput);
    retrieved = memories
      .map((m) => ({ text: m.text, score: cosineSimilarity(qVec, m.vector) }))
      .filter((m) => m.score > 0.42)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  const memoryPrompt = retrieved.length
    ? `\n\n以下是你從過去對話中學到的相關記憶，請優先參考：\n${retrieved.map((r) => `- ${r.text}`).join('\n')}`
    : '';

  const systemPrompt = `你是一個運行在瀏覽器本地端、會越聊越聰明的繁體中文 AI 助手。回答請清晰、自然且有幫助。${memoryPrompt}`;

  const recentHistory = chatHistory.slice(-6);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: userInput },
  ];

  if (retrieved.length > 0) {
    currentBotMeta.textContent = `已套用 ${retrieved.length} 條歷史記憶`;
  }

  currentBotBubble.textContent = '';
  worker.postMessage({
    type: 'chat',
    payload: { userInput, messages },
  });
});

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

worker.onmessage = async (event) => {
  const { type, ...data } = event.data;

  if (type === 'device') {
    deviceBadge.textContent = data.device === 'webgpu' ? 'WebGPU 硬體加速' : 'WASM 模式';
  }

  if (type === 'progress') {
    const pct = Math.round(data.progress);
    progressFill.style.width = `${pct}%`;
    progressLabel.textContent = `下載 ${data.file} (${pct}%)`;
  }

  if (type === 'ready') {
    isReady = true;
    loadModelBtn.disabled = false;
    loadModelBtn.textContent = '重新載入模型';
    modelStatus.textContent = '已就緒';
    progressWrap.classList.add('hidden');
    chatInput.disabled = false;
    chatInput.placeholder = '輸入訊息（按 Enter 送出，Shift+Enter 換行）...';
    sendBtn.disabled = false;
  }

  if (type === 'embedded') {
    const cb = pendingEmbedCallbacks.get(data.id);
    if (cb) {
      pendingEmbedCallbacks.delete(data.id);
      cb(data.vector);
    }
  }

  if (type === 'token' && currentBotBubble) {
    currentBotBubble.textContent += data.token;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  if (type === 'done') {
    isGenerating = false;
    sendBtn.disabled = false;
    const reply = data.reply || currentBotBubble?.textContent || '';

    chatHistory.push({ role: 'user', content: currentUserText });
    chatHistory.push({ role: 'assistant', content: reply });

    if (currentBotMeta) {
      const btn = document.createElement('button');
      btn.className = 'remember-btn';
      btn.textContent = '👍 強化記憶這段對話';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = '已強化記憶 ✓';
        await learnFact(`重點知識：關於「${currentUserText.slice(0, 40)}」，正確回答重點是「${reply.slice(0, 100)}」`);
      };
      currentBotMeta.appendChild(btn);
    }

    if (currentUserText.length >= 12) {
      await learnFact(`使用者曾問及：「${currentUserText.slice(0, 60)}」，AI 結論：「${reply.slice(0, 80)}」`);
    }
  }

  if (type === 'error') {
    isGenerating = false;
    sendBtn.disabled = false;
    loadModelBtn.disabled = false;
    modelStatus.textContent = '發生錯誤';
    appendMessage('assistant', `⚠️ 錯誤：${data.message}`);
  }
};

refreshMemoriesUI();
