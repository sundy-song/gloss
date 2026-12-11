/**
 * background.js — 翻译调度：缓存、引擎选择（Chrome 内置 / Google 免费接口 / 自定义 API）。
 */
'use strict';

importScripts('lib/pricing.js', 'lib/text.js');
const Price = (typeof self !== 'undefined' ? self : globalThis).DSBTPrice;
const Text = (typeof self !== 'undefined' ? self : globalThis).DSBTText;

const SETTINGS_KEY = 'dsbt:settings';
const SITES_KEY = 'dsbt:sites';
const USAGE_KEY = 'dsbt:usage';
const OVERRIDES_KEY = 'dsbt:overrides';
const VOCAB_KEY = 'dsbt:vocab';

const DEFAULTS = {
  enabled: false,
  autoRun: true,
  mode: 'bilingual',
  lang: 'zh',
  learn: true,
  shadow: false,
  shadowOff: false,
  engine: 'auto',
  apiBase: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  zhScale: 1,
  pricing: {},
  exportOptions: {
    paper: 'A4',
    fontSize: 16,
    margin: 18,
    includeNotes: true,
    includeOriginal: true
  }
};

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */

async function getSettings() {
  const res = await chrome.storage.local.get(SETTINGS_KEY);
  return Object.assign({}, DEFAULTS, res ? res[SETTINGS_KEY] || {} : {});
}

async function setSettings(patch) {
  const current = await getSettings();
  const next = Object.assign({}, current, patch);
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/**
 * 开关按网站记住。键是主机名（含 www、不含路径）。
 * true：这个域名下次自动开。false 或缺失：保持关。
 * 不再用 settings.enabled 把所有标签一起翻。
 */
function hostFromUrl(url) {
  return Text && Text.hostFromUrl ? Text.hostFromUrl(url) : '';
}

async function getSites() {
  const res = await chrome.storage.local.get(SITES_KEY);
  const map = res ? res[SITES_KEY] : null;
  return map && typeof map === 'object' ? map : {};
}

function isSiteOn(sites, host) {
  return !!(host && sites && sites[host] === true);
}

async function isSiteEnabled(host) {
  const sites = await getSites();
  return isSiteOn(sites, host);
}

async function setSiteEnabled(host, on) {
  const sites = await getSites();
  if (!host) return sites;
  sites[host] = on === true;
  await chrome.storage.local.set({ [SITES_KEY]: sites });
  return sites;
}

async function setTabBadge(tabId, on) {
  if (tabId == null) return;
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#8a8e99', tabId });
    await chrome.action.setBadgeText({ text: on ? '译' : '', tabId });
  } catch (e) {
    /* ignore */
  }
}

async function clearGlobalBadge() {
  try {
    await chrome.action.setBadgeText({ text: '' });
  } catch (e) {
    /* ignore */
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const res = await chrome.storage.local.get(SETTINGS_KEY);
  if (!res || !res[SETTINGS_KEY]) await chrome.storage.local.set({ [SETTINGS_KEY]: DEFAULTS });
  clearGlobalBadge();
  try {
    const maybe = chrome.action.setTitle({ title: 'Gloss · 夹译' });
    if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
  } catch (e) {
    /* ignore */
  }
});

chrome.runtime.onStartup.addListener(() => clearGlobalBadge());

/* ------------------------------------------------------------------ */
/* 缓存（内存 LRU，Service Worker 重启后自动失效）                      */
/* ------------------------------------------------------------------ */

const CACHE_LIMIT = 4000;
const memo = new Map();

function cacheGet(key) {
  if (!memo.has(key)) return undefined;
  const val = memo.get(key);
  memo.delete(key);
  memo.set(key, val);
  return val;
}

