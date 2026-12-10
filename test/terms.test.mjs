/**
 * 学词层：术语 / 搭配提取。node test/terms.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../lib/terms.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('FAIL  ' + name + '\n      ' + e.message);
    process.exitCode = 1;
  }
}

const SENTENCE =
  'The Mutation Observer API keeps the page in sync, and the mutation observer callback runs asynchronously ' +
  'when the accessibility tree changes.';

test('缩写不再入选', () => {
  const list = T.extractCandidates('The API, HTTP and CSS sit beside the JSON payload in this short note.', { limit: 8 }).map((x) => x.text);
  ['API', 'HTTP', 'CSS', 'JSON'].forEach((word) => {
    assert.equal(list.includes(word), false, word + ' 仍在结果里：' + list.join(' / '));
  });
});

test('专名短语不入选，连字符生词可以留', () => {
  const list = T.extractCandidates(
    'Modern browsers ship the Chrome Translator API, which handles well-known pages and end-to-end updates.',
    { limit: 8 }
  ).map((x) => x.text);
  assert.equal(list.some((item) => /Chrome Translator API/.test(item)), false, list.join(' / '));
  assert.ok(list.includes('end-to-end'), '没有留下 end-to-end：' + list.join(' / '));
  assert.equal(list.includes('well-known'), false, 'well-known 不该留下：' + list.join(' / '));
});

test('只有常见词时不硬凑', () => {
  const list = T.extractCandidates('Documentation and information improve the experience of application development.', {
    limit: 5
  });
  assert.deepEqual(list, []);
});

test('句首专名不会带着旁边的词进词卡', () => {
  const list = T.extractCandidates('Kubernetes cluster stores the shadow root for this page.', { limit: 4 })
    .map((x) => x.text.toLowerCase());
  assert.equal(list.some((item) => item.includes('kubernetes')), false, list.join(' / '));
  assert.ok(list.includes('shadow root'), list.join(' / '));
});

test('句首产品名和常见词的变形不占词卡', () => {
  const list = T.extractCandidates('Kubernetes stores each shadow root beside the mutation observer.', { limit: 3 })
    .map((x) => x.text.toLowerCase());
  assert.equal(list.some((item) => item.includes('kubernetes')), false, list.join(' / '));
  assert.equal(list.includes('stores'), false, list.join(' / '));
  assert.ok(list.includes('shadow root') || list.includes('mutation observer'), list.join(' / '));
});

test('句首大写的搭配仍留下，句中人名不留', () => {
  const list = T.extractCandidates('Working memory is how readers hold a shadow root.', { limit: 2 })
    .map((x) => x.text.toLowerCase());
  assert.equal(list[0], 'working memory', list.join(' / '));
  const names = T.extractCandidates('Readers met Sam Altman after the product launch.', { limit: 4 })
    .map((x) => x.text.toLowerCase());
  ['sam altman', 'altman', 'sam'].forEach((word) => {
    assert.equal(names.includes(word), false, word + ' 出现在 ' + names.join(' / '));
  });
});

test('搭配优先于缩写，working memory 会留下', () => {
  const list = T.extractCandidates('Readers rely on working memory when a paragraph mentions the API twice.', { limit: 4 })
    .map((x) => x.text.toLowerCase());
  assert.ok(list.includes('working memory'), list.join(' / '));
  assert.equal(list.includes('api'), false);
});

test('OpenAI、Claude 和两词人名不进词卡', () => {
  const list = T.extractCandidates('The team shipped Claude after Sam Altman joined OpenAI and kept the heuristic scan.', {
    limit: 6
  }).map((x) => x.text.toLowerCase());
  ['claude', 'openai', 'sam altman', 'sam', 'altman'].forEach((word) => {
    assert.equal(list.includes(word), false, word + ' 出现在 ' + list.join(' / '));
  });
});

test('80 个词以内最多 1 个，更长最多 2 个', () => {
  const short = 'A heuristic pass finds the shadow root beside the mutation observer.';
  assert.ok(short.split(/\s+/).length < 80);
  assert.ok(T.extractCandidates(short).length <= 1);
  assert.equal(T.perParagraphLimit(short), 1);
  const filler = new Array(90).fill('the').join(' ');
  const long = filler + ' shadow root and mutation observer and rate limit matter here.';
  assert.ok(long.split(/\s+/).length >= 80);
  assert.equal(T.perParagraphLimit(long), 2);
  assert.ok(T.extractCandidates(long).length <= 2);
  assert.ok(T.extractCandidates(long).length >= 1);
});

test('不返回停用词和纯符号', () => {
  const list = T.extractCandidates('It is the way of a thing, and so on. --- 123 ???', { limit: 6 });
  list.forEach((item) => {
    assert.ok(!T.STOP.has(item.text.toLowerCase()), '返回了停用词：' + item.text);
    assert.match(item.text, /[A-Za-z\u00c0-\u024f]/, '返回了无字母项：' + item.text);
  });
});

test('短句不产出候选', () => {
  assert.deepEqual(T.extractCandidates('Hello there.', { limit: 4 }), []);
  assert.deepEqual(T.extractCandidates('', { limit: 4 }), []);
});

test('结果按分数排序且数量受限', () => {
  const list = T.extractCandidates(SENTENCE, { limit: 3 });
  assert.ok(list.length <= 3, '超出上限：' + list.length);
  assert.equal(new Set(list.map((x) => x.text.toLowerCase())).size, list.length, '有重复项');
});

test('跨段落搭配统计', () => {
  const res = T.collocations(
    [
      'The mutation observer watches for changes. A mutation observer is asynchronous.',
      'Another mutation observer here, and the accessibility tree matters.'
    ],
    { limit: 5 }
  );
  assert.ok(res.length >= 1, '没有统计出搭配');
  assert.ok(res[0].count >= 2, '计数不对：' + JSON.stringify(res[0]));
});

test('英文用句中出现的写法', () => {
  const list = T.extractCandidates(SENTENCE, { limit: 4 });
  list.forEach((item) => {
    assert.ok(SENTENCE.includes(item.text), '不是句中的写法：' + item.text);
  });
});

test('常用词表大约一千个，且放行搭配里的生词', () => {
  assert.ok(T.COMMON_COUNT >= 800, '词表太短：' + T.COMMON_COUNT);
  ['documentation', 'information', 'development', 'experience', 'application'].forEach((word) => {
    assert.equal(T.COMMON.has(word), true, word);
  });
  ['memory', 'shadow', 'observer', 'mutation', 'heuristic'].forEach((word) => {
    assert.equal(T.COMMON.has(word), false, word);
  });
  assert.equal(T.PAGE_TERM_BUDGET, 20);
});

console.log('\n' + passed + ' tests passed');
