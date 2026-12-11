[English](README.md) · **中文** · [Français](README.fr.md) · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss · 夹译

在每一块英文下面夹一句短译文。原文留在原处。

Chrome 或 Edge。默认关闭，按网站打开。笔记只在这台机器上。

![双语对照：中文夹在英文下面](docs/img/01-bilingual.png)

## 安装

```bash
git clone https://github.com/sundy-song/gloss.git
```

打开 `chrome://extensions`，打开「开发者模式」，选「加载已解压的扩展程序」，选这个目录。Edge 用 `edge://extensions`。

## 使用

- 点工具栏图标，或按 <kbd>Alt</kbd>+<kbd>T</kbd>。每个网站单独记住。
- 正文、列表、表格会翻译，译文在**这一块里面**，页面不会被撑宽。
- 导航、按钮、短标签、一排链接、代码块保持英文。`<code>` 里的词留在句子里。
- OpenAI、Claude 和人名保持原文。
- 有值得停一下的说法才出词卡。一段最多两个，同一个词全页一次。点一下保存，在弹窗里删除。
- <kbd>Alt</kbd>+<kbd>E</kbd> 导出 HTML、PDF 或 Markdown。

含成段文字的开放组件会翻译，并带上样式。封闭的 Shadow DOM 读不到。更长的说明在 [USAGE.md](USAGE.md)。

## 文风

只有**自定义 API** 能改文风：短句，像在旁边说，术语留英文。词卡只给一个说法。

**Chrome 内置模型**和 **Google** 改不了文风。自动模式只会走到这两路，不会用你的 API Key。