function cacheSet(key, value) {
  if (memo.has(key)) memo.delete(key);
  memo.set(key, value);
  if (memo.size > CACHE_LIMIT) {
    const oldest = memo.keys().next().value;
    memo.delete(oldest);
  }
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 网络错误和 429 可以再试。401 / 403 不重试。 */
function isRetryableError(err) {
  const msg = String((err && err.message) || err || '');
  if (/\b401\b|\b403\b|unauthorized|forbidden/i.test(msg)) return false;
  return /failed to fetch|networkerror|network request|load failed|timeout|timed out|超时|abort|\b429\b|rate limit|too many requests|请求过于频繁/i.test(msg);
}

async function withRetry(fn, attempts) {
  const n = attempts || 3;
  let last;
  for (let i = 0; i < n; i += 1) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!isRetryableError(e) || i === n - 1) throw e;
      await sleep(250 * (i + 1));
    }
  }
  throw last;
}

const LANG_NAMES = {
  zh: ['简体中文', 'Simplified Chinese', 'zh-CN'],
  'zh-Hant': ['繁体中文', 'Traditional Chinese', 'zh-TW'],
  ja: ['日语', 'Japanese', 'ja'],
  ko: ['韩语', 'Korean', 'ko'],
  es: ['西班牙语', 'Spanish', 'es'],
  fr: ['法语', 'French', 'fr'],
  de: ['德语', 'German', 'de'],
  ru: ['俄语', 'Russian', 'ru']
};

function langNames(lang) {
  return LANG_NAMES[lang] || [lang, lang, lang];
}

function normalizeLang(lang) {
  const s = String(lang || 'zh');
  if (/^zh(-|_)?(hant|tw|hk|mo)$/i.test(s)) return 'zh-Hant';
  if (/^zh/i.test(s)) return 'zh';
  const base = s.toLowerCase().split(/[-_]/)[0];
  if (LANG_NAMES[base]) return base;
  return s || 'zh';
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    for (;;) {
      const i = cursor;
      cursor += 1;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function describeError(err) {
  const msg = String((err && err.message) || err || '未知错误');
  if (/Failed to fetch|NetworkError|load failed/i.test(msg)) return '网络请求失败，可能是网络不通或接口被拦截';
  if (/timeout|超时/i.test(msg)) return '请求超时';
  if (/abort/i.test(msg)) return '请求被中止或超时';
  if (/401|Unauthorized|invalid.*key/i.test(msg)) return 'API Key 无效或未配置';
  if (/402|insufficient|余额/i.test(msg)) return 'API 余额不足';
  if (/429|rate limit/i.test(msg)) return '请求过于频繁，请稍后重试';
  if (/403|Forbidden/i.test(msg)) return '接口拒绝访问（403）';
  if (/user gesture|NotAllowedError/i.test(msg)) return '需要先下载离线翻译包，请在页面右下角点击「下载并启用」';
  return msg;
}

/* ------------------------------------------------------------------ */
/* 引擎：Chrome 内置翻译（离线模型）                                    */
/* ------------------------------------------------------------------ */

let offscreenReady = null;

async function ensureOffscreen() {
  if (typeof chrome.offscreen === 'undefined') throw new Error('当前浏览器不支持 offscreen API');
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  if (!offscreenReady) {
    offscreenReady = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['DOM_PARSER'],
        justification: '在后台页面调用 Chrome 内置翻译模型，进行离线双语翻译'
      })
      .finally(() => {
        offscreenReady = null;
      });
  }
  await offscreenReady;
}

async function callOffscreen(payload, timeoutMs) {
  await ensureOffscreen();
  const send = () => chrome.runtime.sendMessage(Object.assign({ channel: 'dsbt:offscreen' }, payload));
  const race = (p, ms) => {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
  };

  try {
    return await race(send(), timeoutMs || 60000);
  } catch (e) {
    // offscreen 文档可能刚创建、监听器尚未注册，重试一次
    if (/Receiving end does not exist|Could not establish connection/i.test(String(e && e.message))) {
      await sleep(400);
      return race(send(), timeoutMs || 60000);
    }
    throw e;
  }
}

let availabilityCache = { at: 0, lang: '', value: '' };

async function builtinAvailability(lang, maxAgeMs) {
  const fresh = availabilityCache.lang === lang && Date.now() - availabilityCache.at < (maxAgeMs || 60000);
  if (fresh) return availabilityCache.value;
  let value = 'unsupported';
  try {
    const res = await callOffscreen({ type: 'availability', lang }, 15000);
    value = (res && res.ok && res.availability) || 'unsupported';
  } catch (e) {
    value = 'unsupported';
  }
  availabilityCache = { at: Date.now(), lang, value };
  return value;
}

