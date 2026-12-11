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
test('超长单句在空格处切开，不切断单词', () => {
  const word = 'supercalifragilistic';
  const text = word + ' ' + word + ' tail';
  const chunks = T.chunkText(text, 25);
  assert.equal(chunks.join(' '), text);
  chunks.forEach((chunk) => {
    chunk.split(/\s+/).forEach((piece) => {
      assert.ok(text.split(/\s+/).includes(piece), '单词被切断：' + piece);
    });
  });
  assert.ok(chunks.every((chunk) => !chunk.includes(word.slice(0, 8) + word.slice(10))), '不该从字母中间切开');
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

test('工具条、短标签和代码标记不翻译，长 summary 和表头仍翻译', () => {
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: '', textLength: 40 }, [{ tag: 'DIV', role: 'toolbar' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'switch', textLength: 18 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'option', textLength: 24 }, [{ tag: 'DIV', role: 'listbox' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'treeitem', textLength: 20 }, [{ tag: 'DIV', role: 'tree' }]), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'TD', role: 'gridcell', textLength: 40 }, [{ tag: 'DIV', role: 'grid' }]), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'A', role: 'tab', textLength: 12 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'LABEL', role: '', textLength: 8 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'SUMMARY', role: '', textLength: 12 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'SUMMARY', role: '', textLength: 80 }, []), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'TH', role: '', textLength: 6 }, [{ tag: 'TR', role: '' }]), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80, code: true }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'BUTTON', role: '', textLength: 20 }, []), false);
});

test('链接密集且没有长段落时当作导航', () => {
  assert.equal(T.isLinkCluster({
    linkCount: 6,
    linkLengths: [4, 5, 6, 8, 3, 7],
    hasLongParagraph: false
  }), true);
  assert.equal(T.isLinkCluster({
    linkCount: 6,
    linkLengths: [4, 5, 6, 8, 3, 7],
    hasLongParagraph: true
  }), false);
  assert.equal(T.isLinkCluster({ linkCount: 3, linkLengths: [4, 5, 6], hasLongParagraph: false }), false);
});

test('等宽预格式和符号密集的块像代码', () => {
  assert.equal(T.looksLikeCode('const x = 1;', { fontFamily: 'ui-monospace, monospace', whiteSpace: 'pre-wrap' }), true);
  assert.equal(T.looksLikeCode('import React from "react";', { fontFamily: 'Liberation Mono', whiteSpace: 'nowrap' }), true);
  assert.equal(T.looksLikeCode('Reading documentation is slow and careful.', { fontFamily: 'Georgia', whiteSpace: 'normal' }), false);
  assert.equal(T.looksLikeCode('Reading documentation is slow and careful.', { fontFamily: 'Georgia', whiteSpace: 'nowrap' }), false);
  assert.equal(T.looksLikeCode('function ready(){ return fetch("/api"); }', { fontFamily: 'Georgia', whiteSpace: 'normal' }), true);
});

test('横排 flex 占满一行，竖排不拉高，grid 跨列', () => {
  assert.equal(T.translationFit({ display: 'flex', flexDirection: 'row' }), 'row');
  assert.equal(T.translationFit({ display: 'inline-flex', flexDirection: 'row-reverse' }), 'row');
  assert.equal(T.translationFit({ display: 'flex', flexDirection: 'column' }), 'column');
  assert.equal(T.translationFit({ display: 'flex', flexDirection: 'column-reverse' }), 'column');
  assert.equal(T.translationFit({ display: 'grid', flexDirection: 'row' }), 'grid');
  assert.equal(T.translationFit({ display: 'inline-grid' }), 'grid');
  assert.equal(T.translationFit({ display: 'block' }), '');
});

test('又矮又横跨视口的粘性条是顶栏', () => {
  assert.equal(T.isStickyChrome({ position: 'sticky', height: 64, width: 1000, viewportWidth: 1100 }), true);
  assert.equal(T.isStickyChrome({ position: 'sticky', height: 56, width: 700, viewportWidth: 1200 }), true);
  assert.equal(T.isStickyChrome({ position: 'sticky', height: 56, width: 280, viewportWidth: 1200 }), false);
  assert.equal(T.isStickyChrome({ position: 'fixed', height: 400, width: 1000, viewportWidth: 1100 }), false);
  assert.equal(T.isStickyChrome({ position: 'static', height: 48, width: 1000, viewportWidth: 1100 }), false);
});

test('一行高、子项短的横排是工具条', () => {
  assert.equal(T.isChromeBar({
    display: 'flex',
    flexDirection: 'row',
    height: 48,
    childLengths: [8, 12, 6, 14],
    hasLongParagraph: false
  }), true);
  assert.equal(T.isChromeBar({
    display: 'flex',
    flexDirection: 'column',
    height: 48,
    childLengths: [8, 12, 6],
    hasLongParagraph: false
  }), false);
  assert.equal(T.isChromeBar({
    display: 'flex',
    flexDirection: 'row',
    height: 180,
    childLengths: [8, 12, 6],
    hasLongParagraph: false
  }), false);
  assert.equal(T.isChromeBar({
    display: 'grid',
    flexDirection: 'row',
    height: 40,
    childLengths: [40, 90, 12],
    hasLongParagraph: true
  }), false);
});

