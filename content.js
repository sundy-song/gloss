/**
 * content.js — 找到英文文本块，请求翻译，把中文插到原文下方（双语）。
 *
 * 设计要点：
 *  - 不改写原文节点。「仅中文」只在视觉上藏起原文，译文仍是独立节点。
 *  - 以「块级归属元素」为单位翻译，保证一段原文对应一段中文，语序不乱。
 *  - 动态内容用 MutationObserver 增量处理；失败不阻塞页面。
 */
(function () {
  'use strict';

  const T = window.DSBTText;
  const TERMS = window.DSBTTerms;
  if (!T) {
    console.warn('[DSBT] lib/text.js 未加载，双语翻译已停用');
    return;
  }
  if (window.__dsbtLoaded) return;
  window.__dsbtLoaded = true;

  const SETTINGS_KEY = 'dsbt:settings';
  const SITES_KEY = 'dsbt:sites';
  const DEFAULTS = {
    enabled: false,
    autoRun: true,
    mode: 'bilingual',
    lang: 'zh',
    learn: true,
    shadow: false,
    engine: 'auto',
    apiBase: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    zhScale: 1
  };

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD', 'META', 'LINK',
    'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'OPTGROUP',
    'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'TT',
    'SVG', 'CANVAS', 'IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'MATH'
  ]);

  /** 这些元素即使 display 是 inline 也当作「界面控件」，单独成块翻译 */
  const CONTROL_TAGS = new Set(['BUTTON', 'A', 'LABEL', 'SUMMARY', 'LEGEND', 'TH', 'CAPTION']);

  const BLOCK_DISPLAYS = new Set([
    'block', 'list-item', 'table-cell', 'table-caption', 'flow-root', 'flex', 'grid'
  ]);

  /** 译文插入位置：追加到元素内部（避免破坏表格/列表结构） */
  const APPEND_INSIDE = new Set(['TD', 'TH', 'LI', 'DT', 'DD']);

  const BATCH_SIZE = 10;
  const SCAN_LIMIT = 400;

  const state = {
    settings: Object.assign({}, DEFAULTS),
    // 读到「这个网站是否记住开启」之前保持关闭，避免未记住的页面先发出请求。
    enabled: false,
    mode: 'bilingual',
    lang: 'zh',
    running: false,
    stats: { done: 0, inline: 0, failed: 0 },
    needsGesture: false,
    lastError: '',
    lastEngine: '',
    pairs: [],
    fullPage: false,
    pendingFull: false
  };

  const appliedOwners = new Set();
  const displayCache = new WeakMap();
  const queuedOwners = new Set();
  const inflightOwners = new Set();
  let queue = [];
  let moreWork = false;
  let generation = 0;
  let scanTimer = 0;
  let hudHost = null;
  let hudTimer = 0;
  let hudHideTimer = 0;

  /* ------------------------------------------------------------------ */
  /* 样式 / 元素形态判断                                                  */
  /* ------------------------------------------------------------------ */

  function displayOf(el) {
    let d = displayCache.get(el);
    if (d) return d;
    let display = '';
    try {
      display = getComputedStyle(el).display || '';
    } catch (e) {
      display = '';
    }
    displayCache.set(el, display);
    return display;
  }

  function isBlockish(el) {
    return BLOCK_DISPLAYS.has(displayOf(el));
  }

  function isControl(el) {
    if (!CONTROL_TAGS.has(el.tagName)) return false;
    if (el.hasAttribute('role')) return true;
    return displayOf(el) !== 'inline';
  }

  const SKIP_REGION_SELECTOR = 'header,nav,footer,aside,[role="banner"],[role="navigation"],[role="contentinfo"],[role="complementary"]';

  function isButtonEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'BUTTON') return true;
    return (el.getAttribute('role') || '').toLowerCase() === 'button';
  }

  function inSkippedRegion(el) {
    if (!el || !el.closest) return false;
    return !!el.closest(SKIP_REGION_SELECTOR);
  }

  function ancestorChain(el) {
    const out = [];
    let node = el && el.parentElement;
    let depth = 0;
    while (node && depth < 48) {
      out.push({ tag: node.tagName, role: node.getAttribute('role') || '' });
      node = node.parentElement;
      depth += 1;
    }
    return out;
  }

  function currentSiteKey() {
    return T.siteKeyFromLocation ? T.siteKeyFromLocation(location) : '';
  }

  function isOwner(el) {
    return isControl(el) || isBlockish(el);
  }

  function findOwner(start) {
    let el = start;
    let depth = 0;
    while (el && depth < 60) {
      if (el === document.body || el === document.documentElement) return null;
      if (SKIP_TAGS.has(el.tagName)) return null;
      if (isOwner(el)) return el;
      el = el.parentElement;
      depth += 1;
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* 收集待翻译的文本块                                                  */
  /* ------------------------------------------------------------------ */

  function ownTextNodes(owner) {
    const nodes = [];
    const walk = (parent) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === 3) {
          if (child.nodeValue && child.nodeValue.trim()) nodes.push(child);
          continue;
        }
        if (child.nodeType !== 1) continue;
        if (child === owner) continue;
        if (SKIP_TAGS.has(child.tagName)) continue;
        if (isButtonEl(child) || inSkippedRegion(child)) continue;
        if (child.hasAttribute('data-dsbt-block') || child.hasAttribute('data-dsbt-inline')) continue;
        if (isBlockish(child) || isControl(child)) continue;
        walk(child);
      }
    };
    walk(owner);
    return nodes;
  }

  function inReadBand(el) {
    if (state.fullPage) return true;
    let rect;
    try {
      rect = el.getBoundingClientRect();
    } catch (e) {
      return false;
    }
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;
    const vh = window.innerHeight || 800;
    return rect.bottom >= -vh && rect.top <= vh * 2;
  }

  function forEachRoot(fn) {
    const seen = new Set();
    const visit = (root) => {
      if (!root || seen.has(root)) return;
      seen.add(root);
      fn(root);
      if (!root.querySelectorAll) return;
      root.querySelectorAll('*').forEach((el) => {
        if (el.id === 'dsbt-hud-host') return;
        if (el.shadowRoot) visit(el.shadowRoot);
      });
    };
    visit(document);
  }

  function queryAllDeep(selector) {
    const out = [];
    forEachRoot((root) => {
      if (!root.querySelectorAll) return;
      root.querySelectorAll(selector).forEach((el) => out.push(el));
    });
    return out;
  }

  function observeOpenShadows(root) {
    if (state.settings.shadow !== true || !root || !root.querySelectorAll) return;
    root.querySelectorAll('*').forEach((el) => {
      if (el.id === 'dsbt-hud-host') return;
      const shadow = el.shadowRoot;
      if (!shadow || shadow.__dsbtObserved) return;
      try {
        observer.observe(shadow, { childList: true, subtree: true });
        shadow.__dsbtObserved = true;
      } catch (e) {
        /* 封闭的 Shadow DOM 从外面拿不到 shadowRoot */
      }
      observeOpenShadows(shadow);
    });
  }

  function collectJobs(root) {
    const owners = new Map();
    let accepted = 0;
    let capped = false;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (accepted > SCAN_LIMIT * 8) {
          capped = true;
          return NodeFilter.FILTER_REJECT;
        }
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
        if (inSkippedRegion(parent) || isButtonEl(parent)) return NodeFilter.FILTER_REJECT;
        if (parent.closest && parent.closest('button,[role="button"]')) return NodeFilter.FILTER_REJECT;
        if (parent.closest('[data-dsbt-block],[data-dsbt-inline],[data-dsbt-terms],[data-dsbt-note-card],[contenteditable="true"],[contenteditable=""]')) {
          return NodeFilter.FILTER_REJECT;
        }
        const text = node.nodeValue;
        if (!text || !text.trim()) return NodeFilter.FILTER_REJECT;
        if (!T.isTranslatable(text, state.lang, { minLength: 2 })) return NodeFilter.FILTER_REJECT;
        if (T.shouldSkip(text)) return NodeFilter.FILTER_REJECT;

        const owner = findOwner(parent);
        if (!owner) return NodeFilter.FILTER_REJECT;
        if (appliedOwners.has(owner) || queuedOwners.has(owner) || inflightOwners.has(owner)) {
          return NodeFilter.FILTER_REJECT;
        }
        accepted += 1;
        if (!owners.has(owner)) owners.set(owner, []);
        owners.get(owner).push(node);
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let n = walker.nextNode();
    while (n) n = walker.nextNode();

    const jobs = [];
    let truncated = false;
    let outside = false;
    for (const owner of owners.keys()) {
      if (jobs.length >= SCAN_LIMIT) {
        truncated = true;
        break;
      }
      if (!owner.isConnected) continue;
      const nodes = ownTextNodes(owner);
      if (!nodes.length) continue;
      let text = T.normalize(nodes.map((x) => x.nodeValue).join(' '));
      if (!text) continue;
      if (!inReadBand(owner)) {
        outside = true;
        continue;
      }
      if (!T.isTranslatable(text, state.lang, { minLength: 2 })) continue;
      if (T.shouldTranslateOwner && !T.shouldTranslateOwner(
        { tag: owner.tagName, role: owner.getAttribute('role') || '', textLength: text.length },
        ancestorChain(owner)
      )) continue;

      const kind = isControl(owner) && text.length <= 32 ? 'inline' : 'block';
      jobs.push({ owner, nodes, text, kind });
    }
    return { jobs, truncated: truncated || capped, outside };
  }

  function collectJobsDeep(root) {
    const merged = collectJobs(root || document.body || document.documentElement);
    if (state.settings.shadow !== true) return merged;
    const jobs = merged.jobs.slice();
    let truncated = merged.truncated;
    let outside = merged.outside;
    const visit = (node) => {
      if (!node || !node.querySelectorAll) return;
      node.querySelectorAll('*').forEach((el) => {
        if (!el.shadowRoot || el.id === 'dsbt-hud-host') return;
        if (inSkippedRegion(el) || isButtonEl(el)) return;
        const sub = collectJobs(el.shadowRoot);
        jobs.push.apply(jobs, sub.jobs);
        truncated = truncated || sub.truncated;
        outside = outside || sub.outside;
        visit(el.shadowRoot);
      });
    };
    visit(root || document.body || document.documentElement);
    return { jobs, truncated, outside };
  }

  /* ------------------------------------------------------------------ */
  /* 插入译文                                                            */
  /* ------------------------------------------------------------------ */

  function zhAttrName() {
    if (state.lang === 'zh-Hant') return 'zh-Hant';
    if (state.lang === 'zh') return 'zh-Hans';
    return state.lang || 'zh-Hans';
  }

  /**
   * 译文插入位置：紧跟在「这段文字的末尾」。
   *
   * 旧逻辑是 owner.insertAdjacentElement('afterend')，一旦 owner 是个容器
   * （比如 <div> 里先有裸文字、后面又跟了一个块级子元素），译文就会被推到
   * 整个容器下面，看起来和原文「串行」。这里改为：
   *  - 找到最后一段文字之后的位置；
   *  - 如果容器后面还有块级兄弟，就地插在文字后面（保持顺序）；
   *  - 否则插在承载这段文字的块元素后面。
   */
  function insertionRef(job) {
    const last = job.nodes[job.nodes.length - 1];
    let ref = last;
    for (;;) {
      const next = ref.nextSibling;
      if (!next) break;
      if (next.nodeType === 1) {
        if (next.hasAttribute('data-dsbt-block') || next.hasAttribute('data-dsbt-inline')) break;
        if (isBlockish(next) || isControl(next)) break;
        ref = next;
        continue;
      }
      if (next.nodeType === 3) {
        if (next.nodeValue && next.nodeValue.trim()) break;
        ref = next;
        continue;
      }
      ref = next;
    }
    return ref;
  }

  function blockAncestorOf(ref, owner) {
    let el = ref.nodeType === 1 ? ref : ref.parentElement;
    while (el && el !== owner && !isBlockish(el) && !isControl(el)) el = el.parentElement;
    return el || owner;
  }

  function hasFollowingBlock(ref) {
    let node = ref.nextSibling;
    while (node) {
      if (node.nodeType === 1 && (isBlockish(node) || isControl(node))) return true;
      node = node.nextSibling;
    }
    return false;
  }

  function makeZhNode(zh, n) {
    const div = document.createElement('div');
    div.className = 'dsbt-zh';
    div.setAttribute('data-dsbt-block', '');
    div.setAttribute('lang', zhAttrName());
    div.textContent = zh;
    if (n != null) div.setAttribute('data-dsbt-n', String(n));
    return div;
  }

  function saveOverride(sourceText, zh) {
    const pair = state.pairs.find((item) => item && item.en === sourceText);
    if (pair) pair.zh = zh;
    try {
      chrome.runtime.sendMessage({
        type: 'dsbt:override:set',
        lang: state.lang,
        text: sourceText,
        zh,
        url: location.href
      });
    } catch (e) {
      /* ignore */
    }
  }

  function bindZhEdit(node, sourceText) {
    if (!node) return;
    node.__dsbtSrc = sourceText;
    node.title = '双击修改译文，同一句以后都用你的版本';
    node.addEventListener('dblclick', (event) => {
      event.preventDefault();
      event.stopPropagation();
      node.contentEditable = 'true';
      try {
        node.focus();
      } catch (e) {
        /* ignore */
      }
    });
    node.addEventListener('blur', () => {
      if (node.contentEditable !== 'true') return;
      node.contentEditable = 'false';
      node.removeAttribute('contenteditable');
      const zh = String(node.textContent || '').trim();
      const src = node.__dsbtSrc;
      if (!src || !zh) return;
      saveOverride(src, zh);
    });
  }

  function hideOriginal(owner) {
    if (owner && owner.setAttribute) owner.setAttribute('data-dsbt-hide-src', '');
  }

  function insertBlock(job, zh) {
    const owner = job.owner;
    const ref = insertionRef(job);
    const div = makeZhNode(zh, job.n);
    const blockEl = blockAncestorOf(ref, owner);

    if (APPEND_INSIDE.has(owner.tagName)) {
      // 表格单元格 / 列表项：译文必须留在内部，否则会破坏表格结构
      if (blockEl !== owner && blockEl.parentNode) blockEl.insertAdjacentElement('afterend', div);
      else owner.appendChild(div);
    } else if (blockEl === owner && hasFollowingBlock(ref)) {
      // 容器里「裸文字 + 后面的块」，就地插在文字之后，避免被推到容器末尾
      owner.insertBefore(div, ref.nextSibling);
    } else if (blockEl === owner) {
      owner.insertAdjacentElement('afterend', div);
    } else if (blockEl.parentNode) {
      blockEl.insertAdjacentElement('afterend', div);
    } else {
      owner.insertAdjacentElement('afterend', div);
    }

    bindZhEdit(div, job.text);
    div.addEventListener('mouseenter', () => {
      try {
        blockEl.setAttribute('data-dsbt-hit', '');
      } catch (e) {
        /* ignore */
      }
    });
    div.addEventListener('mouseleave', () => {
      try {
        blockEl.removeAttribute('data-dsbt-hit');
      } catch (e) {
        /* ignore */
      }
    });
    return div;
  }

  function insertInline(owner, zh) {
    const span = document.createElement('span');
    span.className = 'dsbt-zh-inline';
    span.setAttribute('data-dsbt-inline', '');
    span.setAttribute('lang', zhAttrName());
    span.textContent = '（' + zh + '）';
    owner.appendChild(span);
    if (owner.tagName === 'BUTTON' || owner.tagName === 'A' || owner.tagName === 'SUMMARY') {
      owner.setAttribute('data-dsbt-tip', zh);
      if (!owner.getAttribute('title')) owner.setAttribute('title', zh);
    }
    return span;
  }

  function replaceOwnText(owner, nodes, zh) {
    if (!owner.__dsbtSrc) {
      owner.__dsbtSrc = nodes.map((n) => n.nodeValue);
      owner.__dsbtRefs = nodes;
    }
    nodes.forEach((node, i) => {
      node.nodeValue = i === 0 ? zh : '';
    });
  }

  function restoreOwnText(owner) {
    if (!owner.__dsbtSrc) return;
    const refs = owner.__dsbtRefs || [];
    refs.forEach((node, i) => {
      if (node && node.isConnected) node.nodeValue = owner.__dsbtSrc[i];
    });
    delete owner.__dsbtSrc;
    delete owner.__dsbtRefs;
  }

  function applyJob(job, zh) {
    const text = String(zh || '').trim();
    if (!text) return false;
    if (text === job.text) return false;

    if (job.kind === 'inline') {
      insertInline(job.owner, text);
      state.stats.inline += 1;
    } else if (state.mode === 'replace') {
      job.n = state.pairs.length + 1;
      job.zhNode = insertBlock(job, text);
      hideOriginal(job.owner);
    } else {
      job.n = state.pairs.length + 1;
      job.zhNode = insertBlock(job, text);
    }
    appliedOwners.add(job.owner);
    state.pairs.push({
      n: state.pairs.length + 1,
      en: job.text,
      zh: text,
      kind: job.kind,
      owner: job.owner,
      zhNode: job.zhNode || null
    });
    state.stats.done += 1;
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 学词层：从原文里挑术语 / 搭配，翻译后贴在译文下面                     */
  /* ------------------------------------------------------------------ */

  const termCache = new Map();
  const termSeen = new Set();
  let termBudget = 12;
  const ownerTerms = new Map();
  const termQueue = [];
  let termRunning = false;

  function learnEnabled() {
    return state.settings && state.settings.learn !== false && !!TERMS;
  }

  function removeTermBoxes() {
    queryAllDeep('[data-dsbt-terms]').forEach((el) => el.remove());
    ownerTerms.clear();
  }

  function resetTermPick() {
    termQueue.length = 0;
    termSeen.clear();
    termBudget = 12;
    ownerTerms.clear();
  }

  function backfillTerms() {
    if (!learnEnabled()) return;
    state.pairs.forEach((pair) => {
      if (!pair || !pair.zhNode || !pair.zhNode.isConnected) return;
      queueTerms({ text: pair.en, owner: pair.owner, zhNode: pair.zhNode });
    });
  }

  function rememberTerm(owner, text, zh) {
    const list = ownerTerms.get(owner) || [];
    if (list.some((t) => t.text.toLowerCase() === text.toLowerCase())) return;
    list.push({ text, zh });
    ownerTerms.set(owner, list);
  }

  function renderTerms(owner, zhNode) {
    const list = ownerTerms.get(owner);
    if (!list || !list.length) return;
    if (!zhNode || !zhNode.isConnected) return;

    let box = zhNode.nextElementSibling;
    if (!box || !box.hasAttribute('data-dsbt-terms')) {
      box = document.createElement('div');
      box.className = 'dsbt-terms';
      box.setAttribute('data-dsbt-terms', '');
      box.setAttribute('lang', zhAttrName());
      zhNode.insertAdjacentElement('afterend', box);
    }

    box.textContent = '';
    list.slice(0, 6).forEach((t) => {
      const chip = document.createElement('span');
      chip.className = 'dsbt-term';
      const en = document.createElement('b');
      en.textContent = t.text;
      const zh = document.createElement('i');
      zh.textContent = t.zh;
      chip.appendChild(en);
      chip.appendChild(zh);
      chip.title = '加入生词本';
      chip.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          chrome.runtime.sendMessage({
            type: 'dsbt:vocab:add',
            word: t.text,
            zh: t.zh,
            url: location.href
          });
        } catch (e) {
          /* ignore */
        }
        chip.title = '已加入生词本';
      });
      box.appendChild(chip);
    });
  }

  async function runTerms() {
    if (termRunning || !learnEnabled()) return;
    termRunning = true;
    try {
      while (termQueue.length && state.enabled) {
        const batch = termQueue.splice(0, 6);
        const need = batch.filter((t) => !termCache.has(t.key));
        let results = [];
        if (need.length) {
          const res = await requestTranslation(need.map((t) => t.text));
          if (res && res.ok && Array.isArray(res.results)) results = res.results;
          need.forEach((t, i) => {
            const zh = results[i];
            if (zh && String(zh).trim()) termCache.set(t.key, String(zh).trim());
          });
        }
        batch.forEach((t) => {
          const zh = termCache.get(t.key);
          if (!zh) return;
          rememberTerm(t.owner, t.text, zh);
          renderTerms(t.owner, t.zhNode);
        });
      }
    } catch (e) {
      /* 学词失败不影响正文 */
    } finally {
      termRunning = false;
    }
  }

  function queueTerms(job) {
    if (!learnEnabled() || !job.zhNode) return;
    let list = [];
    try {
      list = TERMS.extractCandidates(job.text, { limit: 4 });
    } catch (e) {
      return;
    }
    if (!list.length) return;
    list.forEach((c) => {
      const key = String(c.text || '').toLowerCase();
      if (!key) return;
      if (termCache.has(key) || termSeen.has(key)) return;
      if (termBudget <= 0) return;
      termBudget -= 1;
      termSeen.add(key);
      termQueue.push({ key, text: c.text, owner: job.owner, zhNode: job.zhNode });
    });
    if (ownerTerms.has(job.owner)) renderTerms(job.owner, job.zhNode);
    if (termQueue.length) runTerms();
  }

  function clearAll() {
    generation += 1;
    queryAllDeep('[data-dsbt-block],[data-dsbt-inline],[data-dsbt-terms]').forEach((el) => el.remove());
    queryAllDeep('[data-dsbt-hide-src]').forEach((el) => el.removeAttribute('data-dsbt-hide-src'));
    queryAllDeep('[data-dsbt-hit]').forEach((el) => el.removeAttribute('data-dsbt-hit'));
    for (const owner of appliedOwners) {
      try {
        restoreOwnText(owner);
        if (owner && owner.removeAttribute) {
          owner.removeAttribute('data-dsbt-hide-src');
          owner.removeAttribute('data-dsbt-hit');
        }
      } catch (e) {
        /* 元素可能已卸载 */
      }
    }
    appliedOwners.clear();
    state.pendingFull = false;
    queuedOwners.clear();
    moreWork = false;
    queue = [];
    inflightOwners.clear();
    state.stats = { done: 0, inline: 0, failed: 0 };
    state.pairs = [];
    state.lastError = '';
    termQueue.length = 0;
    termCache.clear();
    termSeen.clear();
    termBudget = 12;
    ownerTerms.clear();
    updateHud();
  }

  /* ------------------------------------------------------------------ */
  /* 翻译队列                                                            */
  /* ------------------------------------------------------------------ */

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function requestTranslation(texts) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        resolve(v);
      };
      try {
        chrome.runtime.sendMessage(
          { type: 'dsbt:translate', texts, lang: state.lang },
          (res) => {
            if (chrome.runtime.lastError) {
              finish({ ok: false, error: chrome.runtime.lastError.message || '扩展通信失败' });
              return;
            }
            finish(res || { ok: false, error: '无响应' });
          }
        );
      } catch (e) {
        finish({ ok: false, error: String(e && e.message ? e.message : e) });
      }
      setTimeout(() => finish({ ok: false, error: '翻译超时', retryable: true }), 120000);
    });
  }

  function enqueueScan(root) {
    if (!state.enabled) return;
    let result;
    const scanRoot = root || document.body || document.documentElement;
    try {
      result = collectJobsDeep(scanRoot);
      observeOpenShadows(scanRoot);
    } catch (e) {
      console.warn('[DSBT] 扫描失败', e);
      return;
    }
    const jobs = result.jobs;
    if (result.truncated) moreWork = true;
    if (result.outside) state.pendingFull = true;
    else if (state.fullPage) state.pendingFull = false;
    for (const job of jobs) {
      if (queuedOwners.has(job.owner) || inflightOwners.has(job.owner) || appliedOwners.has(job.owner)) continue;
      queuedOwners.add(job.owner);
      queue.push(job);
    }
    if (queue.length) runQueue();
    else updateHud();
  }

  async function overridesFor(jobs) {
    try {
      const res = await chrome.storage.local.get('dsbt:overrides');
      const map = (res && res['dsbt:overrides']) || {};
      return jobs.map((job) => {
        const entry = map[state.lang + '\n' + job.text];
        if (!entry) return '';
        return String(typeof entry === 'string' ? entry : entry.zh || '').trim();
      });
    } catch (e) {
      return jobs.map(() => '');
    }
  }

  function partsOf(job) {
    const prepared = T.prepareJobText ? T.prepareJobText(job.text) : { parts: [job.text] };
    return prepared.parts && prepared.parts.length ? prepared.parts : [job.text];
  }

  function stitchJob(parts) {
    if (T.joinTranslations) return T.joinTranslations(parts, state.lang);
    return (parts || []).map((part) => String(part || '').trim()).join('');
  }

  async function runQueue() {
    if (state.running || !state.enabled) return;
    const gen = generation;
    state.running = true;
    showHud('');

    try {
      while (state.enabled && queue.length && gen === generation) {
        const batch = queue.splice(0, BATCH_SIZE);
        batch.forEach((job) => inflightOwners.add(job.owner));
        const saved = await overridesFor(batch);
        const pending = [];
        batch.forEach((job, index) => {
          const custom = saved[index];
          if (!custom) {
            pending.push(job);
            return;
          }
          inflightOwners.delete(job.owner);
          queuedOwners.delete(job.owner);
          if (applyJob(job, custom)) queueTerms(job);
          else appliedOwners.add(job.owner);
        });

        if (!pending.length) {
          updateHud();
          await sleep(20);
          continue;
        }

        const flat = [];
        const owners = [];
        pending.forEach((job, jobIndex) => {
          const parts = partsOf(job);
          job._partCount = parts.length;
          parts.forEach((part) => {
            flat.push(part);
            owners.push(jobIndex);
          });
        });

        const res = await requestTranslation(flat);
        const dropPending = () =>
          pending.forEach((job) => {
            inflightOwners.delete(job.owner);
            queuedOwners.delete(job.owner);
          });

        if (gen !== generation) {
          dropPending();
          break;
        }

        if (res && !res.ok && res.needsGesture) {
          dropPending();
          state.needsGesture = true;
          updateHud();
          break;
        }

        const results = Array.isArray(res && res.results) ? res.results : [];
        if (res && res.engine) state.lastEngine = res.engine || state.lastEngine;
        if (res && !res.ok && !res.partial) state.lastError = res.error || '翻译失败';

        const grouped = pending.map(() => []);
        results.forEach((zh, index) => {
          const jobIndex = owners[index];
          if (jobIndex == null) return;
          grouped[jobIndex].push(zh);
        });

        pending.forEach((job, jobIndex) => {
          inflightOwners.delete(job.owner);
          queuedOwners.delete(job.owner);
          const pieces = grouped[jobIndex];
          const zh = pieces.length === job._partCount ? stitchJob(pieces) : '';
          if (zh && applyJob(job, zh)) {
            if (state.lastError) state.lastError = '';
            queueTerms(job);
            return;
          }
          if (zh && String(zh).trim() === job.text) {
            appliedOwners.add(job.owner);
            return;
          }
          job.attempts = (job.attempts || 0) + 1;
          const allow = job.attempts < 3 && res && (res.ok || res.retryable || res.partial);
          if (allow && state.enabled && gen === generation) {
            queuedOwners.add(job.owner);
            queue.push(job);
            return;
          }
          state.stats.failed += 1;
        });

        updateHud();
        await sleep(20);
      }
    } catch (e) {
      state.lastError = String(e && e.message ? e.message : e);
    } finally {
      state.running = false;
      updateHud();
      if (queue.length && state.enabled && gen === generation) setTimeout(runQueue, 300);
      else if (moreWork && state.enabled && gen === generation) {
        moreWork = false;
        scheduleScan(500);
      } else if (state.pendingFull && !state.fullPage) {
        updateHud();
      } else if (state.stats.failed > 0) {
        updateHud();
      } else scheduleHudHide();
    }
  }

  function scheduleScan(delay) {
    if (!state.enabled) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => enqueueScan(document.body), delay == null ? 500 : delay);
  }

  /* ------------------------------------------------------------------ */
  /* 页面上的状态提示（HUD）                                             */
  /* ------------------------------------------------------------------ */

  const isTopFrame = (() => {
    try {
      return window.top === window;
    } catch (e) {
      return false;
    }
  })();

  function ensureHud() {
    if (hudHost && hudHost.isConnected) return hudHost;
    hudHost = document.createElement('div');
    hudHost.id = 'dsbt-hud-host';
    const shadow = hudHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = [
      '<style>',
      '.pill{font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;',
      'position:fixed;right:18px;bottom:18px;z-index:2147483647;max-width:360px;padding:9px 13px;',
      'border-radius:15px;background:rgba(255,255,255,.82);color:#17181c;',
      'border:1px solid rgba(24,26,35,.1);box-shadow:0 14px 40px rgba(16,20,40,.18),0 2px 6px rgba(16,20,40,.06),inset 0 1px 0 rgba(255,255,255,.9);',
      'backdrop-filter:blur(20px) saturate(1.4);-webkit-backdrop-filter:blur(20px) saturate(1.4);',
      'opacity:0;transform:translateY(6px);transition:opacity .18s,transform .18s;',
      'display:flex;align-items:center;gap:10px;pointer-events:auto}',
      '.pill.show{opacity:1;transform:none}',
      '.pill.err{background:rgba(255,240,238,.95);border-color:rgba(255,69,58,.32);color:#c9271c}',
      '.txt{flex:1;min-width:0}',
      '.btn,.more{flex:0 0 auto;border:0;border-radius:999px;padding:6px 13px;font:inherit;font-size:12px;',
      'background:linear-gradient(180deg,#f6f7fa,#dfe2e9);color:#1a1b20;cursor:pointer;pointer-events:auto;border:1px solid rgba(24,26,35,.12);',
      'box-shadow:0 1px 2px rgba(16,20,40,.08)}',
      '.btn:hover,.more:hover{filter:brightness(1.05)}',
      '.btn[hidden],.more[hidden]{display:none}',
      '@media (prefers-color-scheme: dark) {',
      '.pill{background:rgba(28,30,36,.9);color:#e8e9ee;border-color:rgba(255,255,255,.12);',
      'box-shadow:0 14px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06)}',
      '.pill.err{background:rgba(58,28,26,.95);border-color:rgba(255,138,128,.4);color:#ffb4ab}',
      '.btn,.more{background:linear-gradient(180deg,#3a3d46,#2a2d34);color:#f2f3f7;border-color:rgba(255,255,255,.14)}',
      '}',
      '</style>',
      '<div class="pill"><span class="txt"></span><button class="more" hidden>继续翻完整页</button><button class="btn" hidden></button></div>'
    ].join('');
    document.documentElement.appendChild(hudHost);
    shadow.querySelector('.btn').addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      downloadBuiltinModel();
    });
    shadow.querySelector('.more').addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.fullPage = true;
      state.pendingFull = false;
      enqueueScan(document.body || document.documentElement);
    });
    return hudHost;
  }

  function hudParts() {
    const host = ensureHud();
    if (!host) return null;
    const shadow = host.shadowRoot;
    return {
      pill: shadow.querySelector('.pill'),
      txt: shadow.querySelector('.txt'),
      btn: shadow.querySelector('.btn'),
      more: shadow.querySelector('.more')
    };
  }

  function syncMoreButton(parts) {
    if (!parts || !parts.more) return;
    const show = !!(state.pendingFull && !state.fullPage && state.enabled && !state.needsGesture);
    parts.more.hidden = !show;
    parts.more.textContent = '继续翻完整页';
  }

  function hideHud() {
    if (!hudHost || !hudHost.isConnected) return;
    const pill = hudHost.shadowRoot.querySelector('.pill');
    if (pill) pill.classList.remove('show');
  }

  function showHud(message, isError) {
    const parts = hudParts();
    if (!parts) return;
    parts.pill.classList.toggle('err', !!isError);
    parts.btn.hidden = true;
    syncMoreButton(parts);
    parts.txt.textContent = message || '正在翻译…';
    parts.pill.classList.add('show');
    clearTimeout(hudHideTimer);
  }

  function updateHud() {
    if (!state.enabled) {
      hideHud();
      return;
    }
    if (
      !hudHost &&
      !state.running &&
      !state.lastError &&
      !state.needsGesture &&
      !queue.length &&
      !state.stats.failed &&
      !(state.pendingFull && !state.fullPage)
    ) return;
    const parts = hudParts();
    if (!parts) return;

    parts.btn.hidden = !state.needsGesture;
    syncMoreButton(parts);
    const failedNote = state.stats.failed > 0 ? '失败 ' + state.stats.failed + ' 段' : '';
    if (state.needsGesture) {
      parts.pill.classList.remove('err');
      parts.txt.textContent = '需要先下载离线翻译包（仅一次，几十 MB）';
      parts.btn.textContent = '下载并启用';
      parts.pill.classList.add('show');
      clearTimeout(hudHideTimer);
      return;
    }

    if (state.lastError) {
      parts.pill.classList.add('err');
      parts.txt.textContent = '双语翻译失败：' + state.lastError + (failedNote ? ' · ' + failedNote : '');
      parts.pill.classList.add('show');
      if (state.stats.failed > 0) clearTimeout(hudHideTimer);
      else scheduleHudHide(8000);
      return;
    }

    if (state.running || queue.length) {
      const pending = queue.length + inflightOwners.size;
      const done = state.stats.done;
      const total = done + pending;
      const where = state.fullPage ? '正在翻完整页… ' : '正在翻译视口附近… ';
      parts.pill.classList.remove('err');
      parts.txt.textContent =
        where + '已完成 ' + done + (total ? ' / ' + total : '') + (failedNote ? ' · ' + failedNote : '');
      parts.pill.classList.add('show');
      return;
    }

    if (failedNote) {
      parts.pill.classList.add('err');
      parts.txt.textContent = failedNote;
      parts.pill.classList.add('show');
      clearTimeout(hudHideTimer);
      return;
    }

    if (state.pendingFull && !state.fullPage) {
      parts.pill.classList.remove('err');
      parts.txt.textContent = '已翻译当前视口附近';
      parts.pill.classList.add('show');
      clearTimeout(hudHideTimer);
    }
  }

  function scheduleHudHide(ms) {
    clearTimeout(hudHideTimer);
    hudHideTimer = setTimeout(() => {
      hideHud();
      state.lastError = '';
    }, ms == null ? 2500 : ms);
  }

  function flashHud(message, isError, ms) {
    showHud(message, isError);
    scheduleHudHide(ms || 3000);
  }

  /** 内置翻译模型需要用户手势才能下载：点击 HUD 按钮时执行一次 */
  let downloading = false;

  async function downloadBuiltinModel() {
    if (downloading) return;
    if (typeof Translator === 'undefined') {
      flashHud('当前 Chrome 不支持内置翻译（需要 Chrome 138+）', true, 6000);
      return;
    }
    downloading = true;
    state.needsGesture = false;
    flashHud('正在准备离线翻译包…');
    try {
      const targets = T.builtinTargets ? T.builtinTargets(state.lang) : [state.lang || 'zh'];
      let translator = null;
      let lastError = null;
      for (const target of targets) {
        try {
          translator = await Translator.create({
            sourceLanguage: 'en',
            targetLanguage: target,
            monitor(m) {
              m.addEventListener('downloadprogress', (event) => {
                const percent = Math.round((event.loaded || 0) * 100);
                flashHud('正在下载离线翻译包 ' + percent + '%');
              });
            }
          });
          break;
        } catch (e) {
          lastError = e;
        }
      }
      if (!translator) throw lastError || new Error('无法下载目标语言的离线翻译包');
      translator.destroy();
      flashHud('离线翻译包已就绪，继续翻译', false, 2500);
      clearAll();
      scheduleScan(150);
    } catch (e) {
      const message = String((e && e.message) || e);
      flashHud('离线翻译包下载失败：' + message + '。可改用自定义 API（如 DeepSeek）。', true, 10000);
    } finally {
      downloading = false;
      updateHud();
    }
  }

  /* ------------------------------------------------------------------ */
  /* 设置同步                                                            */
  /* ------------------------------------------------------------------ */

  function applySettings(next, initial) {
    const prev = state.settings;
    const settings = Object.assign({}, DEFAULTS, next || {});
    state.settings = settings;

    state.mode = settings.mode === 'replace' ? 'replace' : 'bilingual';
    state.lang = T.normalizeLang(settings.lang);

    const scale = Number(settings.zhScale);
    document.documentElement.style.setProperty(
      '--dsbt-zh-scale',
      String(Number.isFinite(scale) && scale >= 0.8 && scale <= 1.6 ? scale : 1)
    );

    const learnTurnedOn = !initial && prev.learn === false && settings.learn !== false;
    if (!settings.learn) {
      removeTermBoxes();
      resetTermPick();
    }

    const engineChanged = prev.engine !== settings.engine || prev.lang !== settings.lang ||
      prev.mode !== settings.mode || prev.apiBase !== settings.apiBase || prev.apiKey !== settings.apiKey ||
      prev.model !== settings.model || prev.shadow !== settings.shadow;

    // 开或关只看网站记忆（顶层）或本框架的 Alt+T（iframe），不看全局 enabled。
    if (!state.enabled) return;
    if (engineChanged) state.needsGesture = false;
    if (!initial && engineChanged) {
      clearAll();
      state.enabled = true;
      scheduleScan(120);
      return;
    }
    if (learnTurnedOn) backfillTerms();
  }

  function reportBadge() {
    if (!isTopFrame) return;
    try {
      chrome.runtime.sendMessage({ type: 'dsbt:badge', on: state.enabled === true });
    } catch (e) {
      /* ignore */
    }
  }

  /**
   * 顶层页面跟网站记忆走。iframe 不读这份记忆，默认保持关闭。
   */
  function applySiteMemory(sites, initial) {
    if (!isTopFrame) return;
    const on = !!(sites && sites[currentSiteKey()] === true);
    if (!on) {
      if (state.enabled) {
        state.enabled = false;
        clearAll();
      }
      return;
    }
    const was = state.enabled === true;
    state.enabled = true;
    if (was && !initial) return;
    if (initial) {
      if (T.shouldAutoScan({ topFrame: true, siteRemembered: true, autoRun: state.settings.autoRun })) {
        scheduleScan(400);
      }
      return;
    }
    clearAll();
    state.enabled = true;
    scheduleScan(120);
  }

  function loadSettings() {
    try {
      chrome.storage.local.get([SETTINGS_KEY, SITES_KEY], (res) => {
        const bag = res || {};
        applySettings(bag[SETTINGS_KEY], true);
        applySiteMemory(bag[SITES_KEY], true);
        reportBadge();
      });
    } catch (e) {
      applySettings(null, true);
    }
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[SETTINGS_KEY]) applySettings(changes[SETTINGS_KEY].newValue, false);
      if (changes[SITES_KEY]) {
        applySiteMemory(changes[SITES_KEY].newValue, false);
        reportBadge();
      }
    });
  } catch (e) {
    /* 扩展被重载后旧上下文会抛错，忽略 */
  }

  /* ------------------------------------------------------------------ */
  /* 消息                                                                */
  /* ------------------------------------------------------------------ */

  function statusPayload() {
    return {
      ok: true,
      enabled: state.enabled,
      mode: state.mode,
      lang: state.lang,
      engine: state.lastEngine,
      stats: state.stats,
      pending: queue.length + inflightOwners.size,
      error: state.lastError,
      pairs: state.pairs.length,
      notes: window.__dsbtAnnotate ? window.__dsbtAnnotate.count() : 0,
      url: location.href,
      title: document.title || location.hostname
    };
  }

  function pairForElement(el) {
    let node = el;
    const seen = new Set();
    while (node && !seen.has(node)) {
      seen.add(node);
      if (node.nodeType === 1) {
        if (node.hasAttribute && node.hasAttribute('data-dsbt-n')) {
          const n = Number(node.getAttribute('data-dsbt-n'));
          const hit = state.pairs.find((p) => p.n === n);
          if (hit) return hit;
        }
        const owned = state.pairs.find((p) => p.owner === node);
        if (owned) return owned;
      }
      node = node.parentElement;
    }
    return null;
  }

  /** 导出用的文档模型（导出页据此生成预览 / HTML / PDF） */
  function buildExportModel() {
    const notes = window.__dsbtAnnotate ? window.__dsbtAnnotate.list() : [];
    const items = state.pairs.map((p) => ({ en: p.en, zh: p.zh, note: '' }));
    const byPair = new Map();
    state.pairs.forEach((p, index) => byPair.set(p, items[index]));
    const noteItems = [];
    notes.forEach((n) => {
      const el = window.__dsbtAnnotate && window.__dsbtAnnotate.anchorElement
        ? window.__dsbtAnnotate.anchorElement(n.id)
        : null;
      const item = byPair.get(pairForElement(el));
      if (item && n.note) {
        item.note = item.note ? item.note + '\n' + n.note : n.note;
        return;
      }
      if (item) return;
      if (n.note || n.text) noteItems.push({ text: n.text, note: n.note || '' });
    });
    return {
      title: document.title || location.hostname,
      url: location.href,
      site: location.hostname,
      createdAt: new Date().toISOString(),
      lang: state.lang,
      items,
      notes: noteItems,
      incomplete: !!(state.pendingFull && !state.fullPage) || queue.length > 0 || inflightOwners.size > 0
    };
  }

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'dsbt:badge-query') {
        if (!isTopFrame) return;
        sendResponse({ ok: true, on: state.enabled === true });
        return;
      }
      if (msg.type === 'dsbt:frame-toggle') {
        if (isTopFrame) return;
        const next = state.enabled !== true;
        if (!next) {
          state.enabled = false;
          clearAll();
          flashHud('已关闭此框架的翻译', false, 2000);
          sendResponse({ ok: true, enabled: false });
          return;
        }
        clearAll();
        state.enabled = true;
        scheduleScan(80);
        flashHud('已开始翻译此框架', false, 2000);
        sendResponse(statusPayload());
        return;
      }
      if (!isTopFrame && (msg.type === 'dsbt:status' || msg.type === 'dsbt:scan' || msg.type === 'dsbt:rescan' || msg.type === 'dsbt:export')) {
        return;
      }
      if (msg.type === 'dsbt:status') {
        sendResponse(statusPayload());
        return;
      }
      if (msg.type === 'dsbt:scan') {
        // 「翻译本页」先写入网站记忆，再发扫描。存储通知可能还没到，这里直接开。
        // 这是补翻，不清空已有译文，也不改成整页。
        if (!state.enabled && msg.remembered === true && isTopFrame) state.enabled = true;
        if (!state.enabled) {
          sendResponse({ ok: false, error: '这个网站的翻译当前是关闭的，请先打开开关' });
          return;
        }
        clearTimeout(scanTimer);
        enqueueScan(document.body);
        flashHud(isTopFrame ? '已开始翻译本页' : '已开始翻译此框架', false, 2000);
        sendResponse(statusPayload());
        return;
      }
      if (msg.type === 'dsbt:rescan') {
        if (!state.enabled) {
          sendResponse({ ok: false, error: '这个网站的翻译当前是关闭的，请先打开开关' });
          return;
        }
        clearTimeout(scanTimer);
        clearAll();
        state.enabled = true;
        state.fullPage = true;
        state.pendingFull = false;
        scheduleScan(80);
        flashHud('正在重新扫描整页', false, 2000);
        sendResponse(statusPayload());
        return;
      }
      if (msg.type === 'dsbt:clear') {
        clearAll();
        if (!isTopFrame) state.enabled = false;
        flashHud('已清除本页译文', false, 2000);
        sendResponse(statusPayload());
        return;
      }
      if (msg.type === 'dsbt:export') {
        sendResponse({ ok: true, model: buildExportModel() });
        return;
      }
      if (msg.type === 'dsbt:anno:apply') {
        if (window.__dsbtAnnotate) window.__dsbtAnnotate.applyAll();
        sendResponse({ ok: true });
        return;
      }
      if (msg.type === 'dsbt:ping') {
        sendResponse({ ok: true });
      }
    });
  } catch (e) {
    /* ignore */
  }

  /* ------------------------------------------------------------------ */
  /* 动态内容                                                            */
  /* ------------------------------------------------------------------ */

  let moTimer = 0;
  const pendingRoots = new Set();
  const observer = new MutationObserver((mutations) => {
    if (!state.enabled) return;
    for (const m of mutations) {
      if (m.type !== 'childList' || !m.addedNodes.length) continue;
      for (const node of m.addedNodes) {
        const el = node.nodeType === 1 ? node : node.parentElement;
        if (!el || el.nodeType !== 1) continue;
        if (el.id === 'dsbt-hud-host' || el.id === 'dsbt-anno-host') continue;
        if (
          el.hasAttribute &&
          (el.hasAttribute('data-dsbt-block') ||
            el.hasAttribute('data-dsbt-inline') ||
            el.hasAttribute('data-dsbt-terms') ||
            el.hasAttribute('data-dsbt-note-card'))
        ) {
          continue;
        }
        pendingRoots.add(el);
      }
    }
    if (!pendingRoots.size) return;
    clearTimeout(moTimer);
    moTimer = setTimeout(() => {
      const roots = Array.from(pendingRoots).filter((node) => {
        if (!node.isConnected) return false;
        let parent = node.parentElement;
        while (parent) {
          if (pendingRoots.has(parent)) return false;
          parent = parent.parentElement;
        }
        return true;
      });
      pendingRoots.clear();
      roots.forEach((node) => enqueueScan(node));
    }, 700);
  });

  try {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {
    /* ignore */
  }

  let routeTimer = 0;
  function scheduleRoute() {
    if (!state.enabled) return;
    clearTimeout(routeTimer);
    routeTimer = setTimeout(() => {
      if (!state.enabled) return;
      clearAll();
      state.enabled = true;
      state.fullPage = false;
      state.pendingFull = false;
      scheduleScan(80);
    }, 400);
  }

  function hookHistory() {
    ['pushState', 'replaceState'].forEach((name) => {
      const orig = history[name];
      if (typeof orig !== 'function' || orig.__dsbt) return;
      const wrapped = function () {
        const ret = orig.apply(this, arguments);
        scheduleRoute();
        return ret;
      };
      wrapped.__dsbt = true;
      try {
        history[name] = wrapped;
      } catch (e) {
        /* ignore */
      }
    });
  }

  window.addEventListener('popstate', () => scheduleRoute(), true);
  window.addEventListener('hashchange', () => scheduleRoute(), true);
  hookHistory();
  window.addEventListener(
    'scroll',
    () => {
      if (!state.enabled || state.fullPage) return;
      scheduleScan(400);
    },
    { passive: true, capture: true }
  );

  loadSettings();
})();