async function builtinTranslate(texts, lang) {
  const res = await callOffscreen({ type: 'translate', texts, lang }, 180000);
  if (!res || !res.ok) {
    const message = (res && res.error) || 'Chrome 内置翻译不可用';
    const err = new Error(message);
    if (/user gesture|NotAllowedError/i.test(message)) err.needsGesture = true;
    throw err;
  }
  return res.results;
}

/* ------------------------------------------------------------------ */
/* 引擎：Google 免费接口                                               */
/* ------------------------------------------------------------------ */

let googleProbeCache = { at: 0, ok: false };

async function googleTranslateOne(text, lang) {
  const tl = langNames(lang)[2];
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' +
    encodeURIComponent(tl) +
    '&dt=t&q=' +
    encodeURIComponent(text);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error('Google 接口返回 HTTP ' + r.status);
    const data = await r.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Google 接口返回格式异常');
    return data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('');
  } finally {
    clearTimeout(timer);
  }
}

async function googleTranslate(texts, lang) {
  const errors = [];
  const out = await mapPool(texts, 5, async (text) => {
    try {
      const value = await withRetry(() => googleTranslateOne(text, lang), 3);
      if (!String(value || '').trim()) {
        errors.push(new Error('Google 返回空译文'));
        return '';
      }
      return value;
    } catch (e) {
      errors.push(e);
      return '';
    }
  });
  if (errors.length) {
    const err = new Error(describeError(errors[0]));
    err.partialResults = out;
    err.retryable = errors.some((e) => isRetryableError(e) || /空译文/.test(String((e && e.message) || e)));
    throw err;
  }
  return out;
}

async function probeGoogle() {
  const now = Date.now();
  if (now - googleProbeCache.at < 10 * 60 * 1000) return googleProbeCache.ok;
  let ok = false;
  try {
    ok = await Promise.race([
      googleTranslateOne('Settings', 'zh').then((r) => !!r),
      sleep(3000).then(() => false)
    ]);
  } catch (e) {
    ok = false;
  }
  googleProbeCache = { at: now, ok };
  return ok;
}

/* ------------------------------------------------------------------ */
/* 引擎：自定义 OpenAI 兼容接口（DeepSeek / 通义 / 本地 Ollama …）      */
/* ------------------------------------------------------------------ */

function chatEndpoint(base) {
  const b = String(base || '').trim().replace(/\/+$/, '');
  if (!b) throw new Error('未配置 API 地址');
  if (/\/chat\/completions$/i.test(b)) return b;
  return b + '/chat/completions';
}

function parseJsonLoose(content) {
  const text = String(content || '').trim();
  try {
    return JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch (e2) {
        /* fallthrough */
      }
    }
    return null;
  }
}

function proseSystemPrompt(lang) {
  const key = normalizeLang(lang);
  const name = (LANG_NAMES[key] || [String(lang || ''), String(lang || ''), String(lang || '')])[0];
  const lines = [];
  if (key === 'zh') {
    lines.push('你在给正在看英文原文的人补一句中文。');
    lines.push('用口语写出这句在说什么，句子短，顺，像在旁边解释，不要像公告或教科书。');
    lines.push('按中文自己的说法重讲。不要搬英文的被动和长从句，不要写「被…所」「通过…来」。');
  } else if (key === 'zh-Hant') {
    lines.push('你在给正在看英文原文的人补一句繁体中文。');
    lines.push('用口语写出这句在说什么，句子短，顺，像在旁边解释，不要像公告或教科书。');
    lines.push('按繁体中文自己的说法重讲。不要搬英文的被动和长从句，不要写「被…所」「通过…来」。');
  } else {
    lines.push('你在给正在看原文的人补一句' + name + '。');
    lines.push('句子用' + name + '口语来写，要短，像在旁边解释，不要像公告或教科书。不要写成中文。');
    lines.push('按' + name + '自己的说法重讲，不要把英文的被动和长从句原样搬过来。');
  }
  lines.push('术语、产品名、人名、代码、网址和数字按原文留下，不要翻译，也不要音译。');
  lines.push('{{0}} 这类占位符原样保留。');
  lines.push('不要加开头，不要总结，不要写「意为」「该」「进行」。');
  lines.push('只返回 JSON：{"translations":["…"]}，条数和顺序与输入相同。');
  return lines.join('\n');
}

