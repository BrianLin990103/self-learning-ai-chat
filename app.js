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

async function addMemoryRecord(text) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).add({ text, createdAt: Date.now() });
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

function tokenize(text) {
  const clean = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const tokens = new Map();
  for (let i = 0; i < clean.length; i++) {
    const unigram = clean[i];
    tokens.set(unigram, (tokens.get(unigram) || 0) + 1);
    if (i < clean.length - 1) {
      const bigram = clean.slice(i, i + 2);
      tokens.set(bigram, (tokens.get(bigram) || 0) + 2);
    }
  }
  return tokens;
}

function textSimilarity(a, b) {
  const mapA = tokenize(a);
  const mapB = tokenize(b);
  let dot = 0, normA = 0, normB = 0;
  for (const [k, v] of mapA) {
    normA += v * v;
    if (mapB.has(k)) dot += v * mapB.get(k);
  }
  for (const v of mapB.values()) normB += v * v;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
}

async function searchWeb(query) {
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) return '';
    const data = await res.json();
    if (!data.results || data.results.length === 0) return '';
    return data.results
      .map((r, i) => `[${i + 1}] ${r.title}: ${r.snippet}`)
      .join('\n');
  } catch {
    return '';
  }
}

const worker = new Worker('./worker.js', { type: 'module' });
const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

const modelSelect = document.getElementById('model-select');
const loadModelBtn = document.getElementById('load-model-btn');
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
const emptyChat = document.getElementById('empty-chat');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const webToggle = document.getElementById('web-toggle');
const toggleSidebar = document.getElementById('toggle-sidebar');
const sidebar = document.getElementById('sidebar');

let isReady = false;
let isGenerating = false;
let webSearchEnabled = true;
let currentBotBubble = null;
let currentBotMeta = null;
let currentUserText = '';
let chatHistory = [];

toggleSidebar?.addEventListener('click', () => {
  sidebar.classList.toggle('open');
});

webToggle?.addEventListener('click', () => {
  webSearchEnabled = !webSearchEnabled;
  webToggle.classList.toggle('active', webSearchEnabled);
});

async function refreshMemoriesUI() {
  const memories = await getAllMemories();
  memoryCountEl.textContent = memories.length;
  memoryListEl.innerHTML = '';

  for (const m of memories.slice().reverse()) {
    const item = document.createElement('div');
    item.className = 'memory-item';
    const span = document.createElement('span');
    span.textContent = m.text;
    const del = document.createElement('button');
    del.className = 'memory-del';
    del.textContent = '✕';
    del.onclick = async () => {
      await deleteMemoryRecord(m.id);
      refreshMemoriesUI();
    };
    item.append(span, del);
    memoryListEl.appendChild(item);
  }
}

async function learnFact(text) {
  if (!text.trim()) return;
  await addMemoryRecord(text.trim());
  await refreshMemoriesUI();
}

function appendMessage(role, content) {
  if (emptyChat) emptyChat.style.display = 'none';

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
  modelStatus.textContent = '連線中...';
  progressWrap.classList.remove('hidden');
  progressFill.style.width = '5%';
  progressLabel.textContent = '準備中...';

  worker.postMessage({
    type: 'init',
    payload: { modelId: modelSelect.value, isMobile },
  });
});

teachBtn.addEventListener('click', async () => {
  const text = teachInput.value.trim();
  if (!text) return;
  await learnFact(text);
  teachInput.value = '';
});

clearMemoryBtn.addEventListener('click', async () => {
  if (confirm('確定要清空記憶嗎？')) {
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
  const botMsg = appendMessage('assistant', webSearchEnabled ? '搜尋網路中...' : '');
  currentBotBubble = botMsg.bubble;
  currentBotMeta = botMsg.meta;

  const [memories, webContext] = await Promise.all([
    getAllMemories(),
    webSearchEnabled ? searchWeb(userInput) : Promise.resolve(''),
  ]);

  const retrieved = memories
    .map((m) => ({ text: m.text, score: textSimilarity(userInput, m.text) }))
    .filter((m) => m.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const memoryPrompt = retrieved.length
    ? `\n\n背景記憶：\n${retrieved.map((r) => `- ${r.text}`).join('\n')}`
    : '';

  const webPrompt = webContext
    ? `\n\n即時網路搜尋結果（請優先參考）：\n${webContext}`
    : '';

  const systemPrompt = `你是一個繁體中文 AI 助手，回答請清晰、自然且有幫助。${memoryPrompt}${webPrompt}`;

  const recentHistory = chatHistory.slice(-4);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: userInput },
  ];

  currentBotBubble.textContent = '';
  worker.postMessage({
    type: 'chat',
    payload: { messages },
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

  if (type === 'status') {
    modelStatus.textContent = data.text;
  }

  if (type === 'progress') {
    const pct = Math.round(data.progress);
    progressFill.style.width = `${pct}%`;
    const shortFile = data.file ? data.file.split('/').pop() : '';
    progressLabel.textContent = shortFile ? `${shortFile} (${pct}%)` : `${pct}%`;
  }

  if (type === 'ready') {
    isReady = true;
    loadModelBtn.disabled = false;
    loadModelBtn.textContent = '切換模型';
    modelStatus.textContent = '就緒';
    progressWrap.classList.add('hidden');
    chatInput.disabled = false;
    sendBtn.disabled = false;
    sidebar.classList.remove('open');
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
      btn.textContent = '👍';
      btn.title = '記住';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = '✓';
        await learnFact(`重點：「${currentUserText.slice(0, 40)}」→「${reply.slice(0, 100)}」`);
      };
      currentBotMeta.appendChild(btn);
    }

    if (currentUserText.length >= 12) {
      await learnFact(`「${currentUserText.slice(0, 60)}」→「${reply.slice(0, 80)}」`);
    }
  }

  if (type === 'error') {
    isGenerating = false;
    sendBtn.disabled = false;
    loadModelBtn.disabled = false;
    modelStatus.textContent = '錯誤';
    appendMessage('assistant', `錯誤：${data.message}`);
  }
};

refreshMemoriesUI();
