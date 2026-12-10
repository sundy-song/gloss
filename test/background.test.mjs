/**
 * background.js 逻辑测试：在 Node 里用假的 chrome.* 与 fetch 跑真实代码。
 * node test/background.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const source = fs.readFileSync(path.join(root, 'background.js'), 'utf8');

/* ---------------- 假 chrome ---------------- */

let store = {};

function createChrome() {
  const listeners = { onMessage: [], onInstalled: [], onStartup: [], onChanged: [] };
  return {
    storage: {
      local: {
        async get(key) {
          if (typeof key === 'string') return { [key]: store[key] };
          return Object.assign({}, store);
        },
        async set(obj) {
          const changed = {};
          for (const [k, v] of Object.entries(obj)) {
            changed[k] = { oldValue: store[k], newValue: v };
            store[k] = v;
          }
          listeners.onChanged.forEach((fn) => fn(changed, 'local'));
        }
      },
      session: {
        async get(key) {
          return { [key]: store['session:' + key] };
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) store['session:' + k] = v;
        }
      },
      onChanged: { addListener: (fn) => listeners.onChanged.push(fn) }
    },
    runtime: {
      getURL: (p) => 'chrome-extension://test/' + p,
      onInstalled: { addListener: (fn) => listeners.onInstalled.push(fn) },
      onStartup: { addListener: (fn) => listeners.onStartup.push(fn) },
      onMessage: { addListener: (fn) => listeners.onMessage.push(fn) },
      sendMessage: async (msg) => {
        if (msg && msg.channel === 'dsbt:offscreen') {
          if (msg.type === 'availability') return { ok: true, availability: offscreenAvailability };
          if (msg.type === 'translate') {
            offscreenMessages.push(msg);
            return { ok: true, results: (msg.texts || []).map(() => '') };
          }
        }
        return undefined;
      },
      lastError: null
    },
    action: {
      setBadgeText: async (opts) => {
        badgeOps.push(Object.assign({ kind: 'text' }, opts));
      },
      setBadgeBackgroundColor: async (opts) => {
        badgeOps.push(Object.assign({ kind: 'color' }, opts));
      },
      setTitle: async () => {}
    },
    commands: { onCommand: { addListener: () => {} } },
    tabs: {
      query: async () => tabsQueryResult,
      sendMessage: async (tabId, msg, opts) => {
        tabMessages.push({ tabId, msg, opts });
        return { ok: true };
      },
      create: async (opts) => {
        createTabCalls.push(opts);
        return { id: 1 };
      }
    },
    scripting: {
      executeScript: async () => scriptingResults
    },
    offscreen: {
      hasDocument: async () => true,
      createDocument: async () => {
        throw new Error('不应在本次测试中创建 offscreen 文档');
      }
    }
  };
}

/* ---------------- 假 fetch ---------------- */

let fetchCalls = [];
let createTabCalls = [];
let tabsQueryResult = [];
let scriptingResults = [{ frameId: 0, result: { focused: true, top: true } }];
let tabMessages = [];
let badgeOps = [];
let offscreenAvailability = 'unsupported';
let offscreenMessages = [];
let fetchImpl = async () => {
  throw new Error('fetch not stubbed');
};

const fakeFetch = async (url, init) => {
  fetchCalls.push({ url, init });
  return fetchImpl(url, init);
};

function loadBackground() {
  store = {
    'dsbt:settings': {
      enabled: true,
      mode: 'bilingual',
      lang: 'zh',
      engine: 'custom',
      apiBase: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model'
    }
  };
  fetchCalls = [];
  createTabCalls = [];
  tabsQueryResult = [];
  scriptingResults = [{ frameId: 0, result: { focused: true, top: true } }];
  tabMessages = [];
  badgeOps = [];
  offscreenAvailability = 'unsupported';
  offscreenMessages = [];
  const sandbox = {
    chrome: createChrome(),
    fetch: fakeFetch,
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    URL
  };
  vm.createContext(sandbox);
  // background.js 用 importScripts 加载 lib/pricing.js
  sandbox.importScripts = (...names) => {
    for (const name of names) {
      const file = path.join(root, name);
      vm.runInContext(fs.readFileSync(file, 'utf8'), sandbox, { filename: name });
    }
  };
  vm.runInContext(source, sandbox, { filename: 'background.js' });
  return sandbox;
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('FAIL  ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e));
    process.exitCode = 1;
  }
}

