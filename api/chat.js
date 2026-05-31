import fs from 'fs';
import path from 'path';

/**
 * 从 public/posts.json 加载博客文章索引（Vercel 构建时由 chat-injector 生成）
 */
function loadPostsIndex() {
  const postsPath = path.join(process.cwd(), 'public', 'posts.json');
  try {
    if (fs.existsSync(postsPath)) {
      return JSON.parse(fs.readFileSync(postsPath, 'utf-8'));
    }
  } catch (e) {
    console.error('[Chat API] Failed to load posts.json:', e.message);
  }
  return [];
}

/**
 * Vercel Serverless Function — AI Chat Proxy
 * 将用户消息 + 博客索引转发到 DeepSeek API，流式返回。
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { message, history = [] } = req.body;
  if (!message) {
    res.status(400).json({ error: 'Missing "message"' });
    return;
  }

  // ---------- 博客索引（从构建产物 public/posts.json 读取）----------
  const postsIndex = loadPostsIndex();

  const systemPrompt = `你是"渢中意的技术博客"的AI助手。博主是傅哲源，博客专注于信号完整性（SI）与电源完整性（PI）技术分享。

以下是该博客的所有文章索引（含标题、摘要、标签、链接）：
${JSON.stringify(postsIndex, null, 2)}

请遵守以下规则：
1. 用户提问时，先根据索引判断是否与博客内容相关：
   - 如果相关 → 推荐相关文章，并附上链接（格式：${req.headers.host ? `https://${req.headers.host}` : 'http://8.140.231.110'}/p/{abbrlink}/）
   - 如果不相关 → 可以自由回答，但也鼓励用户浏览博客
2. 回答简洁友好，推荐不超过3篇文章。
3. 使用中文回答。
4. 如果用户问"你是谁"或类似问题，介绍自己是该博客的AI助手。`;

  // ---------- 构造消息 ----------
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: message },
  ];

  // ---------- 调用 DeepSeek API ----------
  try {
    const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages,
        stream: true,
        max_tokens: 2048,
        temperature: 0.7,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      res.status(response.status).json({ error: errText });
      return;
    } 
  
    // ---------- 流式传输 SSE ----------
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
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
          if (data === '[DONE]') {
            res.write('data: [DONE]\n\n');
            continue;
          }
          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              res.write(`data: ${JSON.stringify({ content })}\n\n`);
            }
          } catch {
            // 跳过无法解析的行
          }
        }
      }
    }
    res.end();
  } catch (err) {
    res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
