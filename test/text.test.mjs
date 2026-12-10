/**
 * 纯函数单测：node test/text.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../lib/text.js');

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

console.log('isEnglishLike');
test('普通英文句子', () => assert.equal(T.isEnglishLike('Read the documentation to get started.'), true));
test('单个单词', () => assert.equal(T.isEnglishLike('Settings'), true));
test('纯中文', () => assert.equal(T.isEnglishLike('设置'), false));
test('中文为主夹杂英文', () => assert.equal(T.isEnglishLike('这是中文设置页面 settings'), false));
test('英文为主夹杂少量中文', () => assert.equal(T.isEnglishLike('Chrome 扩展安装方法'), false));
test('纯数字', () => assert.equal(T.isEnglishLike('12345'), false));
test('纯符号', () => assert.equal(T.isEnglishLike('—— · ·'), false));
test('单字母太短', () => assert.equal(T.isEnglishLike('a'), false));

console.log('shouldSkip');
test('URL', () => assert.equal(T.shouldSkip('https://example.com/a/b'), true));
test('邮箱', () => assert.equal(T.shouldSkip('hi@example.com'), true));
test('哈希/长 token', () => assert.equal(T.shouldSkip('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b'), true));
test('正常句子不跳过', () => assert.equal(T.shouldSkip('Save changes before leaving'), false));

console.log('normalize');
test('压缩空白', () => assert.equal(T.normalize('  a \n\t b  '), 'a b'));
test('null 安全', () => assert.equal(T.normalize(null), ''));

console.log('chunkText');
test('短文本不切', () => assert.deepEqual(T.chunkText('Hello world.', 100), ['Hello world.']));
test('按句切分且不超长', () => {
  const text = 'First sentence here. Second sentence here. Third sentence here.';
  const chunks = T.chunkText(text, 40);
  assert.ok(chunks.length >= 2);
  chunks.forEach((c) => assert.ok(c.length <= 40, 'chunk too long: ' + c));
  assert.equal(chunks.join(' '), text);
});
test('空文本', () => assert.deepEqual(T.chunkText('', 10), []));

console.log('normalizeLang');
test('zh-CN', () => assert.equal(T.normalizeLang('zh-CN'), 'zh'));
test('zh_CN', () => assert.equal(T.normalizeLang('zh_CN'), 'zh'));
test('zh-TW', () => assert.equal(T.normalizeLang('zh-TW'), 'zh-Hant'));
test('zh-Hant', () => assert.equal(T.normalizeLang('zh-Hant'), 'zh-Hant'));
test('空值默认简体', () => assert.equal(T.normalizeLang(''), 'zh'));


test('isTranslatable：中文目标沿用英文判定', () => {
  assert.equal(T.isTranslatable('Reading documentation is slow.', 'zh'), true);
  assert.equal(T.isTranslatable('这是一段中文，不需要翻译。', 'zh'), false);
});

test('isTranslatable：日 / 韩 / 俄 目标跳过同文字', () => {
  assert.equal(T.isTranslatable('これは日本語の文章です。', 'ja'), false);
  assert.equal(T.isTranslatable('Reading documentation is slow.', 'ja'), true);
  assert.equal(T.isTranslatable('한국어 문장입니다.', 'ko'), false);
  assert.equal(T.isTranslatable('Это русское предложение.', 'ru'), false);
  assert.equal(T.isTranslatable('Reading documentation is slow.', 'ru'), true);
});

test('isTranslatable：西语等拉丁目标一律翻译', () => {
  assert.equal(T.isTranslatable('Leer documentación técnica es lento.', 'es'), true);
  assert.equal(T.isTranslatable('https://example.com/docs', 'es'), false);
  assert.equal(T.isTranslatable('1234 ---', 'es'), false);
});

console.log('翻译范围');

test('表格表头和单元格要翻译', () => {
  const tableAncestors = [{ tag: 'TR', role: '' }, { tag: 'THEAD', role: '' }, { tag: 'TABLE', role: '' }];
  assert.equal(T.shouldTranslateOwner({ tag: 'TH', role: '', textLength: 7 }, tableAncestors), true);
  assert.equal(
    T.shouldTranslateOwner({ tag: 'TD', role: '', textLength: 42 }, [
      { tag: 'TR', role: '' },
      { tag: 'TBODY', role: '' },
      { tag: 'TABLE', role: '' }
    ]),
    true
  );
  assert.equal(T.shouldTranslateOwner({ tag: 'CAPTION', role: '', textLength: 16 }, [{ tag: 'TABLE', role: '' }]), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'LI', role: '', textLength: 28 }, [{ tag: 'UL', role: '' }]), true);
});

test('页眉导航页脚侧栏、按钮和短链接不翻译', () => {
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80 }, [{ tag: 'NAV', role: '' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80 }, [{ tag: 'HEADER', role: '' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80 }, [{ tag: 'FOOTER', role: '' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'TD', role: '', textLength: 20 }, [{ tag: 'TABLE', role: '' }, { tag: 'ASIDE', role: '' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'navigation', textLength: 20 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'BUTTON', role: '', textLength: 4 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: 'button', textLength: 12 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'A', role: '', textLength: 8 }, [{ tag: 'P', role: '' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'A', role: '', textLength: 80 }, [{ tag: 'ARTICLE', role: '' }]), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80 }, [{ tag: 'ARTICLE', role: '' }]), true);
});

test('只有记住开启的顶层页面才自动扫描', () => {
  assert.equal(T.shouldAutoScan({ topFrame: true, siteRemembered: true, autoRun: true }), true);
  assert.equal(T.shouldAutoScan({ topFrame: true, siteRemembered: false, autoRun: true }), false);
  assert.equal(T.shouldAutoScan({ topFrame: false, siteRemembered: true, autoRun: true }), false);
  assert.equal(T.shouldAutoScan({ topFrame: true, siteRemembered: true, autoRun: false }), false);
});

test('网站键用主机名，file 页单独成键', () => {
  assert.equal(T.hostFromUrl('https://Docs.Example.com/a'), 'docs.example.com');
  assert.equal(T.hostFromUrl('https://www.example.com/'), 'www.example.com');
  assert.equal(T.hostFromUrl('https://docs.example.com/'), 'docs.example.com');
  assert.notEqual(T.hostFromUrl('https://www.example.com/'), T.hostFromUrl('https://example.com/'));
  assert.equal(T.siteKeyFromLocation({ hostname: '', protocol: 'file:' }), 'file');
});

console.log('专名');

test('产品名和人名留在译文里，普通句子仍翻译', () => {
  const sentence = 'The team shipped Claude after Sam Altman joined OpenAI.';
  const names = T.findProperNouns(sentence).map((span) => span.text);
  assert.deepEqual(names, ['Claude', 'Sam Altman', 'OpenAI']);
  const masked = T.maskProperNouns(sentence);
  assert.equal(masked.text.includes('Claude'), false);
  assert.equal(masked.text.includes('Sam Altman'), false);
  assert.equal(masked.text.includes('OpenAI'), false);
  assert.ok(masked.text.includes('team') && masked.text.includes('shipped'), masked.text);
  const restored = T.restoreProperNouns('团队发布了 {{0}}，在 {{1}} 加入 {{2}} 之后。', masked.slots);
  assert.ok(restored.includes('Claude'), restored);
  assert.ok(restored.includes('Sam Altman'), restored);
  assert.ok(restored.includes('OpenAI'), restored);
  assert.ok(restored.includes('团队'), restored);
  assert.equal(restored.includes('{{'), false);
});

test('句首的产品名也保留，普通句首词仍交给翻译', () => {
  const names = T.findProperNouns('Claude writes with OpenAI models.').map((span) => span.text);
  assert.ok(names.includes('Claude'), names.join(','));
  assert.ok(names.includes('OpenAI'), names.join(','));
  assert.deepEqual(T.findProperNouns('Reading the documentation helps a lot.'), []);
  assert.deepEqual(T.findProperNouns('Hello there, save your changes.'), []);
});

console.log('\n' + passed + ' tests passed');