function glossSystemPrompt(lang) {
  const key = normalizeLang(lang);
  const name = key === 'zh' ? '中文' : key === 'zh-Hant' ? '繁体中文' : (LANG_NAMES[key] || [String(lang || '')])[0];
  const line = key === 'zh' || key === 'zh-Hant'
    ? '只给一个最常用的' + name + '说法，不要造句，不要解释，不要写「指的是」「意为」。'
    : '只给一个最常用的' + name + '说法，不要造句，不要解释，不要写成中文。';
  return [
    '每个字符串是一个英文词，或两三个词的搭配。',
    line,
    '产品名和人名原样保留。',
    '只返回 JSON：{"translations":["…"]}，条数和顺序与输入相同。'
  ].join('\n');
}

async function customTranslate(texts, lang, settings, purpose) {
  const endpoint = chatEndpoint(settings.apiBase);
  const gloss = purpose === 'gloss';
  const system = gloss ? glossSystemPrompt(lang) : proseSystemPrompt(lang);

  const body = {
    model: settings.model || 'deepseek-chat',
    temperature: gloss ? 0 : 0.3,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify({ texts }) }
    ],
    stream: false,
    response_format: { type: 'json_object' }
  };

  async function request(payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + (settings.apiKey || '')
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      if (!r.ok) {
        const detail = await r.text().catch(() => '');
        throw new Error('HTTP ' + r.status + (detail ? ' — ' + detail.slice(0, 200) : ''));
      }
      return r.json();
    } finally {
      clearTimeout(timer);
    }
  }

  let data;
  try {
    data = await withRetry(() => request(body), 3);
  } catch (e) {
    // 某些兼容接口不支持 temperature 或 response_format，去掉后重试。401 不会进到这里。
    if (!/\b400\b|response_format|json_object|temperature/i.test(String(e.message))) throw e;
    const withoutTemp = Object.assign({}, body);
    delete withoutTemp.temperature;
    try {
      data = await withRetry(() => request(withoutTemp), 3);
    } catch (e2) {
      if (!/\b400\b|response_format|json_object/i.test(String(e2.message))) throw e2;
      delete withoutTemp.response_format;
      data = await withRetry(() => request(withoutTemp), 3);
    }
  }

  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  const parsed = parseJsonLoose(content);
  const list = parsed && (Array.isArray(parsed) ? parsed : parsed.translations);
  if (!Array.isArray(list)) throw new Error('接口返回内容不是预期的 JSON 数组');
  const out = texts.map((_, i) => (typeof list[i] === 'string' ? list[i] : ''));
  if (out.some((item) => !String(item || '').trim())) {
    const err = new Error(out.some(Boolean) ? '接口有条目没有译文' : '接口未返回译文');
    err.partialResults = out;
    err.retryable = true;
    throw err;
  }
  return { results: out, usage: (data && data.usage) || null, model: body.model };
}

/* ------------------------------------------------------------------ */
/* 引擎调度                                                            */
/* ------------------------------------------------------------------ */

async function resolveEngine(settings) {
  if (settings.engine && settings.engine !== 'auto') return settings.engine;
  const lang = normalizeLang(settings.lang);

  // 自动模式永远不走自定义 API。填了 Key 也要手动选「自定义 API」才会计费。
  // 顺序：已下载的内置模型 → Google → 回落到内置并提示下载。
  const avail = await builtinAvailability(lang);
  if (avail === 'available') return 'builtin';
  if (await probeGoogle()) return 'google';
  return 'builtin';
}

function protectText(text) {
  if (!Text || typeof Text.maskProperNouns !== 'function') return { text: String(text || ''), slots: [] };
  return Text.maskProperNouns(text);
}

function restoreText(text, slots) {
  if (!Text || typeof Text.restoreProperNouns !== 'function') return text;
  return Text.restoreProperNouns(text, slots);
}

