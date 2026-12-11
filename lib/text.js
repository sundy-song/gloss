/**
 * lib/text.js — 纯文本判断工具，content.js 与测试共用。
 * 不依赖 DOM，可在浏览器与 Node 中直接加载。
 */
(function (root) {
  'use strict';

  /** 中日韩字符（含扩展 A、兼容区、日文假名） */
  const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
  const LATIN_RE = /[A-Za-z]/g;

  const URL_LIKE_RE = /^(?:https?:\/\/|www\.)\S+$/i;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  /** 只有数字、标点、符号、emoji 的串 */
  const NO_LETTERS_RE = /^[^A-Za-z\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]+$/;

  function normalize(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  }

  function countMatches(re, text) {
    const m = String(text).match(re);
    return m ? m.length : 0;
  }

  /**
   * 是否值得翻译：有拉丁字母、中文占比不高、不是纯符号。
   * 允许混有少量中文（例如 "Chrome 浏览器"）。
   */
  function isEnglishLike(text, options) {
    const opts = options || {};
    const minLength = opts.minLength == null ? 2 : opts.minLength;
    const s = normalize(text);
    if (s.length < minLength) return false;
    if (NO_LETTERS_RE.test(s)) return false;

    const latin = countMatches(LATIN_RE, s);
    const cjk = countMatches(CJK_RE, s);
    if (latin < Math.max(1, minLength >= 2 ? 2 : 1)) return false;
    // 中文比英文还多，说明已经是中文内容
    if (cjk > latin * 0.5) return false;
    return true;
  }

  const KANA_RE = /[\u3040-\u30ff]/g;
  const HANGUL_RE = /[\uac00-\ud7af]/g;
  const CYRILLIC_RE = /[\u0400-\u04ff]/g;
  const LETTER_RE = /[A-Za-z\u00c0-\u024f\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;

  /**
   * 这一段值不值得翻成 lang。
   * - 中文目标：沿用 isEnglishLike（拉丁字母为主、中文占比不高）
   * - 日/韩/俄：源文已经是目标文字时跳过
   * - 拉丁字母语言（西/法/德）：不做同文字判断，交给引擎
   */
  function isTranslatable(text, lang, options) {
    const opts = options || {};
    const s = normalize(text);
    if (s.length < (opts.minLength == null ? 2 : opts.minLength)) return false;
    if (shouldSkip(s)) return false;

    const target = String(lang || 'zh');
    if (/^zh/i.test(target)) return isEnglishLike(s, opts);

    const letters = countMatches(LETTER_RE, s);
    if (letters < 2) return false;

    if (/^ja/i.test(target)) return countMatches(KANA_RE, s) < letters * 0.2;
    if (/^ko/i.test(target)) return countMatches(HANGUL_RE, s) < letters * 0.2;
    if (/^ru/i.test(target)) return countMatches(CYRILLIC_RE, s) < letters * 0.2;
    return true;
  }

  /** 明显不该送去翻译的串：URL、邮箱、纯符号、超长无空格 token（哈希、base64） */
  function shouldSkip(text) {
    const s = normalize(text);
    if (!s) return true;
    if (URL_LIKE_RE.test(s)) return true;
    if (EMAIL_RE.test(s)) return true;
    if (NO_LETTERS_RE.test(s)) return true;

    // 单个超长 token，且没有空格：多半是 id / 哈希 / 代码
    if (s.length >= 32 && s.indexOf(' ') === -1) return true;
    return false;
  }

  /**
   * 把长文本按句末标点切成不超过 limit 的片段，避免单条请求过大。
   * 返回数组；无法切分时原样返回一项。
   */
  function chunkText(text, limit) {
    const max = limit || 900;
    const s = normalize(text);
    if (!s) return [];
    if (s.length <= max) return [s];

    // 只在句号、问号、叹号后切开。单词中间不再硬切。
    const sentences = s.split(/(?<=[.!?])\s+/);
    const out = [];
    let buf = '';
    const push = (piece) => {
      if (piece) out.push(piece);
    };
    const flush = () => {
      if (!buf) return;
      push(buf);
      buf = '';
    };
    const splitLong = (part) => {
      const bits = String(part || '').split(/\s+/).filter(Boolean);
      let line = '';
      bits.forEach((word) => {
        if (!line) {
          line = word;
          return;
        }
        if (line.length + 1 + word.length <= max) line += ' ' + word;
        else {
          push(line);
          line = word;
        }
      });
      if (line) push(line);
    };

    sentences.forEach((part) => {
      if (!part) return;
      if (part.length > max) {
        flush();
        splitLong(part);
        return;
      }
      if (!buf) buf = part;
      else if (buf.length + 1 + part.length <= max) buf += ' ' + part;
      else {
        flush();
        buf = part;
      }
    });
    flush();
    return out.length ? out : [s];
  }

  /** 把目标语言代码统一成扩展内部使用的形式：zh / zh-Hant / ja / ... */
  function normalizeLang(lang) {
    const s = String(lang || '').trim();
    if (!s) return 'zh';
    if (/^zh(-|_)?(hant|tw|hk|mo)$/i.test(s)) return 'zh-Hant';
    if (/^zh/i.test(s)) return 'zh';
    return s;
  }

  /* ------------------------------------------------------------------ */
  /* 翻译范围：正文、列表、表格；跳过栏目标记、按钮、短链接                 */
  /* ------------------------------------------------------------------ */

  const LANDMARK_TAGS = new Set(['HEADER', 'NAV', 'FOOTER', 'ASIDE']);
  const LANDMARK_ROLES = new Set(['banner', 'navigation', 'contentinfo', 'complementary']);
  const CHROME_ROLES = new Set([
    'toolbar', 'menu', 'menubar', 'tablist', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'search',
    'switch', 'checkbox', 'radio', 'option', 'listbox', 'combobox', 'tree', 'treeitem', 'slider', 'spinbutton'
  ]);
  const SHORT_LABEL_TAGS = new Set(['LABEL', 'LEGEND', 'SUMMARY']);
  const SHORT_LINK_MAX = 32;

  function normTag(tag) {
    return String(tag || '').toUpperCase();
  }

  function normRole(role) {
    return String(role || '').trim().toLowerCase();
  }

  function isLandmark(node) {
    if (!node) return false;
    if (LANDMARK_TAGS.has(normTag(node.tag))) return true;
    return LANDMARK_ROLES.has(normRole(node.role));
  }

  function isButton(node) {
    if (!node) return false;
    if (normTag(node.tag) === 'BUTTON') return true;
    return normRole(node.role) === 'button';
  }

  /**
   * 这一块要不要送去翻译。
   * owner: { tag, role, textLength, code }
   * ancestors: [{ tag, role, code }]，从父节点往根走。
   * 表格的 th / td / caption 属于正文，不因「跳过按钮」被排除。
   * 短链接、短 label / legend / summary（不超过 32 字）不翻译。
   * toolbar、menu、tablist 等界面角色整支跳过。code 为真表示等宽预格式或符号密度像代码。
   */
  function shouldTranslateOwner(owner, ancestors) {
    const self = owner || {};
    const chain = [self].concat(ancestors || []);
    for (let i = 0; i < chain.length; i += 1) {
      const node = chain[i];
      if (!node) continue;
      if (isLandmark(node) || isButton(node)) return false;
      if (CHROME_ROLES.has(normRole(node.role))) return false;
      if (node.code === true) return false;
    }
    const tag = normTag(self.tag);
    const role = normRole(self.role);
    if (tag === 'A' || role === 'link' || SHORT_LABEL_TAGS.has(tag)) {
      const len = Number(self.textLength);
      if (!Number.isFinite(len) || len <= SHORT_LINK_MAX) return false;
    }
    return true;
  }

  /**
   * 链接不少于 5 个、链接文字中位数不超过 24 字、又没有超过 80 字的段落。
   * info: { linkCount, linkLengths, hasLongParagraph }
   */
  function isLinkCluster(info) {
    const box = info || {};
    const lengths = Array.isArray(box.linkLengths) ? box.linkLengths.map(Number).filter((n) => Number.isFinite(n)) : [];
    const count = Number(box.linkCount);
    const n = Number.isFinite(count) && count > lengths.length ? count : lengths.length;
    if (n < 5 || lengths.length < 5) return false;
    if (box.hasLongParagraph) return false;
    const sorted = lengths.slice().sort((a, b) => a - b);
    const mid = sorted.length % 2 === 1
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    return mid <= 24;
  }

  /** 等宽且预格式，或符号密、句子标点少。不看 class 名。 */
  function looksLikeCode(text, style) {
    const font = String((style && style.fontFamily) || '');
    const ws = String((style && style.whiteSpace) || '');
    const mono = /mono|consolas|courier|menlo|monaco|source code|inconsolata|cascadia|jetbrains/i.test(font);
    // nowrap 是文件页横滑的行，不是正文。只认等宽，避免把普通 nowrap 标签跳过。
    if (mono && (ws === 'pre' || ws === 'pre-wrap' || ws === 'nowrap')) return true;
    const s = String(text || '');
    if (s.length < 24) return false;
    const symbols = (s.match(/[{}()[\];=<>]/g) || []).length;
    const sentences = (s.match(/[.!?](?:\s|$)/g) || []).length;
    return symbols >= 4 && symbols / s.length >= 0.06 && sentences <= 1;
  }

  /**
   * 又矮又横跨视口的 fixed / sticky 盒子，当作顶栏，不往里面塞译文。
   * box: { position, height, width, viewportWidth }
   */
  function isStickyChrome(box) {
    const b = box || {};
    const pos = String(b.position || '');
    if (pos !== 'fixed' && pos !== 'sticky') return false;
    const height = Number(b.height);
    const width = Number(b.width);
    const viewport = Number(b.viewportWidth);
    if (!Number.isFinite(height) || height <= 0 || height > 120) return false;
    if (!Number.isFinite(width) || !Number.isFinite(viewport) || viewport <= 0) return false;
    // 0.5 而不是 0.8：内容区旁边还有侧栏时，顶栏盖不住整窗，但仍然是顶栏。
    return width >= viewport * 0.5;
  }

  /**
   * 一行高的横排 flex / grid，子项又短，当作工具条，不往里面塞译文。
   * 竖排、高于约 64px、或里面有长段落的，不是工具条。
   * box: { display, flexDirection, height, childLengths, hasLongParagraph }
   */
  function isChromeBar(box) {
    const b = box || {};
    const display = String(b.display || '');
    const flexLike = display === 'flex' || display === 'inline-flex';
    const gridLike = display === 'grid' || display === 'inline-grid';
    if (!flexLike && !gridLike) return false;
    if (flexLike) {
      const dir = String(b.flexDirection || 'row').toLowerCase();
      if (dir === 'column' || dir === 'column-reverse') return false;
    }
    if (b.hasLongParagraph) return false;
    const height = Number(b.height);
    if (!Number.isFinite(height) || height <= 0 || height > 64) return false;
    const lengths = Array.isArray(b.childLengths) ? b.childLengths.map(Number).filter((n) => Number.isFinite(n)) : [];
    if (lengths.length < 3) return false;
    const sorted = lengths.slice().sort((a, b) => a - b);
    const mid = sorted.length % 2 === 1
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    return mid <= 24;
  }

  /**
   * 译文落在 flex / grid 容器里时怎么占位。
   * row：横排，占满下一行，但允许收缩，避免 nowrap 把页面撑出屏幕。
   * column：竖排，只跟内容变高，不用 100% 的主轴尺寸把卡片拉高。
   * grid：跨满所有列。普通块返回空字符串。
   * style: { display, flexDirection }
   */
  function translationFit(style) {
    const display = String((style && style.display) || '');
    const dir = String((style && style.flexDirection) || 'row').toLowerCase();
    if (display === 'grid' || display === 'inline-grid') return 'grid';
    if (display === 'flex' || display === 'inline-flex') {
      if (dir === 'column' || dir === 'column-reverse') return 'column';
      return 'row';
    }
    return '';
  }

  function parseCssColor(input) {
    const s = String(input || '').trim().toLowerCase();
    if (!s || s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    let m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
    if (m) {
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] == null ? 1 : Number(m[4])
      };
    }
    m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return null;
    let hex = m[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 1
    };
  }

  function colorChannel(value) {
    const x = Number(value) / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  }

  function colorLuminance(rgb) {
    return 0.2126 * colorChannel(rgb.r) + 0.7152 * colorChannel(rgb.g) + 0.0722 * colorChannel(rgb.b);
  }

  /**
   * 背景偏暗，或写了 color-scheme: dark。背景透明时才看系统深色。
   * sample: { background, colorScheme, systemDark }
   */
  function isDarkSurface(sample) {
    const s = sample || {};
    if (String(s.colorScheme || '').toLowerCase() === 'dark') return true;
    const bg = parseCssColor(s.background);
    if (!bg || bg.a < 0.2) return s.systemDark === true;
    return colorLuminance(bg) < 0.4;
  }

  /**
   * 顶层：网站记住开启且 autoRun 没关，才自动扫。
   * 子框架：网站已开启、视口大约不小于 480×320、至少两段超过 80 字的正文，才自动扫。
   * 小框架保持关闭。
   */
  function shouldAutoScan(opts) {
    const o = opts || {};
    if (!o.siteRemembered) return false;
    if (o.autoRun === false) return false;
    if (o.topFrame) return true;
    const w = Number(o.viewportWidth) || 0;
    const h = Number(o.viewportHeight) || 0;
    if (w < 480 || h < 320) return false;
    return (Number(o.longBlocks) || 0) >= 2;
  }

  /** 网站记忆用的主机名。www 与子域名各自记住。file:// 验收页用 file。 */
  function hostFromUrl(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.hostname.toLowerCase();
      if (u.protocol === 'file:') return 'file';
      return '';
    } catch (e) {
      return '';
    }
  }

  function siteKeyFromLocation(loc) {
    const l = loc || {};
    const host = String(l.hostname || '').toLowerCase();
    if (host) return host;
    if (String(l.protocol || '') === 'file:') return 'file';
    return '';
  }

  /* ------------------------------------------------------------------ */
  /* 专名：产品名和人名留在译文里，句子其余部分照常翻译                     */
  /* ------------------------------------------------------------------ */

  const COMMON_WORDS = new Set(
    (
      'the a an and or but if then than that this these those ' +
      'is are was were be been being am do does did done ' +
      'have has had will would can could should may might must ' +
      'to of in on at by for with from as into about over ' +
      'it its they them their we our you your he she his her ' +
      'i me my us not no so such very more most much many ' +
      'some any all each every both either neither also just only ' +
      'there here when where why how what which who whom whose ' +
      'while because though although however therefore instead still yet ' +
      'one two three first second next last other another same ' +
      'new good best great small large high low long short ' +
      'make made makes get gets got use uses used using see seen ' +
      'like want need needs keep keeps take takes give gives put ' +
      'thing things way ways part parts time times people work works ' +
      'hello save same wrapped cached settings read please click note ' +
      'welcome introduction overview automatic reading using making getting ' +
      'following above below after before during without within ' +
      'once since until whether across between under again further ' +
      'today tomorrow now yes true false null undefined ' +
      'chapter section figure table page documentation'
    ).split(/\s+/)
  );

  function isCommonWord(word) {
    return COMMON_WORDS.has(String(word || '').toLowerCase());
  }

  /** 普通派生词（documentation、reading）不是人名或产品名 */
  function looksDerived(word) {
    return /(tion|sion|ment|ness|ity|ous|ive|ing|able|ible|ence|ance|ful|less|ism|logy|graphy)$/i.test(word);
  }

  /**
   * 产品名：词的内部还有大写（OpenAI、ChatGPT、iOS、macOS），或大写词里带数字（GPT-4）。
   * 只是句首大写的普通词（The、Reading）不算。
   */
  function isProductToken(word) {
    const rest = String(word || '').slice(1);
    const internalUpper = /[A-Z]/.test(rest);
    const hasLower = /[a-z]/.test(word);
    const hasDigit = /\d/.test(word);
    if (internalUpper && hasLower) return true;
    if (hasDigit && /[A-Z]/.test(word) && /[A-Za-z]/.test(word)) return true;
    return false;
  }

  function isPersonalNameWord(word) {
    return /^[A-Z][a-z]+(?:-[A-Z][a-z]+)?$/.test(word);
  }

  function sentenceStartIndexes(text) {
    const starts = new Set();
    const re = /(^|[.!?]\s+|\n+)([A-Za-z])/g;
    let m;
    while ((m = re.exec(text))) starts.add(m.index + m[1].length);
    return starts;
  }

  function atSentenceStart(starts, index) {
    let yes = false;
    starts.forEach((s) => {
      if (Math.abs(index - s) <= 1) yes = true;
    });
    return yes;
  }

  /**
   * 找出应原样保留的专名区间。
   * - 产品名：句中任何位置都保留
   * - 人名：连续两个及以上首字母大写的词；句中单独的大写词也算
   * - 句首单独的常见词、以及像 reading / documentation 这样的派生词，仍交给翻译
   */
  function findProperNouns(text) {
    const src = String(text || '');
    if (!src) return [];
    const starts = sentenceStartIndexes(src);
    const re = /\b[A-Za-z][A-Za-z0-9.&'-]*\b/g;
    const words = [];
    let m;
    while ((m = re.exec(src))) words.push({ word: m[0], index: m.index });

    const spans = [];
    let i = 0;
    while (i < words.length) {
      const w = words[i];
      if (isProductToken(w.word)) {
        spans.push({ start: w.index, end: w.index + w.word.length });
        i += 1;
        continue;
      }
      if (!isPersonalNameWord(w.word) || isCommonWord(w.word)) {
        i += 1;
        continue;
      }
      let j = i + 1;
      while (j < words.length && isPersonalNameWord(words[j].word) && !isCommonWord(words[j].word)) {
        const prev = words[j - 1];
        const gap = src.slice(prev.index + prev.word.length, words[j].index);
        if (!/^\s+$/.test(gap)) break;
        j += 1;
      }
      if (j - i >= 2) {
        spans.push({ start: words[i].index, end: words[j - 1].index + words[j - 1].word.length });
        i = j;
        continue;
      }
      const initial = atSentenceStart(starts, w.index);
      // 句中的单独大写词视为专名。句首则放过常见派生词（Reading、documentation），
      // 其余（Claude）保留，避免产品名出现在句首时被译走。
      if (!initial || (!looksDerived(w.word) && w.word.length >= 3)) {
        spans.push({ start: w.index, end: w.index + w.word.length });
      }
      i += 1;
    }
    return spans.map((span) => ({ start: span.start, end: span.end, text: src.slice(span.start, span.end) }));
  }

  function maskProperNouns(text) {
    const src = String(text == null ? '' : text);
    const spans = findProperNouns(src);
    if (!spans.length) return { text: src, slots: [] };
    let out = '';
    let cursor = 0;
    const slots = [];
    spans.forEach((span, index) => {
      out += src.slice(cursor, span.start);
      const token = '{{' + index + '}}';
      out += token;
      slots.push({ token, text: span.text });
      cursor = span.end;
    });
    out += src.slice(cursor);
    return { text: out, slots };
  }

  function placeholderVariants(token, index) {
    const n = String(index);
    const raw = String(token || '');
    const list = [
      raw,
      '{{' + n + '}}',
      '{{ ' + n + ' }}',
      '{' + n + '}',
      '｛' + n + '｝',
      '【' + n + '】',
      '［' + n + '］',
      '[' + n + ']',
      '（' + n + '）',
      '(' + n + ')',
      '「' + n + '」',
      '<' + n + '>',
      '%' + n + '%'
    ];
    return list.filter((variant, i) => variant && list.indexOf(variant) === i);
  }

  function restoreProperNouns(translated, slots) {
    let out = String(translated == null ? '' : translated);
    const missing = [];
    (slots || []).forEach((slot, index) => {
      if (!slot || !slot.text) return;
      const variants = placeholderVariants(slot.token, index);
      const hit = variants.find((variant) => out.indexOf(variant) !== -1);
      if (hit) {
        out = out.split(hit).join(slot.text);
        return;
      }
      if (out.indexOf(slot.text) === -1) missing.push(slot.text);
    });
    if (!missing.length) return out;
    return (out.replace(/\s+$/, '') + ' ' + missing.join(' ')).trim();
  }

  /**
   * Chrome Translator 的目标语言标签。日韩和欧洲语言不能当成中文去下载。
   */
  function builtinTargets(lang) {
    const key = normalizeLang(lang);
    const table = {
      zh: ['zh', 'zh-Hans'],
      'zh-Hant': ['zh-Hant', 'zh-TW'],
      ja: ['ja'],
      ko: ['ko'],
      es: ['es'],
      fr: ['fr'],
      de: ['de'],
      ru: ['ru']
    };
    return table[key] ? table[key].slice() : [key];
  }

  /** 整段原文。长段落只切成片段，不丢掉后面的字。 */
  function prepareJobText(text) {
    const full = normalize(text);
    if (!full) return { text: '', parts: [] };
    const parts = chunkText(full, 900);
    return { text: full, parts: parts.length ? parts : [full] };
  }

  /**
   * 把同一段的译文拼回去。有空片段就返回空串，表示这段还没译完。
   * 中日韩直接拼接；其他目标语言用空格，补回切句时丢掉的空格。
   */
  function joinTranslations(parts, lang) {
    const list = Array.isArray(parts) ? parts : [];
    if (!list.length) return '';
    const cleaned = list.map((part) => String(part == null ? '' : part).trim());
    if (cleaned.some((part) => !part)) return '';
    const key = normalizeLang(lang);
    const sep = key === 'zh' || key === 'zh-Hant' || key === 'ja' || key === 'ko' ? '' : ' ';
    return cleaned.join(sep);
  }

  /** 笔记页键：来源 + 路径 + hash，不带查询串。 */
  function notePageKey(href) {
    try {
      const u = new URL(String(href || ''));
      return u.origin + u.pathname + (u.hash || '');
    } catch (e) {
      return String(href || '');
    }
  }

  /**
   * 把旧的「来源 + 路径 + 查询串」笔记并到新键。
   * 旧键没有 hash，所以只能并到同一路径、不带 hash 的那一页。
   */
  function mergeNoteMap(map) {
    const src = map && typeof map === 'object' ? map : {};
    const next = {};
    let changed = false;
    Object.keys(src).forEach((key) => {
      const records = Array.isArray(src[key]) ? src[key] : [];
      let canon = key;
      try {
        const u = new URL(key);
        const rebuilt = u.origin + u.pathname + (u.hash || '');
        if (u.search || key !== rebuilt) {
          canon = rebuilt;
          changed = true;
        }
      } catch (e) {
        canon = key;
      }
      if (canon !== key) changed = true;
      if (!next[canon]) next[canon] = [];
      const seen = new Set(next[canon].map((rec) => rec && rec.id).filter(Boolean));
      records.forEach((rec) => {
        if (!rec) return;
        if (rec.id && seen.has(rec.id)) return;
        next[canon].push(rec);
        if (rec.id) seen.add(rec.id);
      });
    });
    return { map: next, changed };
  }

  const api = {
    CJK_RE,
    LATIN_RE,
    normalize,
    isEnglishLike,
    isTranslatable,
    shouldSkip,
    chunkText,
    normalizeLang,
    countMatches,
    SHORT_LINK_MAX,
    shouldTranslateOwner,
    isLinkCluster,
    looksLikeCode,
    isStickyChrome,
    isChromeBar,
    translationFit,
    parseCssColor,
    isDarkSurface,
    shouldAutoScan,
    hostFromUrl,
    siteKeyFromLocation,
    findProperNouns,
    maskProperNouns,
    restoreProperNouns,
    builtinTargets,
    prepareJobText,
    joinTranslations,
    notePageKey,
    mergeNoteMap
  };

  root.DSBTText = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);