English · [中文](README.zh.md) · [Français](README.fr.md) · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

Read an English page with a short translation under each block. The original stays put.

Chrome / Edge, Manifest V3. Off until you turn a site on. Notes stay on this machine.

![Bilingual reading: Chinese under each English block](docs/img/01-bilingual.png)

## Install

```bash
git clone https://github.com/sundy-song/gloss.git
```

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select this folder. Edge: `edge://extensions`.

## Use

- Click the toolbar icon or press <kbd>Alt</kbd>+<kbd>T</kbd>. The switch is remembered **per site**. Other sites stay off.
- Body text, lists, and tables are translated, including headers and cells. The line is inserted **inside** the block, so cards, toolbars, and tables are not pushed wider.
- Navigation, headers, footers, sidebars, buttons, short links, and short labels are left alone. So are rows of short links and code blocks. A word inside `<code>` stays in the sentence.
- Names such as OpenAI, Claude, and people’s names stay as written.
- Term chips mark a phrase you would actually pause on. Abbreviations are not chips. At most two per paragraph, once per page. Click a chip to save it; delete it from the popup.
- <kbd>Alt</kbd>+<kbd>E</kbd> exports HTML, PDF, or Markdown.

Open components that contain a real paragraph are translated, with styles. Closed shadow roots cannot be read. The longer guide is [USAGE.md](USAGE.md) (Chinese).

## Voice

Only **Custom API** can change the tone: short sentences, English terms and names kept, written like a note beside the paragraph. Glossary chips get a single equivalent, not a sentence.

**Chrome’s built-in model** and **Google** have no style control. Automatic mode uses one of those two and never calls your API key. Their sentences stay in each engine’s own voice.
