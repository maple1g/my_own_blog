/**
 * Tech News — 全球科技前沿资讯
 * 聚合多源 RSS → Google Translate 翻译为中文 → 卡片渲染
 * 纯前端实现，零后端依赖
 */

(function () {
  'use strict';

  // ==================== 常量 ====================
  var CACHE_KEY_NEWS = 'technews_cache_data';
  var CACHE_KEY_TS = 'technews_cache_ts';
  var CACHE_KEY_TRANS = 'technews_trans_cache_v2';
  var CACHE_TTL = 60 * 60 * 1000; // 新闻缓存 1 小时
  var PAGE_SIZE = 12;
  var TRANSLATE_DELAY = 350; // 两条翻译间隔 ms，避免 Google 限流

  // rss2json API
  var RSS2JSON_BASE = 'https://api.rss2json.com/v1/api.json?rss_url=';
  var RSS_SOURCES = [
    { id: 'hn',      name: 'Hacker News',   url: 'https://hnrss.org/frontpage',    lang: 'en' },
    { id: 'tc',      name: 'TechCrunch',     url: 'https://techcrunch.com/feed/',   lang: 'en' },
    { id: 'verge',   name: 'The Verge',      url: 'https://www.theverge.com/rss/index.xml', lang: 'en' },
    { id: 'wired',   name: 'Wired',          url: 'https://www.wired.com/feed/rss', lang: 'en' },
    { id: 'ars',     name: 'Ars Technica',   url: 'https://feeds.arstechnica.com/arstechnica/index', lang: 'en' },
    { id: 'solidot', name: 'Solidot 奇客',   url: 'https://www.solidot.org/index.rss', lang: 'zh' }
  ];

  // ==================== 工具函数 ====================
  function escapeHtml(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatTime(dateStr) {
    var d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    var now = new Date();
    var diff = now - d;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 604800000) return Math.floor(diff / 86400000) + ' 天前';
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function decodeHtmlEntities(str) {
    if (!str) return '';
    var txt = document.createElement('textarea');
    txt.innerHTML = str;
    var decoded = txt.value;
    // 额外清理常见的残留转义序列
    decoded = decoded.replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(Number(d)); });
    decoded = decoded.replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
    return decoded;
  }

  function stripHtml(html) {
    if (!html) return '';
    // 先做一遍 HTML entity 解码，防止 nested entities
    var clean = decodeHtmlEntities(html);
    var div = document.createElement('div');
    div.innerHTML = clean;
    var text = div.textContent || div.innerText || '';
    // 再做一次解码，清除 textContent 未处理的残余
    text = decodeHtmlEntities(text);
    // 规范化空白 + 裁剪
    return text.replace(/[\s\n\r]+/g, ' ').trim();
  }

  // ==================== Google Translate 翻译缓存 ====================
  function loadTransCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY_TRANS)) || {}; } catch (e) { return {}; }
  }

  function saveTransCache(cache) {
    try { localStorage.setItem(CACHE_KEY_TRANS, JSON.stringify(cache)); } catch (e) { /* quota exceeded */ }
  }

  function translateText(text, sourceLang) {
    // 中文源跳过翻译
    if (sourceLang === 'zh' || !text || text.length < 2) {
      return Promise.resolve(text);
    }
    var cache = loadTransCache();
    if (cache[text]) return Promise.resolve(cache[text]);
    return fetch(
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' +
        encodeURIComponent(text)
    )
      .then(function (resp) {
        if (!resp.ok) throw new Error('翻译失败');
        return resp.json();
      })
      .then(function (data) {
        // Google 返回格式: [[["translated","orig",...]],,"en"]
        var translated = text;
        if (Array.isArray(data) && Array.isArray(data[0])) {
          var segments = [];
          for (var i = 0; i < data[0].length; i++) {
            if (Array.isArray(data[0][i]) && data[0][i][0]) {
              segments.push(data[0][i][0]);
            }
          }
          if (segments.length > 0) translated = segments.join('');
        }
        cache[text] = translated;
        saveTransCache(cache);
        return translated;
      })
      .catch(function () {
        return text; // 失败返回英文原文
      });
  }

  // ==================== RSS 获取 ====================
  function fetchRSS(source) {
    var url = RSS2JSON_BASE + encodeURIComponent(source.url);
    return fetch(url)
      .then(function (resp) {
        if (!resp.ok) throw new Error(source.name + ' 请求失败');
        return resp.json();
      })
      .then(function (data) {
        if (data.status !== 'ok' || !data.items) return [];
        return data.items.map(function (item) {
          return {
            sourceId: source.id,
            sourceName: source.name,
            sourceLang: source.lang,
            title: stripHtml(item.title),
            summary: stripHtml(item.description || item.content || '').slice(0, 400),
            link: item.link,
            pubDate: item.pubDate
          };
        });
      })
      .catch(function (err) {
        console.warn('[TechNews] RSS 获取失败:', source.name, err.message);
        return [];
      });
  }

  function fetchAllRSS() {
    return Promise.all(RSS_SOURCES.map(fetchRSS))
      .then(function (results) {
        var all = [];
        for (var i = 0; i < results.length; i++) {
          all = all.concat(results[i]);
        }
        // 按时间倒序
        all.sort(function (a, b) {
          return new Date(b.pubDate) - new Date(a.pubDate);
        });
        // 去重（按链接）
        var seen = {};
        var unique = [];
        for (var j = 0; j < all.length; j++) {
          if (!seen[all[j].link]) {
            seen[all[j].link] = true;
            unique.push(all[j]);
          }
        }
        return unique;
      });
  }

  // ==================== 缓存管理 ====================
  function getCachedNews() {
    try {
      var ts = parseInt(localStorage.getItem(CACHE_KEY_TS), 10) || 0;
      if (Date.now() - ts > CACHE_TTL) return null;
      var data = JSON.parse(localStorage.getItem(CACHE_KEY_NEWS));
      return Array.isArray(data) ? data : null;
    } catch (e) {
      return null;
    }
  }

  function setCachedNews(list) {
    try {
      localStorage.setItem(CACHE_KEY_NEWS, JSON.stringify(list));
      localStorage.setItem(CACHE_KEY_TS, String(Date.now()));
    } catch (e) { /* quota exceeded */ }
  }

  function updateTimeDisplay() {
    var el = document.getElementById('tn-update-time');
    if (!el) return;
    var ts = parseInt(localStorage.getItem(CACHE_KEY_TS), 10) || 0;
    if (ts) {
      el.textContent = '最后更新：' + formatTime(new Date(ts).toISOString());
    } else {
      el.textContent = '暂无数据';
    }
  }

  // ==================== 渲染 ====================
  var allNews = [];
  var currentFilter = 'all';
  var displayCount = PAGE_SIZE;

  function renderNewsCard(item) {
    var sourceClass = item.sourceId;
    var isEnglish = item.translationFailed;
    var summaryClass = isEnglish ? ' tn-card-summary english' : ' tn-card-summary';
    var summaryText = escapeHtml(item.summaryTranslated || item.summary);
    var titleText = escapeHtml(item.titleTranslated || item.title);

    return '<div class="tn-card" data-source="' + item.sourceId + '">' +
      '<span class="tn-card-source ' + sourceClass + '">' + escapeHtml(item.sourceName) + '</span>' +
      '<div class="tn-card-title">' +
        '<a href="' + escapeHtml(item.link) + '" target="_blank" rel="noopener">' + titleText + '</a>' +
      '</div>' +
      '<div class="tn-card-meta">' +
        '<span>&#128339; ' + formatTime(item.pubDate) + '</span>' +
      '</div>' +
      '<div class="' + summaryClass + '">' + summaryText + '</div>' +
      '<a class="tn-card-link" href="' + escapeHtml(item.link) + '" target="_blank" rel="noopener">' +
        '阅读原文 &#8599;' +
      '</a>' +
    '</div>';
  }

  function renderNewsList() {
    var container = document.getElementById('tn-news-list');
    if (!container) return;

    var filtered = allNews;
    if (currentFilter !== 'all') {
      filtered = allNews.filter(function (item) { return item.sourceId === currentFilter; });
    }

    if (filtered.length === 0) {
      container.innerHTML = '<div class="tn-empty">暂无资讯，请点击刷新按钮获取最新内容</div>';
      document.getElementById('tn-load-more-area').style.display = 'none';
      return;
    }

    var visible = filtered.slice(0, displayCount);
    var html = '';
    for (var i = 0; i < visible.length; i++) {
      html += renderNewsCard(visible[i]);
    }
    container.innerHTML = html;

    // 控制加载更多按钮
    var loadMore = document.getElementById('tn-load-more-area');
    if (loadMore) {
      loadMore.style.display = displayCount < filtered.length ? '' : 'none';
    }
  }

  function showLoading(show) {
    var el = document.getElementById('tn-loading');
    if (el) el.style.display = show ? '' : 'none';
  }

  function showError(msg) {
    var el = document.getElementById('tn-error');
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? '' : 'none';
  }

  function setProgress(text) {
    var el = document.getElementById('tn-loading-progress');
    if (el) el.textContent = text;
  }

  // ==================== 翻译流程 ====================
  function translateAll(newsList) {
    var translatedCount = 0;
    var total = newsList.length;
    var transCache = loadTransCache();

    function processOne(index) {
      if (index >= total) {
        setProgress('翻译完成！共 ' + translatedCount + ' 条');
        setCachedNews(newsList);
        allNews = newsList;
        displayCount = PAGE_SIZE;
        renderNewsList();
        showLoading(false);
        updateTimeDisplay();
        return;
      }

      var item = newsList[index];
      setProgress('正在翻译 ' + (index + 1) + '/' + total + ' ...');

      // 中文源直接使用原文，不翻译
      if (item.sourceLang === 'zh') {
        item.titleTranslated = item.title;
        item.summaryTranslated = item.summary;
        translatedCount++;
        setTimeout(function () { processOne(index + 1); }, 50);
        return;
      }

      // 先尝试缓存
      var hadCached = false;
      if (transCache[item.title]) {
        item.titleTranslated = transCache[item.title];
        hadCached = true;
      }
      if (transCache[item.summary]) {
        item.summaryTranslated = transCache[item.summary];
        hadCached = true;
      }

      if (hadCached) {
        translatedCount++;
        setTimeout(function () { processOne(index + 1); }, 50);
        return;
      }

      // 翻译标题
      translateText(item.title, item.sourceLang).then(function (t) {
        item.titleTranslated = t;
        if (t !== item.title) {
          transCache[item.title] = t;
          saveTransCache(transCache);
        }
        // 翻译摘要
        var summary = item.summary;
        if (!summary || summary.length < 5) {
          item.summaryTranslated = summary;
          translatedCount++;
          setTimeout(function () { processOne(index + 1); }, TRANSLATE_DELAY);
          return;
        }
        return translateText(summary, item.sourceLang).then(function (s) {
          item.summaryTranslated = s;
          if (s !== summary) {
            transCache[summary] = s;
            saveTransCache(transCache);
          }
          translatedCount++;
        });
      }).catch(function () {
        item.titleTranslated = item.title;
        item.summaryTranslated = item.summary;
        item.translationFailed = true;
      }).then(function () {
        setTimeout(function () { processOne(index + 1); }, TRANSLATE_DELAY);
      });
    }

    processOne(0);
  }

  // ==================== 主流程 ====================
  function loadNews(forceRefresh) {
    showError('');

    // 不强制刷新时，先检查缓存
    if (!forceRefresh) {
      var cached = getCachedNews();
      if (cached && cached.length > 0) {
        console.log('[TechNews] 使用缓存数据，共 ' + cached.length + ' 条');
        allNews = cached;
        displayCount = PAGE_SIZE;
        renderNewsList();
        showLoading(false);
        updateTimeDisplay();
        // 如果有未翻译的，后台继续翻译
        checkMissingTranslation(cached);
        return;
      }
    }

    // 开始加载
    showLoading(true);
    setProgress('正在获取 RSS 数据...');

    fetchAllRSS()
      .then(function (news) {
        if (news.length === 0) {
          showError('无法获取资讯，请稍后重试。可能原因：网络问题或 RSS 源暂时不可用。');
          showLoading(false);
          return;
        }
        console.log('[TechNews] 获取到 ' + news.length + ' 条原始新闻');
        setProgress('已获取 ' + news.length + ' 条，开始翻译...');
        translateAll(news);
      })
      .catch(function (err) {
        console.error('[TechNews] 加载失败:', err);
        showError('加载失败：' + err.message + '。请检查网络连接后重试。');
        showLoading(false);
      });
  }

  // 检查并补充翻译缓存中缺失的项
  function checkMissingTranslation(list) {
    var transCache = loadTransCache();
    var missing = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].sourceLang === 'zh') continue; // 中文源无需翻译
      if (!transCache[list[i].title] || !transCache[list[i].summary]) {
        missing.push(i);
      }
    }
    if (missing.length === 0) return;

    var idx = 0;
    function next() {
      if (idx >= missing.length) return;
      var item = list[missing[idx]];
      idx++;
      if (!item.titleTranslated && transCache[item.title]) {
        item.titleTranslated = transCache[item.title];
      }
      if (!item.summaryTranslated && transCache[item.summary]) {
        item.summaryTranslated = transCache[item.summary];
      }
      if (!item.titleTranslated) {
        translateText(item.title, item.sourceLang).then(function (t) {
          item.titleTranslated = t;
          transCache[item.title] = t;
          saveTransCache(transCache);
        });
      }
      if (!item.summaryTranslated && item.summary) {
        translateText(item.summary, item.sourceLang).then(function (s) {
          item.summaryTranslated = s;
          transCache[item.summary] = s;
          saveTransCache(transCache);
        });
      }
      setTimeout(next, TRANSLATE_DELAY);
    }
    next();
    // 后续可能刷新渲染
    setTimeout(function () {
      setCachedNews(list);
      renderNewsList();
    }, (missing.length * TRANSLATE_DELAY) + 2000);
  }

  // ==================== 筛选 ====================
  function setFilter(sourceId) {
    currentFilter = sourceId;
    displayCount = PAGE_SIZE;
    renderNewsList();

    // 更新标签 active 状态
    var tags = document.querySelectorAll('.tn-filter-tag');
    for (var i = 0; i < tags.length; i++) {
      var ds = tags[i].getAttribute('data-source');
      if (ds === sourceId) {
        tags[i].classList.add('active');
      } else {
        tags[i].classList.remove('active');
      }
    }
  }

  function loadMore() {
    var filtered = allNews;
    if (currentFilter !== 'all') {
      filtered = allNews.filter(function (item) { return item.sourceId === currentFilter; });
    }
    displayCount = Math.min(displayCount + PAGE_SIZE, filtered.length);
    renderNewsList();
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 刷新按钮
    var refreshBtn = document.getElementById('tn-refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        loadNews(true);
      });
    }

    // 加载更多
    var loadMoreBtn = document.getElementById('tn-load-more-btn');
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', loadMore);
    }

    // 筛选标签（事件委托）
    var filterBar = document.querySelector('.tn-filter-bar');
    if (filterBar) {
      filterBar.addEventListener('click', function (e) {
        var tag = e.target.closest('.tn-filter-tag');
        if (!tag) return;
        var sourceId = tag.getAttribute('data-source');
        if (sourceId) setFilter(sourceId);
      });
    }

    // 自动刷新
    var autoRefreshCheck = document.getElementById('tn-auto-refresh');
    if (autoRefreshCheck) {
      // 恢复状态
      var savedAuto = localStorage.getItem('technews_auto_refresh') === 'true';
      autoRefreshCheck.checked = savedAuto;
      autoRefreshCheck.addEventListener('change', function () {
        localStorage.setItem('technews_auto_refresh', autoRefreshCheck.checked ? 'true' : 'false');
        if (autoRefreshCheck.checked) startAutoRefresh();
        else stopAutoRefresh();
      });
      if (savedAuto) startAutoRefresh();
    }
  }

  // 自动刷新定时器
  var autoRefreshTimer = null;

  function startAutoRefresh() {
    stopAutoRefresh();
    autoRefreshTimer = setInterval(function () {
      console.log('[TechNews] 自动刷新...');
      loadNews(true);
    }, 60 * 60 * 1000); // 每小时
  }

  function stopAutoRefresh() {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
  }

  // ==================== PJAX 兼容 ====================
  var initialized = false;

  function init() {
    if (initialized) return;
    initialized = true;
    console.log('[TechNews] Initializing...');
    bindEvents();
    updateTimeDisplay();
    loadNews(false);
  }

  function destroy() {
    initialized = false;
    stopAutoRefresh();
    allNews = [];
    displayCount = PAGE_SIZE;
    currentFilter = 'all';
  }

  // 监听 Fluid 主题 PJAX 事件
  document.addEventListener('pjax:complete', function () {
    if (document.getElementById('tn-news-list')) {
      init();
    }
  });

  document.addEventListener('pjax:send', function () {
    if (document.getElementById('tn-news-list')) {
      destroy();
    }
  });

  // 非 PJAX 场景：DOM 就绪后初始化
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      if (document.getElementById('tn-news-list')) init();
    });
  } else {
    if (document.getElementById('tn-news-list')) init();
  }
})();