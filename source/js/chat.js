/**
 * AI Chat Plugin — 前端交互脚本
 * 面板开关、消息发送、SSE 流式渲染
 */
(function () {
  'use strict';

  // ========== API 配置 ==========
  // 本地开发时用 '/api/chat'（需 npx hexo server 代理），
  // Vercel 部署后自动走同域 /api/chat
  const API_URL = '/api/chat';

  // ========== DOM 结构 ==========
  // 此脚本在所有页面注入，需确保只创建一次
  if (document.getElementById('ai-chat-panel')) return;

  // 遮罩层
  const overlay = document.createElement('div');
  overlay.id = 'ai-chat-overlay';
  document.body.appendChild(overlay);

  // 面板
  const panel = document.createElement('div');
  panel.id = 'ai-chat-panel';
  panel.innerHTML = `
    <div id="ai-chat-header">
      <span class="title"><span class="dot"></span>AI 助手</span>
      <button id="ai-chat-close" title="关闭">✕</button>
    </div>
    <div id="ai-chat-messages">
      <div class="ai-chat-welcome">
        <span class="icon">🤖</span>
        <p>你好！我是渢中意技术博客的 AI 助手。</p>
        <p>可以问我关于信号完整性、电源完整性的问题，或让我推荐相关文章~</p>
      </div>
    </div>
    <div id="ai-chat-input-area">
      <textarea id="ai-chat-input" placeholder="输入消息，按 Enter 发送..." rows="1"></textarea>
      <button id="ai-chat-send" title="发送">➤</button>
    </div>
  `;
  document.body.appendChild(panel);

  // 触发按钮
  const trigger = document.createElement('button');
  trigger.id = 'ai-chat-trigger';
  trigger.innerHTML = '💬';
  trigger.title = 'AI 助手';
  document.body.appendChild(trigger);

  // ========== 元素引用 ==========
  const messagesEl = document.getElementById('ai-chat-messages');
  const inputEl = document.getElementById('ai-chat-input');
  const sendBtn = document.getElementById('ai-chat-send');
  const closeBtn = document.getElementById('ai-chat-close');

  // ========== 状态 ==========
  let isOpen = false;
  let isLoading = false;
  /** @type {{ role: string; content: string }[]} */
  let history = [];
  let streamAbortController = null;

  // ========== 打开 / 关闭 ==========
  function openPanel() {
    isOpen = true;
    overlay.classList.add('active');
    panel.classList.add('active');
    trigger.style.display = 'none';
    document.body.style.overflow = 'hidden';
    setTimeout(() => inputEl.focus(), 400);
  }

  function closePanel() {
    isOpen = false;
    overlay.classList.remove('active');
    panel.classList.remove('active');
    trigger.style.display = 'flex';
    document.body.style.overflow = '';
    // 关闭时中断正在进行中的流式请求
    if (streamAbortController) {
      streamAbortController.abort();
      streamAbortController = null;
    }
  }

  trigger.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);
  overlay.addEventListener('click', closePanel);

  // ESC 关闭
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen) {
      closePanel();
    }
  });

  // ========== 滚动到底部 ==========
  function scrollToBottom() {
    requestAnimationFrame(() => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  // ========== 清除欢迎消息 ==========
  function clearWelcome() {
    const welcome = messagesEl.querySelector('.ai-chat-welcome');
    if (welcome) welcome.remove();
  }

  // ========== 添加消息气泡 ==========
  /**
   * @param {'user' | 'assistant'} role
   * @param {string} content
   * @returns {HTMLElement} 消息元素
   */
  function appendMessage(role, content) {
    clearWelcome();
    const div = document.createElement('div');
    div.className = 'ai-msg ' + role;
    div.textContent = content;
    messagesEl.appendChild(div);
    scrollToBottom();
    return div;
  }

  // ========== 显示加载动画 ==========
  function appendTyping() {
    clearWelcome();
    const div = document.createElement('div');
    div.className = 'ai-msg assistant';
    div.innerHTML = '<span class="typing-dots"><span></span><span></span><span></span></span>';
    messagesEl.appendChild(div);
    scrollToBottom();
    return div;
  }

  // ========== 显示错误 ==========
  function showError(msg) {
    const div = document.createElement('div');
    div.className = 'ai-chat-error';
    div.textContent = '❌ ' + msg;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  // ========== 发送消息 ==========
  async function sendMessage() {
    const text = inputEl.value.trim();
    if (!text || isLoading) return;

    inputEl.value = '';
    inputEl.style.height = 'auto';

    // 添加用户消息
    appendMessage('user', text);
    history.push({ role: 'user', content: text });

    // 显示加载动画
    const typingEl = appendTyping();
    isLoading = true;
    sendBtn.disabled = true;
    inputEl.disabled = true;

    // 创建 AbortController 用于中断
    streamAbortController = new AbortController();

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: history.slice(0, -1) }),
        signal: streamAbortController.signal,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ error: '请求失败' }));
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      // 移除加载动画
      typingEl.remove();

      // 创建 AI 消息气泡
      const aiMsgEl = document.createElement('div');
      aiMsgEl.className = 'ai-msg assistant';
      messagesEl.appendChild(aiMsgEl);
      scrollToBottom();

      // ========== SSE 流式读取 ==========
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6).trim();
            if (data === '[DONE]') continue;
            try {
              const parsed = JSON.parse(data);
              if (parsed.content) {
                fullContent += parsed.content;
                // 渲染 Markdown 链接为 HTML
                aiMsgEl.innerHTML = renderContent(fullContent);
                scrollToBottom();
              }
            } catch {
              // 跳过无法解析的帧
            }
          }
        }
      }

      // 处理 buffer 中的剩余数据
      if (buffer.startsWith('data: ')) {
        const data = buffer.slice(6).trim();
        if (data !== '[DONE]') {
          try {
            const parsed = JSON.parse(data);
            if (parsed.content) {
              fullContent += parsed.content;
              aiMsgEl.innerHTML = renderContent(fullContent);
            }
          } catch { /* ignore */ }
        }
      }

      // 空响应处理
      if (!fullContent) {
        aiMsgEl.textContent = '抱歉，我暂时无法回答这个问题。';
      }

      history.push({ role: 'assistant', content: fullContent || '抱歉，我暂时无法回答这个问题。' });
    } catch (err) {
      typingEl.remove();
      if (err.name !== 'AbortError') {
        showError(err.message || '网络异常，请稍后重试');
      }
    } finally {
      isLoading = false;
      sendBtn.disabled = false;
      inputEl.disabled = false;
      streamAbortController = null;
      inputEl.focus();
    }
  }

  // ========== 内容渲染（链接解析） ==========
  function renderContent(text) {
    // 转义 HTML
    let html = text
      .replace(/&/g, '&')
      .replace(/</g, '<')
      .replace(/>/g, '>')
      .replace(/\n/g, '<br>');

    // Markdown 链接: [text](url)
    html = html.replace(
      /\[([^\]]+)]\(([^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>'
    );

    // 裸 URL（http/https 开头）
    html = html.replace(
      /(https?:\/\/[^\s<>"]+)/g,
      '<a href="$1" target="_blank" rel="noopener">$1</a>'
    );

    return html;
  }

  // ========== 事件绑定 ==========
  sendBtn.addEventListener('click', sendMessage);

  // Enter 发送，Shift+Enter 换行
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  // 输入框自动调整高度
  inputEl.addEventListener('input', function () {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 120) + 'px';
  });
})();