// vm 上下文里的数组/对象与主上下文原型不同，用 JSON 比较值
function same(actual, expected, msg) {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), msg);
}

function customResponse(payload) {
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        choices: [{ message: { content: JSON.stringify(payload) } }]
      };
    }
  };
}

console.log('custom 引擎');

await test('翻译多条并保持顺序', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const texts = JSON.parse(body.messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  const res = await ctx.handleTranslate({ texts: ['Hello', 'Save changes'] });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.engine, 'custom');
  same(res.results, ['译:Hello', '译:Save changes']);
});

await test('去重：相同文本只请求一次', async () => {
  const ctx = loadBackground();
  let sent = null;
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    sent = JSON.parse(body.messages[1].content).texts;
    return customResponse({ translations: sent.map((t) => '译:' + t) });
  };
  const res = await ctx.handleTranslate({ texts: ['Same', 'Same', 'Other'] });
  same(sent, ['Same', 'Other']);
  same(res.results, ['译:Same', '译:Same', '译:Other']);
});

await test('缓存：第二次不再发请求', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  await ctx.handleTranslate({ texts: ['Cached text'] });
  const before = fetchCalls.length;
  const res = await ctx.handleTranslate({ texts: ['Cached text'] });
  assert.equal(fetchCalls.length, before, '第二次不应再请求');
  same(res.results, ['译:Cached text']);
});

await test('API 401 时返回中文错误', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => ({
    ok: false,
    status: 401,
    async text() {
      return 'Unauthorized';
    }
  });
  const res = await ctx.handleTranslate({ texts: ['Hello'] });
  assert.equal(res.ok, false);
  assert.match(res.error, /Key|401|拒绝/);
});

await test('接口返回被代码块包裹的 JSON 也能解析', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [{ message: { content: '```json\n' + JSON.stringify({ translations: texts.map((t) => '译:' + t) }) + '\n```' } }]
        };
      }
    };
  };
  const res = await ctx.handleTranslate({ texts: ['Wrapped'] });
  assert.equal(res.ok, true);
  same(res.results, ['译:Wrapped']);
});

await test('接口少返回条目时保留已有译文，空的不算成功', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => customResponse({ translations: ['只有一个'] });
  const res = await ctx.handleTranslate({ texts: ['A', 'B'] });
  assert.equal(res.ok, false);
  assert.equal(res.partial, true);
  assert.equal(res.retryable, true);
  assert.equal(res.results[0], '只有一个');
  assert.equal(res.results[1], '');
});

await test('译文保留产品名和人名，句子其余部分仍翻译', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译文 ' + t) });
  };
  const sentence = 'The team shipped Claude after Sam Altman joined OpenAI.';
  const res = await ctx.handleTranslate({ texts: [sentence] });
  assert.equal(res.ok, true, JSON.stringify(res));
  const out = res.results[0];
  assert.ok(out.includes('Claude'), out);
  assert.ok(out.includes('Sam Altman'), out);
  assert.ok(out.includes('OpenAI'), out);
  assert.ok(out.includes('译文'), out);
  const sent = JSON.parse(JSON.parse(fetchCalls[0].init.body).messages[1].content).texts[0];
  assert.equal(sent.includes('OpenAI'), false, sent);
  assert.equal(sent.includes('Claude'), false, sent);
  assert.equal(sent.includes('Sam Altman'), false, sent);
  assert.match(JSON.parse(fetchCalls[0].init.body).messages[0].content, /产品名|人名/);
});

