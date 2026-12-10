**English** · [中文](README.zh.md) · [Français](README.fr.md) · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

A short translation under each English block. The original stays put.

Chrome or Edge. Off until you turn a site on. Notes stay on this machine.

![Bilingual reading: Chinese under each English block](docs/img/01-bilingual.png)

## Install

```bash
git clone https://github.com/sundy-song/gloss.git
```

Open `chrome://extensions`, turn on Developer mode, then **Load unpacked** and choose this folder. Edge: `edge://extensions`.

## Use

- Toolbar icon, or <kbd>Alt</kbd>+<kbd>T</kbd>. Each site is remembered on its own.
- Prose, lists, and tables are translated **inside** the block, so the page does not grow wider.
- Navigation, buttons, short labels, rows of links, and code blocks stay in English. A word in `<code>` stays in the sentence.
- OpenAI, Claude, and people’s names stay as written.
- A term chip appears only for a phrase worth a pause. At most two per paragraph, once per page. Click to save. Delete it in the popup.
- <kbd>Alt</kbd>+<kbd>E</kbd> exports HTML, PDF, or Markdown.

Open components with a real paragraph are translated and styled. Closed shadow roots cannot be read. Longer notes: [USAGE.md](USAGE.md) (Chinese).

## Voice

Only **Custom API** changes the tone: a short spoken note, English terms kept. A chip is one equivalent, not a sentence.

**Chrome’s built-in model** and **Google** have no tone setting. Automatic mode uses one of those two and never calls your API key.
