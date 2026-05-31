/**
 * IELTS Toolbox — 翻译 · 词典 · 语音 · 生词本
 * 纯前端实现，零后端依赖
 */

(function () {
  'use strict';

  // ==================== 生词本 ====================
  var STORAGE_KEY = 'ielts_vocab_book';

  function loadVocab() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function saveVocab(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function addWord(word, translation, extra) {
    var list = loadVocab();
    if (list.some(function (item) { return item.word === word; })) return false;
    list.push({
      word: word,
      translation: translation,
      phonetic: extra.phonetic || '',
      partOfSpeech: extra.partOfSpeech || '',
      addedAt: new Date().toISOString(),
      mastered: false
    });
    saveVocab(list);
    return true;
  }

  function removeWord(word) {
    var list = loadVocab().filter(function (item) { return item.word !== word; });
    saveVocab(list);
    renderVocabList();
  }

  function toggleMastered(word) {
    var list = loadVocab();
    var item = list.find(function (it) { return it.word === word; });
    if (item) {
      item.mastered = !item.mastered;
      saveVocab(list);
    }
    renderVocabList();
  }

  function exportVocab() {
    var list = loadVocab();
    var blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'ielts_vocab_' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  // ==================== TTS 语音 ====================
  function speak(text, lang) {
    if (!text) return;
    // Chrome bug workaround: speechSynthesis 首次调用可能静默失败
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.cancel();
    // 部分浏览器需要短暂延迟让 cancel 生效
    setTimeout(function () {
      var utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang;
      utter.rate = 0.85;
      utter.pitch = 1;
      // 错误处理：部分浏览器/文本可能导致 speak 失败
      utter.onerror = function (e) {
        console.warn('[IELTS] Speech error:', e.error, text);
      };
      window.speechSynthesis.speak(utter);
    }, 50);
  }

  function speakWord() {
    var word = document.getElementById('ielts-input').value.trim();
    if (!word) return;
    var lang = document.getElementById('ielts-from').value;
    speak(word, lang === 'zh-CN' ? 'zh-CN' : 'en-US');
  }

  function speakText(text, lang) {
    if (!text) return;
    speak(text, lang);
  }

  function speakAllVocab() {
    var list = loadVocab();
    if (list.length === 0) {
      alert('生词本为空');
      return;
    }
    var idx = 0;
    function next() {
      if (idx >= list.length) return;
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(list[idx].word);
      utter.lang = 'en-US';
      utter.rate = 0.75;
      utter.onend = function () {
        idx++;
        if (idx < list.length) {
          setTimeout(next, 300);
        }
      };
      window.speechSynthesis.speak(utter);
    }
    next();
  }

  // ==================== MyMemory 翻译 ====================
  function translateMyMemory(text, from, to) {
    var langPair = from + '|' + to;
    return fetch(
      'https://api.mymemory.translated.net/get?q=' +
        encodeURIComponent(text) +
        '&langpair=' +
        encodeURIComponent(langPair)
    ).then(function (resp) {
      if (!resp.ok) throw new Error('翻译请求失败');
      return resp.json();
    }).then(function (data) {
      var matches = (data.matches || [])
        .filter(function (m) { return m.translation && m.translation.trim(); })
        .sort(function (a, b) { return (b.match || 0) - (a.match || 0); });

      var seen = {};
      var unique = [];
      for (var i = 0; i < matches.length; i++) {
        var t = matches[i].translation.trim();
        if (!seen[t]) {
          seen[t] = true;
          unique.push({ translation: t, quality: matches[i].quality || matches[i].match || 0 });
        }
      }
      return unique.length > 0 ? unique : [{ translation: '未找到翻译', quality: 0 }];
    });
  }

  // ==================== Free Dictionary API ====================
  function lookupDictionary(word) {
    return fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word))
      .then(function (resp) {
        if (!resp.ok) return null;
        return resp.json();
      })
      .then(function (data) {
        if (!Array.isArray(data) || data.length === 0) return null;
        var entry = data[0];
        var phonetic = entry.phonetic || (entry.phonetics && entry.phonetics[0] && entry.phonetics[0].text) || '';
        var result = { phonetic: phonetic, meanings: [], synonyms: [], antonyms: [], examples: [] };

        var meanings = entry.meanings || [];
        for (var i = 0; i < meanings.length; i++) {
          var meaning = meanings[i];
          result.meanings.push({
            partOfSpeech: meaning.partOfSpeech,
            definitions: (meaning.definitions || []).slice(0, 3).map(function (d) { return d.definition; })
          });
          var syns = meaning.synonyms || [];
          for (var j = 0; j < syns.length; j++) {
            if (result.synonyms.indexOf(syns[j]) === -1) result.synonyms.push(syns[j]);
          }
          var ants = meaning.antonyms || [];
          for (var k = 0; k < ants.length; k++) {
            if (result.antonyms.indexOf(ants[k]) === -1) result.antonyms.push(ants[k]);
          }
          var defs = meaning.definitions || [];
          for (var m = 0; m < defs.length; m++) {
            if (defs[m].example && result.examples.indexOf(defs[m].example) === -1) {
              result.examples.push(defs[m].example);
            }
          }
        }
        return result;
      })
      .catch(function () {
        return null;
      });
  }

  // ==================== UI 渲染 ====================
  function showLoading(id, show) {
    var el = document.getElementById(id);
    if (el) el.style.display = show ? 'block' : 'none';
  }

  function stars(q) {
    if (q >= 80) return '\u2605\u2605\u2605\u2605\u2605';
    if (q >= 60) return '\u2605\u2605\u2605\u2605\u2606';
    if (q >= 40) return '\u2605\u2605\u2605\u2606\u2606';
    if (q >= 20) return '\u2605\u2605\u2606\u2606\u2606';
    return '\u2605\u2606\u2606\u2606\u2606';
  }

  function renderTranslation(matches, from, to) {
    var container = document.getElementById('ielts-trans-result');
    if (!container) return;

    // 清空容器
    container.innerHTML = '';

    var title = document.createElement('div');
    title.className = 'ielts-section-title';
    title.textContent = '翻译结果';
    container.appendChild(title);

    var listWrap = document.createElement('div');
    listWrap.className = 'ielts-trans-list';

    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      var pct = Math.round(m.quality * 100);
      var item = document.createElement('div');
      item.className = 'ielts-trans-item';

      var textSpan = document.createElement('span');
      textSpan.className = 'ielts-trans-text';
      textSpan.textContent = m.translation;

      var qualitySpan = document.createElement('span');
      qualitySpan.className = 'ielts-trans-quality';
      qualitySpan.textContent = stars(pct) + ' (' + pct + '%)';

      item.appendChild(textSpan);
      item.appendChild(qualitySpan);
      listWrap.appendChild(item);
    }
    container.appendChild(listWrap);

    // 朗读按钮（动态绑定，无 XSS 风险）
    if (matches.length > 0) {
      var speakBtn = document.createElement('button');
      speakBtn.className = 'ielts-btn ielts-btn-sm';
      speakBtn.textContent = '朗读';
      (function (text, lang) {
        speakBtn.addEventListener('click', function () {
          speak(text, lang === 'zh-CN' ? 'zh-CN' : 'en-US');
        });
      })(matches[0].translation, to);
      container.appendChild(speakBtn);
    }
  }

  function renderDictionary(dict) {
    var container = document.getElementById('ielts-dict-result');
    if (!container) return;

    container.innerHTML = '';

    if (!dict) return;

    var title = document.createElement('div');
    title.className = 'ielts-section-title';
    title.textContent = '词典释义';
    container.appendChild(title);

    if (dict.phonetic) {
      var phoneticDiv = document.createElement('div');
      phoneticDiv.className = 'ielts-phonetic';
      phoneticDiv.innerHTML = '音标: <strong>' + escapeHtml(dict.phonetic) + '</strong>';
      container.appendChild(phoneticDiv);
    }

    for (var i = 0; i < dict.meanings.length; i++) {
      var meaning = dict.meanings[i];

      var posDiv = document.createElement('div');
      posDiv.className = 'ielts-pos';
      var em = document.createElement('em');
      em.textContent = meaning.partOfSpeech;
      posDiv.appendChild(em);
      container.appendChild(posDiv);

      var ul = document.createElement('ul');
      ul.className = 'ielts-def-list';
      for (var j = 0; j < meaning.definitions.length; j++) {
        var li = document.createElement('li');
        li.textContent = meaning.definitions[j];
        ul.appendChild(li);
      }
      container.appendChild(ul);
    }

    if (dict.synonyms.length > 0) {
      var synDiv = document.createElement('div');
      synDiv.className = 'ielts-meta';
      synDiv.innerHTML = '<strong>同义词:</strong> ' + escapeHtml(dict.synonyms.slice(0, 8).join(', '));
      container.appendChild(synDiv);
    }
    if (dict.antonyms.length > 0) {
      var antDiv = document.createElement('div');
      antDiv.className = 'ielts-meta';
      antDiv.innerHTML = '<strong>反义词:</strong> ' + escapeHtml(dict.antonyms.slice(0, 8).join(', '));
      container.appendChild(antDiv);
    }
    if (dict.examples.length > 0) {
      var exDiv = document.createElement('div');
      exDiv.className = 'ielts-meta';
      exDiv.innerHTML = '<strong>例句:</strong> "' + escapeHtml(dict.examples[0]) + '"';
      container.appendChild(exDiv);
    }
  }

  function showAddWordBtn(word, topTranslation) {
    var container = document.getElementById('ielts-add-btn-area');
    if (!container) return;

    container.innerHTML = '';

    var phoneticEl = document.querySelector('.ielts-phonetic strong');
    var posEl = document.querySelector('.ielts-pos em');
    var phonetic = phoneticEl ? phoneticEl.textContent : '';
    var pos = posEl ? posEl.textContent : '';

    var btn = document.createElement('button');
    btn.className = 'ielts-btn ielts-btn-primary';
    btn.textContent = '加入生词本';
    (function (w, t, p, po) {
      btn.addEventListener('click', function () {
        var success = addWord(w, t, { phonetic: p, partOfSpeech: po });
        if (success) {
          renderVocabList();
          alert('已加入生词本: ' + w);
        } else {
          alert('该单词已在生词本中');
        }
      });
    })(word, topTranslation, phonetic, pos);
    container.appendChild(btn);
  }

  // ==================== 主流程 ====================
  function doTranslate() {
    var inputEl = document.getElementById('ielts-input');
    if (!inputEl) return;
    var word = inputEl.value.trim();
    if (!word) {
      alert('请输入单词或句子');
      return;
    }

    var from = document.getElementById('ielts-from').value;
    var to = document.getElementById('ielts-to').value;

    showLoading('ielts-loading', true);
    document.getElementById('ielts-trans-result').innerHTML = '';
    document.getElementById('ielts-dict-result').innerHTML = '';
    document.getElementById('ielts-add-btn-area').innerHTML = '';

    // 翻译
    translateMyMemory(word, from, to)
      .then(function (matches) {
        renderTranslation(matches, from, to);
        var topTrans = matches.length > 0 ? matches[0].translation : '';

        // 词典（仅英译中时查英文词典）
        if (from === 'en') {
          return lookupDictionary(word).then(function (dict) {
            renderDictionary(dict);
            showAddWordBtn(word, topTrans);
          });
        } else {
          if (topTrans) {
            return lookupDictionary(topTrans).then(function (dict) {
              renderDictionary(dict);
              showAddWordBtn(topTrans, word);
            });
          }
        }
      })
      .catch(function (err) {
        document.getElementById('ielts-trans-result').innerHTML =
          '<div class="ielts-error">翻译失败: ' + escapeHtml(err.message || '网络错误') + '</div>';
      })
      .then(function () {
        showLoading('ielts-loading', false);
      });
  }

  // ==================== 生词本渲染 ====================
  function renderVocabList() {
    var container = document.getElementById('ielts-vocab-list');
    if (!container) return;

    var list = loadVocab();
    container.innerHTML = '';

    if (list.length === 0) {
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'ielts-empty';
      emptyDiv.textContent = '生词本为空，翻译单词后点击"加入生词本"即可添加';
      container.appendChild(emptyDiv);
      updateVocabCount();
      return;
    }

    var wrap = document.createElement('div');
    wrap.className = 'ielts-vocab-table-wrap';

    var table = document.createElement('table');
    table.className = 'ielts-vocab-table';

    // thead
    var thead = document.createElement('thead');
    var headerRow = document.createElement('tr');
    ['#', '单词', '翻译', '词性', '添加日期', '操作'].forEach(function (text) {
      var th = document.createElement('th');
      th.textContent = text;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // tbody
    var tbody = document.createElement('tbody');
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var date = item.addedAt ? item.addedAt.slice(0, 10) : '-';
      var masteredClass = item.mastered ? 'ielts-mastered' : '';
      var tr = document.createElement('tr');
      if (masteredClass) tr.className = masteredClass;

      // #
      var tdIdx = document.createElement('td');
      tdIdx.textContent = i + 1;
      tr.appendChild(tdIdx);

      // 单词 + 音标
      var tdWord = document.createElement('td');
      var strongW = document.createElement('strong');
      strongW.textContent = item.word;
      tdWord.appendChild(strongW);
      if (item.phonetic) {
        var small = document.createElement('small');
        small.textContent = ' ' + item.phonetic;
        tdWord.appendChild(small);
      }
      tr.appendChild(tdWord);

      // 翻译
      var tdTrans = document.createElement('td');
      tdTrans.textContent = item.translation;
      tr.appendChild(tdTrans);

      // 词性
      var tdPos = document.createElement('td');
      tdPos.textContent = item.partOfSpeech || '-';
      tr.appendChild(tdPos);

      // 日期
      var tdDate = document.createElement('td');
      tdDate.textContent = date;
      tr.appendChild(tdDate);

      // 操作
      var tdActions = document.createElement('td');
      tdActions.className = 'ielts-vocab-actions';

      // 朗读按钮
      var speakBtn = document.createElement('button');
      speakBtn.className = 'ielts-btn ielts-btn-xs';
      speakBtn.title = '朗读';
      speakBtn.textContent = '\ud83d\udd0a';
      (function (w) {
        speakBtn.addEventListener('click', function () {
          speak(w, 'en-US');
        });
      })(item.word);
      tdActions.appendChild(speakBtn);
      tdActions.appendChild(document.createTextNode(' '));

      // 已掌握按钮
      var masterBtn = document.createElement('button');
      masterBtn.className = 'ielts-btn ielts-btn-xs';
      masterBtn.title = item.mastered ? '标记未掌握' : '标记已掌握';
      masterBtn.textContent = item.mastered ? '\u2705' : '\u2611';
      (function (w) {
        masterBtn.addEventListener('click', function () {
          toggleMastered(w);
        });
      })(item.word);
      tdActions.appendChild(masterBtn);
      tdActions.appendChild(document.createTextNode(' '));

      // 删除按钮
      var delBtn = document.createElement('button');
      delBtn.className = 'ielts-btn ielts-btn-xs ielts-btn-danger';
      delBtn.title = '删除';
      delBtn.textContent = '\u274c';
      (function (w) {
        delBtn.addEventListener('click', function () {
          removeWord(w);
        });
      })(item.word);
      tdActions.appendChild(delBtn);

      tr.appendChild(tdActions);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    container.appendChild(wrap);

    updateVocabCount();
  }

  function updateVocabCount() {
    var el = document.getElementById('ielts-vocab-count');
    if (!el) return;
    var list = loadVocab();
    var mastered = list.filter(function (item) { return item.mastered; }).length;
    el.textContent = list.length + ' 个单词（已掌握 ' + mastered + ' 个）';
  }

  // ==================== 工具函数 ====================
  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ==================== 绑定全局 ====================
  window.IELTS = {
    doTranslate: doTranslate,
    speakWord: speakWord,
    speakText: speakText,
    speakAllVocab: speakAllVocab,
    addWord: addWord,
    removeWord: removeWord,
    toggleMastered: toggleMastered,
    exportVocab: exportVocab,
    renderVocabList: renderVocabList
  };

  // ==================== 初始化 ====================
  var initialized = false;

  function initIELTS() {
    if (initialized) return;
    initialized = true;
    console.log('[IELTS] Initializing...');
    renderVocabList();

    // 键盘事件：Enter 翻译
    var input = document.getElementById('ielts-input');
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          doTranslate();
        }
      });
    } else {
      console.warn('[IELTS] #ielts-input not found');
    }

    // 翻译按钮
    var btn = document.getElementById('ielts-translate-btn');
    if (btn) {
      btn.addEventListener('click', doTranslate);
      console.log('[IELTS] Translate button bound');
    } else {
      console.warn('[IELTS] #ielts-translate-btn not found');
    }

    // 朗读输入按钮
    var speakBtn = document.getElementById('ielts-speak-input-btn');
    if (speakBtn) {
      speakBtn.addEventListener('click', speakWord);
    }

    // 朗读全部生词
    var speakAllBtn = document.getElementById('ielts-speak-all-btn');
    if (speakAllBtn) {
      speakAllBtn.addEventListener('click', speakAllVocab);
    }

    // 导出
    var exportBtn = document.getElementById('ielts-export-btn');
    if (exportBtn) {
      exportBtn.addEventListener('click', exportVocab);
    }

    console.log('[IELTS] Initialization complete');
  }

  // 由于 skip_render 后页面通过 Fluid layout 渲染，HTML 不会经过 Markdown，
  // 但 JS 仍需确保在 DOM 就绪后初始化。
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initIELTS);
  } else {
    initIELTS();
  }

  // PJAX 兼容：Fluid 主题使用 PJAX 时，内容替换后需要重新初始化
  document.addEventListener('pjax:complete', function () {
    console.log('[IELTS] PJAX complete, re-initializing...');
    initialized = false;
    initIELTS();
  });
})();