await test('正文和词卡使用不同的短提示，并带上温度', async () => {
  const ctx = loadBackground();
  const prose = [
    '你在给正在看英文原文的人补一句中文。',
    '用口语写出这句在说什么，句子短，顺，像在旁边解释，不要像公告或教科书。',
    '按中文自己的说法重讲。不要搬英文的被动和长从句，不要写「被…所」「通过…来」。',
    '术语、产品名、人名、代码、网址和数字按原文留下，不要翻译，也不要音译。',
    '{{0}} 这类占位符原样保留。',
    '不要加开头，不要总结，不要写「意为」「该」「进行」。',
    '只返回 JSON：{"translations":["…"]}，条数和顺序与输入相同。'
  ].join('\n');
  const gloss = [
    '每个字符串是一个英文词，或两三个词的搭配。',
    '只给一个最常用的中文说法，不要造句，不要解释，不要写「指的是」「意为」。',
    '产品名和人名原样保留。',
    '只返回 JSON：{"translations":["…"]}，条数和顺序与输入相同。'
  ].join('\n');
  assert.equal(ctx.proseSystemPrompt('zh'), prose);
  assert.equal(ctx.glossSystemPrompt('zh'), gloss);
  assert.equal(ctx.proseSystemPrompt('zh').includes('值得注意的是'), false);
  assert.equal(ctx.proseSystemPrompt('zh').includes('综上所述'), false);
  assert.equal(ctx.proseSystemPrompt('zh').includes('precise translation engine'), false);
  assert.match(ctx.proseSystemPrompt('ja'), /补一句日语/);
  assert.match(ctx.proseSystemPrompt('ja'), /不要写成中文/);
  assert.equal(ctx.proseSystemPrompt('ja').includes('补一句中文'), false);
  assert.match(ctx.glossSystemPrompt('ja'), /日语/);
  assert.match(ctx.glossSystemPrompt('ja'), /不要写成中文/);

  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const texts = JSON.parse(body.messages[1].content).texts;
    return customResponse({ translations: texts.map(() => '中文') });
  };
  await ctx.handleTranslate({ texts: ['Hello there'], purpose: 'prose' });
  const proseBody = JSON.parse(fetchCalls[0].init.body);
  assert.equal(proseBody.messages[0].content, prose);
  assert.equal(proseBody.temperature, 0.3);

  await ctx.handleTranslate({ texts: ['working memory'], purpose: 'gloss' });
  const glossBody = JSON.parse(fetchCalls[1].init.body);
  assert.equal(glossBody.messages[0].content, gloss);
  assert.equal(glossBody.temperature, 0);
});

await test('temperature 被拒绝时去掉再试', async () => {
  const ctx = loadBackground();
  let n = 0;
  fetchImpl = async (url, init) => {
    n += 1;
    const body = JSON.parse(init.body);
    if (n === 1) {
      assert.equal(body.temperature, 0.3);
      return { ok: false, status: 400, async text() { return 'temperature unsupported'; } };
    }
    assert.equal(body.temperature, undefined);
    const texts = JSON.parse(body.messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  const res = await ctx.handleTranslate({ texts: ['Hello there'], purpose: 'prose' });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(n, 2);
});

await test('Google 和内置请求不带文风提示', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'google';
  fetchImpl = async (url) => {
    assert.match(String(url), /translate\.googleapis\.com/);
    assert.equal(String(url).includes('补一句'), false);
    assert.equal(String(url).includes('temperature'), false);
    return googlePayload('译文');
  };
  const googleRes = await ctx.handleTranslate({ texts: ['Hello there'], purpose: 'prose' });
  assert.equal(googleRes.ok, true, JSON.stringify(googleRes));
  assert.equal(googleRes.engine, 'google');

  store['dsbt:settings'].engine = 'builtin';
  offscreenAvailability = 'available';
  const builtinRes = await ctx.handleTranslate({ texts: ['Hello there'], purpose: 'gloss' });
  assert.equal(builtinRes.engine, 'builtin');
  assert.ok(offscreenMessages.length >= 1);
  offscreenMessages.forEach((msg) => {
    assert.equal(msg.system, undefined);
    assert.equal(msg.temperature, undefined);
    assert.equal(JSON.stringify(msg).includes('补一句'), false);
  });
});

await test('请求体包含目标语言与模型名', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map(() => '中文') });
  };
  await ctx.handleTranslate({ texts: ['Hello'], lang: 'zh-Hant' });
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.model, 'test-model');
  assert.match(body.messages[0].content, /繁体|Traditional/);
  assert.equal(fetchCalls[0].url, 'https://api.example.com/v1/chat/completions');
  assert.equal(fetchCalls[0].init.headers.Authorization, 'Bearer sk-test');
});