async function translateWith(engine, texts, lang, settings, purpose) {
  if (engine === 'builtin') {
    return { results: await builtinTranslate(texts, lang), usage: null, model: 'builtin' };
  }
  if (engine === 'google') {
    return { results: await googleTranslate(texts, lang), usage: null, model: 'google' };
  }
  if (engine === 'custom') return customTranslate(texts, lang, settings, purpose);
  throw new Error('未知翻译引擎：' + engine);
}

function overrideKey(lang, text) {
  return normalizeLang(lang) + '\n' + String(text || '');
}

async function readOverrides() {
  const res = await chrome.storage.local.get(OVERRIDES_KEY);
  const map = res && res[OVERRIDES_KEY];
  return map && typeof map === 'object' ? map : {};
}

function overrideText(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry.trim();
  return String(entry.zh || '').trim();
}

async function setOverride({ lang, text, zh, url }) {
  const src = String(text || '');
  const value = String(zh || '').trim();
  if (!src || !value) return { ok: false, error: '缺少原文或译文' };
  const all = await readOverrides();
  all[overrideKey(lang, src)] = { zh: value, url: String(url || ''), at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 2000) {
    keys
      .sort((a, b) => ((all[a] && all[a].at) || 0) - ((all[b] && all[b].at) || 0))
      .slice(0, keys.length - 2000)
      .forEach((key) => delete all[key]);
  }
  await chrome.storage.local.set({ [OVERRIDES_KEY]: all });
  return { ok: true };
}

async function clearOverridesForPage(url) {
  const page = Text && Text.notePageKey ? Text.notePageKey(url) : '';
  if (!page) return { ok: true };
  const all = await readOverrides();
  const next = {};
  Object.keys(all).forEach((key) => {
    const entry = all[key];
    const entryUrl = entry && typeof entry === 'object' ? entry.url : '';
    const entryPage = entryUrl && Text && Text.notePageKey ? Text.notePageKey(entryUrl) : '';
    if (entryPage === page) return;
    next[key] = entry;
  });
  await chrome.storage.local.set({ [OVERRIDES_KEY]: next });
  return { ok: true };
}

async function addVocab({ word, zh, url }) {
  const w = String(word || '').trim();
  const z = String(zh || '').trim();
  if (!w || !z) return { ok: false, error: '缺少生词' };
  const res = await chrome.storage.local.get(VOCAB_KEY);
  const list = Array.isArray(res && res[VOCAB_KEY]) ? res[VOCAB_KEY] : [];
  const key = w.toLowerCase();
  const next = list.filter((item) => String((item && item.word) || '').toLowerCase() !== key);
  next.unshift({ word: w, zh: z, url: String(url || ''), at: Date.now() });
  const capped = next.slice(0, 500);
  await chrome.storage.local.set({ [VOCAB_KEY]: capped });
  return { ok: true, count: capped.length };
}

