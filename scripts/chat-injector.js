'use strict';
  
const fs = require('fs');
const path = require('path');
  
// ========== 读取资源文件（启动时加载，避免重复读取） ==========
let cssContent = '';
let jsContent = '';

hexo.extend.filter.register('before_generate', function () {
  try {
    cssContent = fs.readFileSync(
      path.join(hexo.base_dir, 'source', 'css', 'chat.css'),
      'utf-8'
    );
    jsContent = fs.readFileSync(
      path.join(hexo.base_dir, 'source', 'js', 'chat.js'),
      'utf-8'
    );
    hexo.log.info('[Chat Plugin] Loaded chat.css and chat.js.');
  } catch (err) {
    hexo.log.error('[Chat Plugin] Failed to load chat resources:', err.message);
  }
});

// ========== 1. 生成博客文章索引 JSON ==========
hexo.extend.filter.register('after_generate', function () {
  const posts = hexo.locals.get('posts');
  if (!posts || !posts.length) {
    return;
  }

  const postsIndex = posts.map((post) => ({
    title: post.title || '',
    excerpt: (post.excerpt || '').replace(/<[^>]+>/g, '').substring(0, 200),
    tags: (post.tags || []).map((t) => t.name),
    categories: (post.categories || []).map((c) => c.name),
    abbrlink: post.abbrlink || post.slug || '',
    link: `/p/${post.abbrlink || post.slug || ''}/`,
    date: post.date ? post.date.format('YYYY-MM-DD') : '',
  }));

  const publicDir = path.join(hexo.base_dir, 'public');
  fs.mkdirSync(publicDir, { recursive: true });
  fs.writeFileSync(
    path.join(publicDir, 'posts.json'),
    JSON.stringify(postsIndex, null, 2),
    'utf-8'
  );

  hexo.log.info(`[Chat Plugin] Generated posts.json with ${postsIndex.length} articles.`);
});

// ========== 2. 利用 after_render:html 注入 chat UI 到每个 HTML ==========
hexo.extend.filter.register('after_render:html', function (html, data) {
  if (!cssContent && !jsContent) return html;

  // 注入 CSS 到 </head> 前（检查 id 避免重复注入）
  if (!html.includes('id="ai-chat-css"')) {
    html = html.replace(
      '</head>',
      `  <!-- AI-CHAT-CSS-START -->\n  <style id="ai-chat-css">\n${cssContent}\n  </style>\n  <!-- AI-CHAT-CSS-END -->\n</head>`
    );
  }

  // 注入 JS 到 </body> 前（检查 id 避免重复注入）
  if (!html.includes('id="ai-chat-js"')) {
    html = html.replace(
      '</body>',
      `  <!-- AI-CHAT-JS-START -->\n  <script id="ai-chat-js">\n${jsContent}\n  </script>\n  <!-- AI-CHAT-JS-END -->\n</body>`
    );
  }

  return html;
});