await test('parseJsonLoose 容错', async () => {
  const ctx = loadBackground();
  same(ctx.parseJsonLoose('前言 {"a":1} 后记'), { a: 1 });
  assert.equal(ctx.parseJsonLoose('完全不是 JSON'), null);
});

await test('chatEndpoint 处理已带路径的地址', async () => {
  const ctx = loadBackground();
  assert.equal(ctx.chatEndpoint('https://x.com/v1/'), 'https://x.com/v1/chat/completions');
  assert.equal(ctx.chatEndpoint('https://x.com/v1/chat/completions'), 'https://x.com/v1/chat/completions');
  assert.throws(() => ctx.chatEndpoint(''));
});

console.log('\n自动引擎与按网站开关');

function googlePayload(text) {
  return {
    ok: true,
    status: 200,
    async json() {
      return [[[text, 'src', null, null]]];
    }
  };
}

await test('自动模式：内置模型已下载时用内置，不看 Key', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'auto';
  offscreenAvailability = 'available';
  fetchImpl = async () => {
    throw new Error('不应访问网络');
  };
  const engine = await ctx.resolveEngine(await ctx.getSettings());
  assert.equal(engine, 'builtin');
  assert.equal(fetchCalls.length, 0);
});

await test('自动模式：内置未下载时用 Google，即使填了 Key', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'auto';
  offscreenAvailability = 'unsupported';
  fetchImpl = async (url) => {
    assert.match(String(url), /translate\.googleapis\.com/);
    return googlePayload('设置');
  };
  const engine = await ctx.resolveEngine(await ctx.getSettings());
  assert.equal(engine, 'google');
  assert.ok(fetchCalls.every((call) => String(call.url).includes('googleapis')));
});

await test('自动模式：内置和 Google 都不可用时回落内置，不调用自定义 API', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'auto';
  offscreenAvailability = 'unsupported';
  fetchImpl = async (url) => {
    if (String(url).includes('api.example.com')) throw new Error('不应调用自定义 API');
    throw new Error('network');
  };
  const res = await ctx.handleTranslate({ texts: ['Hello there'] });
  assert.equal(res.engine, 'builtin');
  assert.ok(!fetchCalls.some((call) => String(call.url).includes('api.example.com')));
});

await test('手动选择自定义 API 才使用 Key', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'custom';
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  const res = await ctx.handleTranslate({ texts: ['Hello there'] });
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'custom');
  assert.match(fetchCalls[0].url, /api\.example\.com/);
});

await test('开关按网站记住，不改全局 enabled', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].enabled = false;
  await ctx.setSiteEnabled('docs.example.com', true);
  assert.equal(await ctx.isSiteEnabled('docs.example.com'), true);
  assert.equal(await ctx.isSiteEnabled('mail.example.com'), false);
  assert.equal((await ctx.getSettings()).enabled, false);
  await ctx.setSiteEnabled('docs.example.com', false);
  assert.equal(await ctx.isSiteEnabled('docs.example.com'), false);
});

await test('Alt+T 切换当前网站，角标跟着这个标签', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].enabled = false;
  tabsQueryResult = [{ id: 4, url: 'https://Docs.Example.com/guide' }];
  scriptingResults = [{ frameId: 0, result: { focused: true, top: true } }];
  await ctx.handleCommand('toggle-translate');
  assert.equal(store['dsbt:sites']['docs.example.com'], true);
  assert.equal(store['dsbt:settings'].enabled, false);
  assert.ok(badgeOps.some((op) => op.kind === 'text' && op.text === '译' && op.tabId === 4));
  await ctx.handleCommand('toggle-translate');
  assert.equal(store['dsbt:sites']['docs.example.com'], false);
  assert.equal(await ctx.isSiteEnabled('other.example.com'), false);
});