async function handleTranslate(msg) {
  const texts = Array.isArray(msg.texts) ? msg.texts.map((t) => String(t == null ? '' : t)) : [];
  if (!texts.length) return { ok: true, results: [], engine: 'none' };

  const settings = await getSettings();
  const lang = normalizeLang(msg.lang || settings.lang);
  const purpose = msg && msg.purpose === 'gloss' ? 'gloss' : 'prose';

  let engine;
  try {
    engine = await resolveEngine(settings);
  } catch (e) {
    return { ok: false, error: describeError(e), engine: 'none', retryable: isRetryableError(e) };
  }

  const prepared = texts.map((text) => protectText(text));
  const results = new Array(texts.length).fill('');
  const missing = [];
  const overrides = await readOverrides();
  texts.forEach((text, i) => {
    const custom = overrideText(overrides[overrideKey(lang, text)]);
    if (custom) {
      results[i] = custom;
      return;
    }
    const hit = cacheGet(engine + '|' + lang + '|' + purpose + '|' + text);
    if (hit !== undefined) results[i] = hit;
    else missing.push(i);
  });

  if (missing.length) {
    const jobs = [];
    const seen = new Set();
    for (const i of missing) {
      const t = texts[i];
      if (!t || seen.has(t)) continue;
      seen.add(t);
      jobs.push({ text: t, masked: prepared[i].text, slots: prepared[i].slots });
    }

    const applyOutputs = (outList) => {
      const map = new Map();
      const restored = [];
      jobs.forEach((job, i) => {
        const raw = String((outList && outList[i]) || '').trim();
        const zh = raw ? restoreText(raw, job.slots) : '';
        restored.push(zh);
        if (zh) {
          map.set(job.text, zh);
          cacheSet(engine + '|' + lang + '|' + purpose + '|' + job.text, zh);
        }
      });
      missing.forEach((i) => {
        const zh = map.get(texts[i]);
        if (zh) results[i] = zh;
      });
      return restored;
    };

    let payload;
    try {
      payload = await translateWith(engine, jobs.map((job) => job.masked), lang, settings, purpose);
    } catch (e) {
      const partial = e && Array.isArray(e.partialResults) ? e.partialResults : null;
      if (partial) {
        const restored = applyOutputs(partial);
        try {
          await recordUsage({
            engine,
            model: (e && e.model) || settings.model || engine,
            inputs: jobs.map((job) => job.text),
            outputs: restored,
            usage: null,
            settings
          });
        } catch (err) {
          /* 统计失败不影响翻译本身 */
        }
        return {
          ok: false,
          partial: true,
          results,
          error: describeError(e),
          retryable: !!(e && e.retryable),
          engine,
          needsGesture: !!(e && e.needsGesture)
        };
      }
      return {
        ok: false,
        error: describeError(e),
        engine,
        needsGesture: !!(e && e.needsGesture),
        retryable: !!(e && e.retryable) || isRetryableError(e)
      };
    }

    const restored = applyOutputs(payload.results);

    try {
      await recordUsage({
        engine,
        model: payload.model || settings.model || engine,
        inputs: jobs.map((job) => job.text),
        outputs: restored,
        usage: payload.usage,
        settings
      });
    } catch (e) {
      /* 统计失败不影响翻译本身 */
    }
  }

  return { ok: true, results, engine };
}

async function diagnose() {
  const settings = await getSettings();
  const lang = normalizeLang(settings.lang);
  const availability = await builtinAvailability(lang);
  const googleOk = await probeGoogle();
  return {
    ok: true,
    engine: await resolveEngine(settings).catch(() => 'none'),
    builtin: availability,
    google: googleOk,
    custom: Boolean(settings.apiKey && settings.apiBase),
    model: settings.model,
    apiBase: settings.apiBase
  };
}

/* ------------------------------------------------------------------ */
/* Token 用量与花费统计                                                 */
/* ------------------------------------------------------------------ */

const USAGE_DAYS_KEPT = 60;

function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function emptyBucket() {
  return { requests: 0, prompt: 0, completion: 0, cost: 0 };
}

function addInto(bucket, add) {
  bucket.requests += add.requests || 0;
  bucket.prompt += add.prompt || 0;
  bucket.completion += add.completion || 0;
  bucket.cost += add.cost || 0;
  return bucket;
}

async function readUsage() {
  const res = await chrome.storage.local.get(USAGE_KEY);
  const raw = (res && res[USAGE_KEY]) || {};
  return {
    version: 1,
    total: Object.assign(emptyBucket(), raw.total || {}),
    byDay: raw.byDay && typeof raw.byDay === 'object' ? raw.byDay : {},
    byDayModel: raw.byDayModel && typeof raw.byDayModel === 'object' ? raw.byDayModel : {},
    byModel: raw.byModel && typeof raw.byModel === 'object' ? raw.byModel : {},
    byEngine: raw.byEngine && typeof raw.byEngine === 'object' ? raw.byEngine : {},
    updatedAt: raw.updatedAt || 0
  };
}

/**
 * 记录一次翻译请求的 token 与花费。
 * 优先用接口返回的 usage，缺失时按字符估算；单价取用户覆盖值或内置参考价。
 */