test('深色按背景亮度，透明时才看系统', () => {
  assert.equal(T.isDarkSurface({ background: 'rgb(28, 30, 36)', colorScheme: 'light', systemDark: false }), true);
  assert.equal(T.isDarkSurface({ background: 'rgb(255, 255, 255)', colorScheme: 'normal', systemDark: true }), false);
  assert.equal(T.isDarkSurface({ background: 'rgba(0, 0, 0, 0)', colorScheme: '', systemDark: true }), true);
  assert.equal(T.isDarkSurface({ background: 'transparent', colorScheme: 'dark', systemDark: false }), true);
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
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'link', textLength: 8 }, []), false);
  assert.equal(T.shouldTranslateOwner({ tag: 'DIV', role: 'link', textLength: 80 }, []), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'A', role: '', textLength: 80 }, [{ tag: 'ARTICLE', role: '' }]), true);
  assert.equal(T.shouldTranslateOwner({ tag: 'P', role: '', textLength: 80 }, [{ tag: 'ARTICLE', role: '' }]), true);
});

test('只有记住开启的顶层页面才自动扫描', () => {
  assert.equal(T.shouldAutoScan({ topFrame: true, siteRemembered: true, autoRun: true }), true);
  assert.equal(T.shouldAutoScan({ topFrame: true, siteRemembered: false, autoRun: true }), false);
  assert.equal(T.shouldAutoScan({ topFrame: false, siteRemembered: true, autoRun: true }), false);
  assert.equal(T.shouldAutoScan({
    topFrame: false,
    siteRemembered: true,
    autoRun: true,
    viewportWidth: 800,
    viewportHeight: 600,
    longBlocks: 2
  }), true);
  assert.equal(T.shouldAutoScan({
    topFrame: false,
    siteRemembered: true,
    autoRun: true,
    viewportWidth: 320,
    viewportHeight: 200,
    longBlocks: 4
  }), false);
  assert.equal(T.shouldAutoScan({
    topFrame: false,
    siteRemembered: false,
    autoRun: true,
    viewportWidth: 900,
    viewportHeight: 700,
    longBlocks: 3
  }), false);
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

console.log('builtinTargets / 长段落 / 笔记键');
test('内置模型按目标语言取标签，日语不是中文', () => {
  assert.deepEqual(T.builtinTargets('ja'), ['ja']);
  assert.deepEqual(T.builtinTargets('ko'), ['ko']);
  assert.deepEqual(T.builtinTargets('es'), ['es']);
  assert.deepEqual(T.builtinTargets('zh-TW'), ['zh-Hant', 'zh-TW']);
  assert.deepEqual(T.builtinTargets('zh'), ['zh', 'zh-Hans']);
});

test('长段落切块后仍保留结尾，不截成 2400', () => {
  const sentence = 'This is a sentence about reading. ';
  const text = sentence.repeat(80).trim();
  assert.ok(text.length > 2400);
  const prepared = T.prepareJobText(text);
  assert.equal(prepared.text, T.normalize(text));
  assert.ok(prepared.parts.length > 1);
  assert.ok(prepared.parts[prepared.parts.length - 1].endsWith('reading.'));
  assert.equal(prepared.parts.join(' '), prepared.text);
});

test('有空译文时不把整段当成完成', () => {
  assert.equal(T.joinTranslations(['你好', ''], 'zh'), '');
  assert.equal(T.joinTranslations(['你好', '世界'], 'zh'), '你好世界');
  assert.equal(T.joinTranslations(['Hola', 'mundo'], 'es'), 'Hola mundo');
});

test('占位符被改掉时仍留下原文专名', () => {
  const slots = [
    { token: '{{0}}', text: 'Claude' },
    { token: '{{1}}', text: 'OpenAI' }
  ];
  assert.equal(T.restoreProperNouns('团队发布了【0】，随后是【1】。', slots), '团队发布了Claude，随后是OpenAI。');
  const dropped = T.restoreProperNouns('团队发布了模型。', slots);
  assert.ok(dropped.includes('Claude'), dropped);
  assert.ok(dropped.includes('OpenAI'), dropped);
});

test('笔记键丢掉查询串并保留 hash，旧查询键归并一次', () => {
  assert.equal(T.notePageKey('https://ex.com/a?utm=1#s'), 'https://ex.com/a#s');
  assert.equal(T.notePageKey('https://ex.com/a?utm=1'), 'https://ex.com/a');
  const merged = T.mergeNoteMap({
    'https://ex.com/a?utm=1': [{ id: '1', note: '甲' }],
    'https://ex.com/a?utm=2': [{ id: '2', note: '乙' }, { id: '1', note: '重复' }]
  });
  assert.equal(merged.changed, true);
  assert.deepEqual(Object.keys(merged.map), ['https://ex.com/a']);
  assert.deepEqual(merged.map['https://ex.com/a'].map((rec) => rec.id), ['1', '2']);
});

console.log('\n' + passed + ' tests passed');