await test('Alt+T 在 iframe 里只翻该框架，不写网站记忆', async () => {
  const ctx = loadBackground();
  tabsQueryResult = [{ id: 4, url: 'https://news.example.com/a' }];
  scriptingResults = [
    { frameId: 0, result: { focused: false, top: true } },
    { frameId: 7, result: { focused: true, top: false } }
  ];
  await ctx.handleCommand('toggle-translate');
  assert.equal(store['dsbt:sites'], undefined);
  assert.equal(tabMessages.length, 1);
  assert.equal(tabMessages[0].msg.type, 'dsbt:frame-toggle');
  assert.equal(tabMessages[0].opts.frameId, 7);
  assert.equal(tabMessages[0].tabId, 4);
});

console.log('\n用量统计');

await test('翻译后记录 token 与花费', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  await ctx.handleTranslate({ texts: ['Hello world', 'Save changes'] });
  const usage = store['dsbt:usage'];
  assert.ok(usage, '应写入用量');
  assert.equal(usage.total.requests, 1);
  assert.ok(usage.total.prompt > 0, 'prompt token 应大于 0');
  assert.ok(usage.total.completion > 0, 'completion token 应大于 0');
  assert.ok(usage.total.cost > 0, '自定义模型应产生费用');
  assert.ok(usage.byModel['test-model'], '应记录到具体模型');
  assert.ok(usage.byEngine.custom, '应记录到引擎');
});

await test('接口返回 usage 时以官方数字为准', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        usage: { prompt_tokens: 1000, completion_tokens: 200 },
        choices: [{ message: { content: JSON.stringify({ translations: ['中文'] }) } }]
      };
    }
  });
  await ctx.handleTranslate({ texts: ['Hello'] });
  const usage = store['dsbt:usage'];
  assert.equal(usage.total.prompt, 1000);
  assert.equal(usage.total.completion, 200);
  // test-model 不在价目表里，用兜底价 2 / 8 元每百万
  const expected = (1000 / 1e6) * 2 + (200 / 1e6) * 8;
  assert.ok(Math.abs(usage.total.cost - expected) < 1e-9, 'cost=' + usage.total.cost);
});

await test('命中缓存不重复计费', async () => {
  const ctx = loadBackground();
  fetchImpl = async (url, init) => {
    const texts = JSON.parse(JSON.parse(init.body).messages[1].content).texts;
    return customResponse({ translations: texts.map((t) => '译:' + t) });
  };
  await ctx.handleTranslate({ texts: ['Hello'] });
  const first = store['dsbt:usage'].total.requests;
  await ctx.handleTranslate({ texts: ['Hello'] });
  assert.equal(store['dsbt:usage'].total.requests, first, '第二次全命中缓存，不应新增请求');
});

await test('usageSummary 汇总今日与模型明细', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => customResponse({ translations: ['中文'] });
  await ctx.handleTranslate({ texts: ['Hello'] });
  const summary = await ctx.usageSummary();
  assert.equal(summary.ok, true);
  assert.equal(summary.today.requests, 1);
  assert.equal(summary.total.requests, 1);
  assert.ok(Array.isArray(summary.models) && summary.models.length >= 1);
  assert.ok(summary.models[0].cost > 0);
});

await test('自定义单价会改变估算金额', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        usage: { prompt_tokens: 1e6, completion_tokens: 0 },
        choices: [{ message: { content: JSON.stringify({ translations: ['中文'] }) } }]
      };
    }
  });
  store['dsbt:settings'].pricing = { 'test-model': { in: 10, out: 30 } };
  await ctx.handleTranslate({ texts: ['Hello'] });
  // completion 未给数字时按字符估算，允许极小误差
  assert.ok(Math.abs(store['dsbt:usage'].total.cost - 10) < 0.01, 'cost=' + store['dsbt:usage'].total.cost);
});

console.log('\n导出');

await test('导出页会拿到模型与选项，并打开新标签页', async () => {
  const ctx = loadBackground();
  const model = { title: 'Demo', items: [{ en: 'Hello', zh: '你好' }] };
  const res = await ctx.openExport({ model, options: { paper: 'A5', fontSize: 18 } });
  assert.equal(res.ok, true);
  const saved = store['session:dsbt:export'];
  assert.ok(saved && saved.model, '应写入 session 存储');
  assert.equal(saved.model.items.length, 1);
  assert.equal(saved.options.paper, 'A5');
  assert.equal(createTabCalls.length, 1);
  assert.match(createTabCalls[0].url, /export\.html$/);
});