async function recordUsage({ engine, model, inputs, outputs, usage, settings }) {
  const settingsNow = settings || (await getSettings());
  const inputText = (inputs || []).join('\n');
  const outputText = (outputs || []).map((x) => String(x == null ? '' : x)).join('\n');

  const promptTokens =
    usage && Number(usage.prompt_tokens) > 0 ? Number(usage.prompt_tokens) : Price.estimateTokens(inputText);
  const completionTokens =
    usage && Number(usage.completion_tokens) > 0
      ? Number(usage.completion_tokens)
      : Price.estimateTokens(outputText);

  const price = Price.resolvePrice(model, settingsNow.pricing);
  const cost = Price.costOf({ promptTokens, completionTokens }, price);
  const entry = { requests: 1, prompt: promptTokens, completion: completionTokens, cost };

  const u = await readUsage();
  addInto(u.total, entry);
  const day = todayKey();
  if (!u.byDay[day]) u.byDay[day] = emptyBucket();
  addInto(u.byDay[day], entry);
  if (!u.byDayModel[day]) u.byDayModel[day] = {};
  if (!u.byDayModel[day][model]) u.byDayModel[day][model] = emptyBucket();
  addInto(u.byDayModel[day][model], entry);
  if (!u.byModel[model]) u.byModel[model] = emptyBucket();
  addInto(u.byModel[model], entry);
  if (!u.byEngine[engine]) u.byEngine[engine] = emptyBucket();
  addInto(u.byEngine[engine], entry);

  const days = Object.keys(u.byDay).sort();
  if (days.length > USAGE_DAYS_KEPT) {
    days.slice(0, days.length - USAGE_DAYS_KEPT).forEach((d) => {
      delete u.byDay[d];
      delete u.byDayModel[d];
    });
  }
  u.updatedAt = Date.now();
  await chrome.storage.local.set({ [USAGE_KEY]: u });
  return u;
}

function costOfBucket(bucket, modelName, pricing) {
  const price = Price.resolvePrice(modelName, pricing);
  return Price.costOf(
    { promptTokens: bucket && bucket.prompt, completionTokens: bucket && bucket.completion },
    price
  );
}

async function usageSummary() {
  const settingsNow = await getSettings();
  const u = await readUsage();
  const day = todayKey();
  const today = Object.assign(emptyBucket(), u.byDay[day] || {});
  const models = Object.keys(u.byModel).map((name) => {
    const price = Price.resolvePrice(name, settingsNow.pricing);
    return {
      model: name,
      bucket: u.byModel[name],
      price,
      // 用当前单价重算，改价后历史金额也会跟着更新
      cost: costOfBucket(u.byModel[name], name, settingsNow.pricing)
    };
  });
  const totalCost = models.reduce((sum, row) => sum + (Number(row.cost) || 0), 0);
  const dayModels = u.byDayModel && u.byDayModel[day];
  let todayCost = today.cost;
  // 没有按模型拆开的旧记录，继续用当时存下的金额。
  if (dayModels && typeof dayModels === 'object' && Object.keys(dayModels).length) {
    todayCost = Object.keys(dayModels).reduce(
      (sum, name) => sum + costOfBucket(dayModels[name], name, settingsNow.pricing),
      0
    );
  }
  return {
    ok: true,
    today: Object.assign({}, today, { cost: todayCost }),
    total: Object.assign({}, u.total, { cost: totalCost }),
    byDay: u.byDay,
    models,
    engines: u.byEngine,
    pricing: settingsNow.pricing || {},
    defaults: Price.DEFAULT_PRICES,
    updatedAt: u.updatedAt
  };
}

/* ------------------------------------------------------------------ */
/* 导出：把文档模型交给导出页                                          */
/* ------------------------------------------------------------------ */

