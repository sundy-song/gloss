[English](README.md) · 中文 · [Français](README.fr.md) · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss · 夹译

读英文网页时，在每一块原文下面夹一句译文。原文留在原处。

Chrome / Edge，Manifest V3。默认关闭，按网站打开。笔记只存在这台机器上。

![双语对照：中文夹在英文下面](docs/img/01-bilingual.png)

## 安装

```bash
git clone https://github.com/sundy-song/gloss.git
```

打开 `chrome://extensions`，打开「开发者模式」，选「加载已解压的扩展程序」，选中这个目录。Edge 用 `edge://extensions`。

## 使用

- 点工具栏图标，或按 <kbd>Alt</kbd>+<kbd>T</kbd>。开关按**网站**记住，其他网站保持关闭。
- 正文、列表、表格会翻译，表头和单元格也算。译文插在**这一块里面**，卡片、工具条和表格不会被撑宽。
- 导航、页眉页脚、侧栏、按钮、短链接、短标签不翻。一排短链接和代码块也不翻。句子里的 `<code>` 会留在原文里一起翻译。
- OpenAI、Claude 和人名保持原文，不硬译。
- 重点词只标读到那里会停一下的说法，不标缩写。一段最多两个，同一个词全页只出现一次。点词卡可存进生词本，在弹窗里删除。
- <kbd>Alt</kbd>+<kbd>E</kbd> 导出 HTML、PDF 或 Markdown。

含成段文字的开放组件会翻译，并带上样式。封闭的 Shadow DOM 读不到。更长的说明在 [USAGE.md](USAGE.md)。

## 文风

只有**自定义 API** 能改文风：短句，术语和专名留英文，像在旁边解释。词卡只给一个说法，不造句。

**Chrome 内置模型**和 **Google** 没有文风开关。自动模式只会走到这两路，不会用你的 API Key。它们的句子仍是各自引擎自己的译法。