console.log('\n这一批');

await test('重新扫描发给页面的是整页重翻', async () => {
  const ctx = loadBackground();
  tabsQueryResult = [{ id: 3, url: 'https://news.example.com/a' }];
  await ctx.handleCommand('rescan-page');
  assert.equal(tabMessages.length, 1);
  assert.equal(tabMessages[0].msg.type, 'dsbt:rescan');
  assert.equal(tabMessages[0].opts.frameId, 0);
});

await test('Google 使用 sl=auto，空译文不算整批成功', async () => {
  const ctx = loadBackground();
  store['dsbt:settings'].engine = 'google';
  fetchImpl = async (url) => {
    const q = new URL(url).searchParams.get('q');
    assert.match(String(url), /[?&]sl=auto(&|$)/);
    if (String(q).includes('fail')) {
      return { ok: true, status: 200, async json() { return [[['']]]; } };
    }
    return { ok: true, status: 200, async json() { return [[['你好']]]; } };
  };
  const res = await ctx.handleTranslate({ texts: ['Hello there.', 'please fail this line'], lang: 'zh' });
  assert.equal(res.ok, false);
  assert.equal(res.partial, true);
  assert.equal(res.results[0], '你好');
  assert.equal(res.results[1], '');
  assert.equal(res.retryable, true);
});

await test('401 不重试', async () => {
  const ctx = loadBackground();
  let n = 0;
  fetchImpl = async () => {
    n += 1;
    return { ok: false, status: 401, async text() { return 'unauthorized'; } };
  };
  const res = await ctx.handleTranslate({ texts: ['Hello'] });
  assert.equal(res.ok, false);
  assert.equal(res.retryable, false);
  assert.equal(n, 1);
});

await test('网络错误会有限重试', async () => {
  const ctx = loadBackground();
  let n = 0;
  fetchImpl = async () => {
    n += 1;
    if (n < 3) throw new Error('Failed to fetch');
    return customResponse({ translations: ['你好'] });
  };
  const res = await ctx.handleTranslate({ texts: ['Hello'] });
  assert.equal(res.ok, true);
  assert.equal(res.results[0], '你好');
  assert.equal(n, 3);
});

await test('用户改过的句子不再请求引擎', async () => {
  const ctx = loadBackground();
  store['dsbt:overrides'] = { 'zh\nHello there': { zh: '用户译文', url: 'https://ex.com/a' } };
  fetchImpl = async () => {
    throw new Error('should not fetch');
  };
  const res = await ctx.handleTranslate({ texts: ['Hello there'], lang: 'zh' });
  assert.equal(res.ok, true);
  assert.equal(res.results[0], '用户译文');
  assert.equal(fetchCalls.length, 0);
  assert.equal(store['dsbt:usage'], undefined);
});

await test('改价后今日和累计与模型行一致，记账时的金额不动', async () => {
  const ctx = loadBackground();
  fetchImpl = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        usage: { prompt_tokens: 1e6, completion_tokens: 0 },
        choices: [{ message: { content: JSON.stringify({ translations: ['中文'] }) } }]
      };
    }
  });
  store['dsbt:settings'].pricing = { 'test-model': { in: 2, out: 8 } };
  await ctx.handleTranslate({ texts: ['Hello'] });
  const stored = store['dsbt:usage'].total.cost;
  assert.ok(Math.abs(stored - 2) < 0.05, 'stored=' + stored);
  store['dsbt:settings'].pricing = { 'test-model': { in: 10, out: 30 } };
  const summary = await ctx.usageSummary();
  const row = summary.models.find((item) => item.model === 'test-model');
  assert.ok(Math.abs(row.cost - 10) < 0.05, 'row=' + row.cost);
  assert.ok(Math.abs(summary.total.cost - row.cost) < 1e-9);
  assert.ok(Math.abs(summary.today.cost - row.cost) < 1e-9);
  assert.ok(Math.abs(store['dsbt:usage'].total.cost - stored) < 1e-9);
});

console.log('\n' + passed + ' tests passed');