async function openExport(payload) {
  const settingsNow = await getSettings();
  const options = Object.assign({}, settingsNow.exportOptions, (payload && payload.options) || {});
  await chrome.storage.local.set({ [SETTINGS_KEY]: Object.assign({}, settingsNow, { exportOptions: options }) });
  await chrome.storage.session.set({ 'dsbt:export': { model: payload.model || {}, options, at: Date.now() } });
  await chrome.tabs.create({ url: chrome.runtime.getURL('export.html') });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 消息路由                                                            */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.channel === 'dsbt:offscreen') return; // 交给 offscreen 处理

  if (msg.type === 'dsbt:translate') {
    handleTranslate(msg)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e), engine: 'none' }));
    return true;
  }

  if (msg.type === 'dsbt:diagnose') {
    diagnose()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:test') {
    handleTranslate({ texts: [msg.text || 'Settings'], lang: (msg && msg.lang) || 'zh' })
      .then((res) => sendResponse({ ok: res.ok, engine: res.engine, text: res.ok ? res.results[0] : '', error: res.error }))
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:usage:get') {
    usageSummary()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:usage:reset') {
    chrome.storage.local
      .set({ [USAGE_KEY]: null })
      .then(() => usageSummary())
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:export:open') {
    openExport(msg)
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:settings:get') {
    getSettings().then(sendResponse);
    return true;
  }

  if (msg.type === 'dsbt:settings:set') {
    setSettings(msg.patch || {})
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:site-enabled') {
    const host = hostFromUrl((sender && sender.tab && sender.tab.url) || '');
    isSiteEnabled(host).then((on) => sendResponse({ ok: true, on: on === true }));
    return true;
  }

  if (msg.type === 'dsbt:badge') {
    const tabId = msg.tabId != null ? msg.tabId : sender && sender.tab && sender.tab.id;
    setTabBadge(tabId, msg.on === true);
    return;
  }

  if (msg.type === 'dsbt:override:set') {
    setOverride(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:overrides:clear-page') {
    clearOverridesForPage(msg.url || '').then(sendResponse).catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }

  if (msg.type === 'dsbt:vocab:add') {
    addVocab(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: describeError(e) }));
    return true;
  }
});

/* ------------------------------------------------------------------ */
/* 快捷键                                                              */
/* ------------------------------------------------------------------ */

/** 快捷键落在内嵌框架里时，只翻那一个框架，不改网站记忆。 */
async function focusedContentFrame(tabId) {
  try {
    if (!chrome.scripting || typeof chrome.scripting.executeScript !== 'function') {
      return { top: true, frameId: 0 };
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        let top = true;
        try {
          top = window.top === window;
        } catch (e) {
          top = false;
        }
        return { focused: document.hasFocus(), top };
      }
    });
    const hit = (results || []).find((r) => r && r.result && r.result.focused && r.result.top === false);
    if (hit && hit.frameId != null) return { top: false, frameId: hit.frameId };
    return { top: true, frameId: 0 };
  } catch (e) {
    return { top: true, frameId: 0 };
  }
}

async function handleCommand(command) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || tab.id == null) return;
  if (command === 'toggle-translate') {
    const frame = await focusedContentFrame(tab.id);
    if (frame && frame.top === false && frame.frameId != null) {
      chrome.tabs.sendMessage(tab.id, { type: 'dsbt:frame-toggle' }, { frameId: frame.frameId }).catch(() => {});
      return;
    }
    const host = hostFromUrl(tab.url || '');
    if (!host) return;
    const on = await isSiteEnabled(host);
    await setSiteEnabled(host, !on);
    await setTabBadge(tab.id, !on);
    return;
  }
  if (command === 'rescan-page') {
    chrome.tabs.sendMessage(tab.id, { type: 'dsbt:rescan' }, { frameId: 0 }).catch(() => {});
    return;
  }
  if (command === 'export-page') {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'dsbt:export' }, { frameId: 0 }).catch(() => null);
    if (res && res.ok && res.model && Array.isArray(res.model.items) && res.model.items.length) {
      await openExport({ model: res.model }).catch(() => {});
    } else {
      try {
        await chrome.action.setBadgeBackgroundColor({ color: '#b26a00', tabId: tab.id });
        await chrome.action.setBadgeText({ text: '无译文', tabId: tab.id });
        const host = hostFromUrl(tab.url || '');
        setTimeout(() => {
          isSiteEnabled(host).then((on) => setTabBadge(tab.id, on));
        }, 1600);
      } catch (e) {
        /* ignore */
      }
    }
  }
}

chrome.commands.onCommand.addListener((command) => {
  handleCommand(command).catch(() => {});
});